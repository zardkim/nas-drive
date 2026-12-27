// 같은 네트워크의 Synology NAS를 mDNS(DNS-SD)로 찾는다. DSM은 Bonjour를 켜 두면 웹 화면을
// _http._tcp로 알리고, TXT에 vendor=Synology와 DSM 포트를 넣는다. IP를 훑거나 포트를 두드리지 않는다.
import { createSocket } from 'node:dgram'

export type Found = { name: string; host: string; http?: number; https?: number; model?: string }

const SERVICE = '_http._tcp.local'
const [PTR, TXT, A, SRV] = [12, 16, 1, 33]

/** 묻는 패킷. 답을 멀티캐스트가 아니라 묻는 쪽 포트로 달라고(QU) 한다 */
export function query(name = SERVICE): Buffer {
  const labels = name.split('.').map((l) => Buffer.concat([Buffer.from([Buffer.byteLength(l)]), Buffer.from(l)]))
  const head = Buffer.alloc(12)
  head.writeUInt16BE(1, 4) // 질문 1개
  const tail = Buffer.alloc(5)
  tail.writeUInt16BE(PTR, 1)
  tail.writeUInt16BE(0x8001, 3) // QU, IN
  return Buffer.concat([head, ...labels, tail])
}

type Record = { name: string; /** 대소문자를 그대로 둔 이름 */ raw: string; type: number; data: Buffer; at: number }

/** 압축된 이름을 읽는다. 잘못된 패킷이 끝없이 돌지 않게 건너뛰기를 제한한다 */
function readName(b: Buffer, at: number): [string, number] {
  const parts: string[] = []
  let end = -1
  for (let jumps = 0; ; ) {
    const n = b[at]
    if (n === undefined) throw new RangeError('short')
    if (n === 0) { at++; break }
    if ((n & 0xc0) === 0xc0) {
      if (++jumps > 16 || at + 1 >= b.length) throw new RangeError('loop')
      if (end < 0) end = at + 2
      at = ((n & 0x3f) << 8) | b[at + 1]!
      continue
    }
    if (at + 1 + n > b.length) throw new RangeError('short')
    parts.push(b.toString('utf8', at + 1, at + 1 + n))
    at += 1 + n
  }
  return [parts.join('.'), end < 0 ? at : end]
}

function records(b: Buffer): Record[] {
  if (b.length < 12) return []
  let at = 12
  for (let q = b.readUInt16BE(4); q > 0; q--) at = readName(b, at)[1] + 4
  const out: Record[] = []
  const count = b.readUInt16BE(6) + b.readUInt16BE(8) + b.readUInt16BE(10)
  for (let i = 0; i < count && at < b.length; i++) {
    const [name, next] = readName(b, at)
    if (next + 10 > b.length) break
    const type = b.readUInt16BE(next)
    const len = b.readUInt16BE(next + 8)
    const start = next + 10
    if (start + len > b.length) break
    out.push({ name: name.toLowerCase(), raw: name, type, data: b.subarray(start, start + len), at: start })
    at = start + len
  }
  return out
}

/** 받은 답들에서 Synology만 골라낸다. 같은 NAS는 하나로 합친다 */
export function parse(packets: { data: Buffer; from: string }[]): Found[] {
  const txt = new Map<string, Map<string, string>>()
  const srv = new Map<string, { port: number; target: string }>()
  const addr = new Map<string, string>()
  const from = new Map<string, string>()
  const shown = new Map<string, string>()
  for (const p of packets) {
    let list: Record[]
    try {
      list = records(p.data)
    } catch {
      continue
    }
    for (const r of list) {
      if (r.type === TXT) {
        const kv = new Map<string, string>()
        for (let i = 0; i < r.data.length; ) {
          const n = r.data[i]!
          const s = r.data.toString('utf8', i + 1, Math.min(r.data.length, i + 1 + n))
          const eq = s.indexOf('=')
          if (eq > 0) kv.set(s.slice(0, eq).toLowerCase(), s.slice(eq + 1))
          i += 1 + n
        }
        txt.set(r.name, kv)
        shown.set(r.name, r.raw)
        from.set(r.name, p.from)
      } else if (r.type === SRV && r.data.length > 6) {
        srv.set(r.name, { port: r.data.readUInt16BE(4), target: readName(p.data, r.at + 6)[0].toLowerCase() })
      } else if (r.type === A && r.data.length === 4) {
        addr.set(r.name, [...r.data].join('.'))
      }
    }
  }
  const found = new Map<string, Found>()
  for (const [name, kv] of txt) {
    if (!name.endsWith(`.${SERVICE}`) || !/^synology/i.test(kv.get('vendor') ?? '')) continue
    const s = srv.get(name)
    const host = (s && addr.get(s.target)) || from.get(name)
    if (!host) continue
    const port = (k: string) => { const n = Number(kv.get(k)); return Number.isInteger(n) && n > 0 && n < 65536 ? n : undefined }
    const http = port('admin_port') ?? s?.port
    const https = port('secure_admin_port')
    const key = kv.get('mac_address') || kv.get('serial') || host
    if (found.has(key)) continue
    found.set(key, {
      name: (shown.get(name) ?? name).slice(0, -SERVICE.length - 1), host,
      ...(http ? { http } : {}), ...(https ? { https } : {}), ...(kv.get('model') ? { model: kv.get('model')! } : {}),
    })
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** ms 동안 답을 모은다. 처음에 한 번, 조금 뒤 한 번 더 묻는다 */
export function discover(ms = 2500): Promise<Found[]> {
  return new Promise((ok) => {
    const packets: { data: Buffer; from: string }[] = []
    const sock = createSocket({ type: 'udp4', reuseAddr: true })
    const done = () => { clearTimeout(again); try { sock.close() } catch { /* 이미 닫혔다 */ } ok(parse(packets)) }
    let again: NodeJS.Timeout | undefined
    const timer = setTimeout(done, ms)
    sock.on('message', (data, r) => { if (packets.length < 500) packets.push({ data, from: r.address }) })
    sock.on('error', () => { clearTimeout(timer); done() })
    sock.bind(0, () => {
      const send = () => sock.send(query(), 5353, '224.0.0.251', () => {})
      send()
      again = setTimeout(send, 800)
    })
  })
}
