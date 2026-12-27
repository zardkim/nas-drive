// QuickConnect ID로 NAS의 실제 주소를 찾는다. 공식 문서가 없어 Synology 접속 페이지(quickconnect.to)의 스크립트와 같은 순서로 한다.
//   1. 안내 서버에 주소 후보를 묻는다. 2. pingpong.cgi로 진짜 그 NAS인지 확인한다. 3. 바로 닿지 않으면 중계를 요청한다.
// 공인 인증서가 맞는 주소만 쓴다. 로그인 정보는 여기서 보내지 않는다.
import { createHash } from 'node:crypto'
import { NasHttp, type Target } from './http.ts'

type Info = {
  errno?: number; suberrno?: number; sites?: unknown
  server?: { serverID?: unknown; ddns?: unknown; fqdn?: unknown }
  service?: { port?: unknown; ext_port?: unknown; relay_dn?: unknown; relay_port?: unknown }
  smartdns?: { host?: unknown; lan?: unknown }
  env?: { control_host?: unknown; relay_region?: unknown }
}
export type Deps = {
  post: (host: string, body: unknown) => Promise<unknown>
  /** 성공하면 응답과 받은 쿠키. 닿지 않으면 오류 */
  ping: (t: Target, signal: AbortSignal) => Promise<{ body: unknown; cookies: string[] }>
}
const PING = '/webman/pingpong.cgi?action=cors&quickconnect=true'
const PING_MS = 6000
/** 앞선 후보가 답을 기다리는 동안 뒤의 후보가 먼저 닿았으면, 이만큼만 더 기다린다 */
const GRACE_MS = 600

const real: Deps = {
  async post(host, body) {
    const r = await fetch(`https://${host}/Serv.php`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000), redirect: 'error' })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    return r.json()
  },
  async ping(t, signal) {
    const http = new NasHttp(t)
    try {
      const res = await http.send({ method: 'GET', path: PING, signal })
      const parts: Buffer[] = []
      let n = 0
      for await (const c of res) if (parts.push(c as Buffer) && (n += (c as Buffer).length) > 65_536) throw new Error('너무 긴 응답')
      return { body: JSON.parse(Buffer.concat(parts).toString('utf8')), cookies: (res.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]!) }
    } finally {
      http.close()
    }
  },
}

/** 지난번에 닿은 주소가 지금도 DSM인지 짧게 확인한다. 인증서는 공인 인증서여야 한다 */
export async function reachable(t: Target, ms = 2500, deps: Pick<Deps, 'ping'> = real): Promise<boolean> {
  try {
    const { body } = await deps.ping(t, AbortSignal.timeout(ms))
    return (body as { success?: unknown })?.success === true
  } catch {
    return false
  }
}

const name = (x: unknown): string | undefined => (typeof x === 'string' && /^(?=.*[a-z])[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(x) ? x : undefined)
const port = (x: unknown): number | undefined => { const n = Number(x); return Number.isInteger(n) && n > 0 && n < 65536 ? n : undefined }

export async function resolve(host: string, deps: Deps = real): Promise<Target> {
  const [, id, top] = /^([a-z][a-z0-9-]*)\.(quickconnect\.(?:to|cn))$/.exec(host) ?? []
  if (!id || !top) throw new Error('QuickConnect ID가 올바르지 않습니다')
  const ask = async (server: string, command: string): Promise<Info> => {
    let reply: unknown
    try {
      reply = await deps.post(server, [{ version: 1, command, stop_when_error: false, stop_when_success: command === 'request_tunnel', id: 'dsm_portal_https', serverID: id, is_gofile: false, path: '' }])
    } catch {
      throw new Error('QuickConnect 서버에 연결하지 못했습니다. 인터넷 연결을 확인하세요')
    }
    return ((Array.isArray(reply) ? reply[0] : reply) ?? {}) as Info
  }
  /** 안내 서버의 답이라도 Synology의 주소가 아니면 따라가지 않는다 */
  const official = (x: unknown): string | undefined => { const n = name(x); return n?.toLowerCase().endsWith(`.${top}`) ? n : undefined }

  let info = await ask(`global.${top}`, 'get_server_info')
  if (info.errno && Array.isArray(info.sites)) {
    // 다른 지역의 안내 서버가 알고 있다
    for (const site of info.sites.map(official).filter((x) => x !== undefined).slice(0, 4)) {
      const next = await ask(site, 'get_server_info').catch(() => undefined)
      if (next && !next.errno) { info = next; break }
    }
  }
  if (info.errno) {
    throw new Error(info.suberrno === 1 ? 'QuickConnect ID를 찾을 수 없습니다. DSM 제어판의 외부 액세스 > QuickConnect에서 확인하세요'
      : info.suberrno === 0 ? 'NAS가 QuickConnect에 연결돼 있지 않습니다. NAS가 켜져 있는지 확인하세요' : `QuickConnect에서 NAS를 찾지 못했습니다 (${info.errno}/${info.suberrno ?? ''})`)
  }
  const proof = (i: Info) => (typeof i.server?.serverID === 'string' && i.server.serverID ? createHash('md5').update(i.server.serverID).digest('hex') : undefined)
  const direct = await first(candidates(info), proof(info), deps)
  if (direct) return direct

  const tunnel = await ask(official(info.env?.control_host) ?? `global.${top}`, 'request_tunnel')
  if (tunnel.errno) throw new Error(tunnel.errno === 19 ? '밖에서 NAS에 바로 연결할 수 없고, NAS의 QuickConnect 릴레이 서비스가 꺼져 있습니다' : `QuickConnect 릴레이를 열지 못했습니다 (${tunnel.errno})`)
  const region = typeof tunnel.env?.relay_region === 'string' && /^[a-z0-9-]+$/i.test(tunnel.env.relay_region) ? tunnel.env.relay_region : undefined
  const relay = region ? `${id}.${region}.${top}` : undefined
  const dn = name(tunnel.service?.relay_dn)
  const dnPort = port(tunnel.service?.relay_port)
  const found = await first([
    ...(relay ? [{ protocol: 'https' as const, host: relay, port: 443, headers: { Origin: `https://${relay}`, Referer: `https://${relay}` } }] : []),
    ...(dn && dnPort ? [{ protocol: 'https' as const, host: dn, port: dnPort }] : []),
  ], proof(tunnel) ?? proof(info), deps, 20_000)
  if (!found) throw new Error('QuickConnect로 NAS에 닿지 못했습니다. NAS가 켜져 있는지, DSM에서 HTTPS가 켜져 있는지 확인하세요')
  return found
}

/** 가까운 순서: 같은 네트워크, 사용자의 도메인과 DDNS, 바깥 주소 */
function candidates(i: Info): Target[] {
  const inside = port(i.service?.port)
  const both = [...new Set([port(i.service?.ext_port), inside].filter((x) => x !== undefined))]
  const smart = Array.isArray(i.smartdns?.lan) ? i.smartdns.lan.map(name).filter((x) => x !== undefined) : []
  const out = (h: string | undefined) => (h ? both.map((p): [string, number] => [h, p]) : [])
  const list: [string, number][] = [
    ...(inside ? smart.filter((h) => !h.startsWith('syn4-')).map((h): [string, number] => [h, inside]) : []),
    ...out(name(i.server?.fqdn)), ...out(name(i.server?.ddns)), ...smart.filter((h) => h.startsWith('syn4-')).flatMap(out), ...out(name(i.smartdns?.host)),
  ]
  const seen = new Set<string>()
  return list.filter(([h, p]) => !seen.has(`${h}:${p}`) && seen.add(`${h}:${p}`)).slice(0, 24).map(([host, p]) => ({ protocol: 'https', host, port: p }))
}

/** 한꺼번에 확인하고 가까운 후보를 고른다. 뒤의 후보가 먼저 닿으면 앞선 후보를 조금만 더 기다린다.
 *  닿지 않는 주소(밖에서 본 집 안 주소)가 시간이 다 될 때까지 붙잡지 않게 한다 */
export async function first(list: Target[], proof: string | undefined, deps: Pick<Deps, 'ping'>, ms = PING_MS, grace = GRACE_MS): Promise<Target | undefined> {
  if (!proof || !list.length) return
  const stop = new AbortController()
  const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(ms)])
  /** undefined: 아직 기다리는 중, null: 실패 */
  const got: (Target | null | undefined)[] = list.map(() => undefined)
  try {
    return await new Promise<Target | undefined>((resolve) => {
      let late: NodeJS.Timeout | undefined
      const ok = (t: Target | undefined) => { clearTimeout(late); resolve(t) }
      const decide = (force: boolean) => {
        for (const g of got) {
          if (g === undefined && !force) return
          if (g) return ok(g)
        }
        if (got.every((g) => g === null)) ok(undefined)
      }
      list.forEach(async (t, i) => {
        try {
          const { body, cookies } = await deps.ping(t, signal)
          const r = body as { success?: unknown; ezid?: unknown }
          got[i] = r?.success === true && typeof r.ezid === 'string' && r.ezid.toLowerCase() === proof ? (t.headers && cookies.length ? { ...t, headers: { ...t.headers, Cookie: cookies.join('; ') } } : t) : null
        } catch {
          got[i] = null
        }
        if (got[i] && !late) late = setTimeout(() => decide(true), grace)
        decide(false)
      })
    })
  } finally {
    stop.abort()
  }
}
