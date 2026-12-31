import { randomUUID } from 'node:crypto'
import { CertificateError, inspectCertificate, type Target } from '../nas/http.ts'
import { reachable, resolve } from '../nas/quickconnect.ts'
import { isDsm, SynologyError, SynologyProvider, type ApiInfo } from '../nas/synology.ts'
import type { LocalProvider } from '../nas/local.ts'
import { login, LoginError, type OAuth, type Page } from '../nas/oauth.ts'
import { BOX, BoxProvider } from '../nas/box.ts'
import type { CloudOptions, CloudProvider } from '../nas/cloud.ts'
import { DROPBOX, DropboxProvider } from '../nas/dropbox.ts'
import { GOOGLE, GoogleDriveProvider } from '../nas/gdrive.ts'
import { ONEDRIVE, OneDriveProvider } from '../nas/onedrive.ts'
import type { FileItem, NasProvider } from '../nas/types.ts'
import { LOCAL } from '../shared/api.ts'
import type { CloudInput, ConnectionInput, ConnectionStatus, ConnectionView, ConnectResult } from '../shared/api.ts'
import { CLOUDS, type CloudKind } from '../shared/cloud.ts'
import { freeColor } from '../shared/themes.ts'
import { message } from './errors.ts'
import type { Portable } from './portable.ts'
import type { Saved, Store } from './store.ts'

export type Crypto = { encrypt(text: string): Promise<string>; decrypt(data: string): Promise<string> }
/** NAS는 비밀번호, 클라우드는 refresh 토큰 */
type Secret = { password?: string; deviceId?: string; refresh?: string; clientSecret?: string }
/** took: 마지막 연결에 걸린 시간(ms). reused: 지난 세션을 다시 썼는지 */
type Live = { status: ConnectionStatus; error?: string; provider?: NasProvider; secret?: Secret; took?: number; reused?: boolean }

const PAGE = 2000
const NETWORK = /^(E[A-Z]+|ERR_(SSL|TLS)_\w+)$/

export class Connections {
  #store: Store
  #crypto: Crypto
  #device: string
  #changed: () => void
  #connected: (id: string) => void
  #quick: (host: string) => Promise<Target>
  #reach: (t: Target) => Promise<boolean>
  #live = new Map<string, Live>()
  /** 끊긴 연결을 다시 시도할 간격(ms). 끝까지 가면 마지막 간격으로 계속한다 */
  retryDelays = [2_000, 5_000, 10_000, 20_000, 30_000, 60_000, 120_000]
  #retry = new Map<string, { timer?: NodeJS.Timeout; tries: number }>()
  /** 앱을 끄는 중이면 다시 시도하지 않는다 */
  #stopped = false
  /** NAS마다 지난번에 받은 API 목록. 다시 연결할 때 한 번 덜 묻는다 */
  #apis = new Map<string, ApiInfo>()
  /** 내 컴퓨터도 NAS처럼 다룬다 */
  local?: LocalProvider
  /** 시험할 때 클라우드 대신 쓸 주소 */
  cloudTest?: string

  constructor(store: Store, crypto: Crypto, device: string, changed: () => void, connected: (id: string) => void = () => {}, quick: (host: string) => Promise<Target> = resolve, reach: (t: Target) => Promise<boolean> = (t) => reachable(t)) {
    this.#store = store
    this.#crypto = crypto
    this.#device = device
    this.#changed = changed
    this.#connected = connected
    this.#quick = quick
    this.#reach = reach
  }

  views(): Omit<ConnectionView, 'index'>[] {
    return this.#store.data.connections.map(({ id, name, protocol = 'https', host, port, account, save, useOtp = false, remember, color = 0, cloud, clientId }) => {
      const l = this.#live.get(id)
      return { id, name, protocol, host, port, account, save, useOtp, remember, color, ...(cloud ? { cloud, clientId } : {}), status: l?.status ?? 'connecting', error: l?.error }
    })
  }

  /** 앱을 켤 때. 한 NAS가 느려도 다른 NAS는 기다리지 않는다 */
  async startAll(): Promise<void> {
    this.#stopped = false
    const all = this.#store.data.connections
    for (const c of all) c.color ??= freeColor(all.map((x) => x.color))
    await Promise.all(this.#store.data.connections.map((c) => this.reconnect(c.id)))
  }

  async reconnect(id: string): Promise<void> {
    // 기다리던 다시 시도는 지금 하는 것으로 대신한다
    clearTimeout(this.#retry.get(id)?.timer)
    const saved = this.#saved(id)
    if (this.#live.get(id)?.provider && this.#live.get(id)?.status === 'connected') return
    const secret = await this.#secret(saved)
    if (saved.cloud && !secret?.refresh) return this.#set(id, { status: 'login', error: '다시 로그인하세요' })
    if (!secret) return this.#set(id, { status: 'login', error: '비밀번호를 입력하세요' })
    // 매번 묻기로 했으면 OTP 없이 로그인을 시도하지 않는다. 실패가 쌓이면 NAS가 접속을 막을 수 있다
    if (saved.useOtp && !(saved.remember && secret.deviceId)) return this.#set(id, { status: 'login', error: 'OTP를 입력하세요', secret })
    await this.#open(saved, secret)
  }

  async connect(asked: ConnectionInput): Promise<ConnectResult> {
    const old = asked.id ? this.#saved(asked.id) : undefined
    // 443에는 DSM이 아닌 웹 페이지가 있는 경우가 많다. 어느 쪽이 DSM인지 먼저 확인한다
    const input = asked.ports ? { ...asked, port: await findPort(asked.host, asked.ports) } : asked
    // 주소나 계정을 바꾸면 저장된 비밀번호를 새 주소로 보내지 않는다
    const same = old && (old.protocol ?? 'https') === input.protocol && old.host === input.host && old.port === input.port && old.account === input.account
    const kept = same ? await this.#secret(old) : undefined
    const password = input.password || kept?.password
    if (!password) return { ok: false, reason: 'login', message: '비밀번호를 입력하세요' }

    let fingerprint = same ? old.fingerprint : undefined
    try {
      if (input.protocol === 'https') {
        const cert = await inspectCertificate({ host: input.host, port: input.port })
        if (input.approve) fingerprint = input.approve
        const known = fingerprint ? fingerprint === cert.fingerprint : cert.trusted
        if (!known) {
          return {
            ok: false, reason: 'certificate', message: fingerprint ? 'NAS의 인증서가 바뀌었습니다' : '공인 인증서가 아닙니다',
            certificate: { fingerprint: cert.fingerprint, subject: cert.subject, validTo: cert.validTo, changed: fingerprint !== undefined },
          }
        }
      } else fingerprint = undefined // http는 없고, QuickConnect는 공인 인증서만 쓴다
    } catch (e) {
      return { ok: false, reason: 'error', message: message(e) }
    }

    const saved: Saved = {
      id: old?.id ?? randomUUID(), name: input.name.trim() || input.host, protocol: input.protocol, host: input.host, port: input.port, account: input.account,
      save: input.save, useOtp: input.useOtp, remember: input.save && input.useOtp && input.remember,
      color: input.color ?? old?.color ?? freeColor(this.#store.data.connections.map((c) => c.color)), ...(fingerprint ? { fingerprint } : {}),
      ...(same && old.quick ? { quick: old.quick } : {}),
    }
    let provider: SynologyProvider | undefined
    try {
      provider = (await this.#make(saved, { password, deviceId: saved.remember ? kept?.deviceId : undefined }, input.useOtp ? input.otp : undefined)) as SynologyProvider
      await provider.connect()
      this.#apis.set(this.#nasKey(saved), provider.apis)
      saved.apis = provider.apis
    } catch (e) {
      await provider?.close()
      if (e instanceof SynologyError && e.api === 'SYNO.API.Auth') return { ok: false, reason: e.code === 403 || e.code === 404 ? 'otp' : 'login', message: e.message }
      return { ok: false, reason: 'error', message: message(e) }
    }
    const secret: Secret = { password, deviceId: saved.remember ? provider.deviceId : undefined }
    return this.#keep(saved, secret, provider)
  }

  /** 브라우저에서 로그인해 클라우드를 추가하거나 다시 로그인한다. login이 false면 이름과 색만 바꾼다 */
  async cloud(i: CloudInput, open: (url: string) => Promise<void>, page: Page, signal: AbortSignal): Promise<ConnectResult> {
    const old = i.id ? this.#saved(i.id) : undefined
    if (old && old.cloud !== i.kind) throw new Error('잘못된 요청입니다')
    const name = i.name.trim() || CLOUDS[i.kind].name
    const color = i.color ?? old?.color ?? freeColor(this.#store.data.connections.map((c) => c.color))
    if (old && !i.login) {
      if (old.clientId !== i.clientId) return { ok: false, reason: 'login', message: '클라이언트 ID를 바꾸면 다시 로그인해야 합니다' }
      Object.assign(old, { name, color })
      this.#changed()
      await this.#store.save()
      return { ok: true, id: old.id }
    }
    const kept = old?.clientId === i.clientId ? await this.#secret(old) : undefined
    const clientSecret = i.clientSecret || kept?.clientSecret
    if (CLOUDS[i.kind].secret && !clientSecret) return { ok: false, reason: 'login', message: '클라이언트 비밀키를 넣으세요' }
    const saved: Saved = { id: old?.id ?? randomUUID(), name, cloud: i.kind, clientId: i.clientId, host: '', port: 0, account: '', save: true, remember: false, color }
    let provider: CloudProvider | undefined
    try {
      const tokens = await login(this.#auth(saved, clientSecret), open, page, signal)
      provider = this.#cloud(saved, { refresh: tokens.refresh, clientSecret }, tokens)
      await provider.connect()
    } catch (e) {
      return { ok: false, reason: 'error', message: message(e) }
    }
    saved.account = provider.account
    if (this.#store.data.connections.some((c) => c.id !== saved.id && c.cloud === saved.cloud && c.account === saved.account)) return { ok: false, reason: 'error', message: '이미 추가한 계정입니다' }
    return this.#keep(saved, { refresh: provider.refreshToken, clientSecret }, provider)
  }

  /** 연결한 것을 목록에 넣고 로그인 정보를 암호화해 저장한다 */
  async #keep(saved: Saved, secret: Secret, provider: NasProvider): Promise<ConnectResult> {
    let error: string | undefined
    if (saved.save) {
      try {
        saved.secret = await this.#crypto.encrypt(JSON.stringify(secret))
      } catch {
        error = '이 컴퓨터에 로그인 정보를 저장하지 못했습니다'
      }
    }
    const list = this.#store.data.connections
    const at = list.findIndex((c) => c.id === saved.id)
    if (at >= 0) list[at] = saved
    else list.push(saved)
    const before = this.#live.get(saved.id)?.provider
    this.#set(saved.id, { status: 'connected', provider, secret, error })
    await this.#store.save()
    void before?.close()
    return { ok: true, id: saved.id }
  }

  async exportList(withPassword: boolean): Promise<Portable[]> {
    return Promise.all(this.#store.data.connections.map(async ({ id, secret: _s, session: _k, apis: _a, ...c }) => {
      // 저장하지 않기로 한 비밀번호는 내보내지 않는다
      const secret = withPassword && c.save ? await this.#secret(this.#saved(id)) : undefined
      if (c.cloud) return { ...c, ...(secret?.refresh ? { refresh: secret.refresh } : {}), ...(secret?.clientSecret ? { clientSecret: secret.clientSecret } : {}) }
      return { ...c, ...(secret?.password ? { password: secret.password } : {}) }
    }))
  }

  async importList(list: Portable[]): Promise<{ added: number; skipped: number }> {
    const all = this.#store.data.connections
    // 클라우드는 서비스와 계정이 같으면 같은 것이다. 계정을 모르면 앱 ID로 가린다
    const same = (a: Portable | Saved) => JSON.stringify(a.cloud ? [a.cloud, a.account || a.clientId] : [a.protocol ?? 'https', a.host, a.port, a.account])
    const have = new Set(all.map(same))
    const fresh: Saved[] = []
    for (const { password, refresh, clientSecret, ...c } of list) {
      if (have.has(same(c))) continue
      have.add(same(c))
      const s: Saved = { ...c, id: randomUUID(), color: c.color ?? freeColor([...all, ...fresh].map((x) => x.color)) }
      const secret: Secret = c.cloud ? { ...(refresh ? { refresh } : {}), ...(clientSecret ? { clientSecret } : {}) } : password ? { password } : {}
      if (Object.keys(secret).length) s.secret = await this.#crypto.encrypt(JSON.stringify(secret))
      fresh.push(s)
    }
    all.push(...fresh)
    await this.#store.save()
    for (const s of fresh) void this.reconnect(s.id)
    this.#changed()
    return { added: fresh.length, skipped: list.length - fresh.length }
  }

  async remove(id: string): Promise<void> {
    const provider = this.#live.get(id)?.provider
    this.#store.data.connections = this.#store.data.connections.filter((c) => c.id !== id)
    this.#live.delete(id)
    clearTimeout(this.#retry.get(id)?.timer)
    this.#retry.delete(id)
    this.#changed()
    await this.#store.save()
    await provider?.close()
  }

  /** keep: 앱을 끌 때. 비밀번호를 저장한 NAS는 로그아웃하지 않고 세션을 남겨 다음에 켤 때 바로 쓴다 */
  async closeAll(keep = false): Promise<void> {
    this.#stopped = true
    for (const r of this.#retry.values()) clearTimeout(r.timer)
    this.#retry.clear()
    let kept = false
    await Promise.all([...this.#live].map(async ([id, l]) => {
      const p = l.provider
      // 닫은 연결이 '연결됨'으로 남으면 다시 연결하지 않는다
      l.provider = undefined
      const was = l.status
      if (l.status === 'connected') l.status = 'offline'
      const s = this.#store.data.connections.find((c) => c.id === id)
      if (keep && was === 'connected' && p instanceof SynologyProvider && s?.save && s.secret) {
        const sid = p.keep()
        if (sid) {
          try {
            s.session = await this.#crypto.encrypt(sid)
            kept = true
          } catch {
            // 암호화하지 못하면 남기지 않는다
          }
        }
        return
      }
      return p?.close()
    }))
    if (kept) await this.#store.save()
  }

  provider(id: string): NasProvider {
    if (id === LOCAL && this.local) return this.local
    const l = this.#live.get(id)
    if (!l?.provider || l.status !== 'connected') throw new Error('NAS에 연결돼 있지 않습니다')
    return l.provider
  }

  async listAll(id: string, path: string): Promise<FileItem[]> {
    return this.use(id, (nas) => listAll(nas, path))
  }

  /** 네트워크나 로그인 문제면 그 NAS만 끊김으로 표시한다 */
  async use<T>(id: string, run: (nas: NasProvider) => Promise<T>): Promise<T> {
    const provider = this.provider(id)
    try {
      return await run(provider)
    } catch (e) {
      const live = this.#live.get(id)
      // 그사이 다시 연결됐다면 옛 연결의 오류로 새 연결을 끊지 않는다
      if (live && live.provider === provider) {
        if ((e instanceof SynologyError && e.api === 'SYNO.API.Auth') || e instanceof LoginError) this.#set(id, { ...live, status: 'login', error: e.message })
        else if (e instanceof CertificateError || NETWORK.test(String((e as { code?: unknown }).code)) || /응답이 없습니다|시간이 초과/.test((e as Error).message)) this.#set(id, { ...live, status: 'offline', error: message(e) })
      }
      throw e
    }
  }

  #saved(id: string): Saved {
    const s = this.#store.data.connections.find((c) => c.id === id)
    if (!s) throw new Error('목록에 없는 NAS입니다')
    return s
  }

  #set(id: string, live: Live): void {
    const before = this.#live.get(id)?.status
    this.#live.set(id, live)
    this.#changed()
    if (live.status === 'connected' && before !== 'connected') this.#connected(id)
  }

  /** 시험할 때 서비스 대신 쓸 주소 */
  #base(s: Saved): string | undefined {
    if (!this.cloudTest) return undefined
    return s.cloud === 'onedrive' ? this.cloudTest : `${this.cloudTest}/${s.cloud}`
  }

  #auth(s: Saved, clientSecret?: string): OAuth {
    const base = this.#base(s)
    const svc = SERVICES[s.cloud ?? 'onedrive'].auth
    return {
      authorize: base ? `${base}/authorize` : svc.authorize, token: base ? `${base}/token` : svc.token, scope: svc.scope, extra: svc.extra,
      clientId: s.clientId ?? '', ...(clientSecret ? { clientSecret } : {}),
    }
  }

  #cloud(s: Saved, secret: Secret, tokens?: Awaited<ReturnType<typeof login>>): CloudProvider {
    const base = this.#base(s)
    return SERVICES[s.cloud ?? 'onedrive'].make({
      auth: this.#auth(s, secret.clientSecret), refresh: secret.refresh ?? '', ...(tokens ? { tokens } : {}), ...(base ? { base } : {}),
      saveRefresh: (refresh) => this.#rotate(s.id, refresh),
    })
  }

  /** 서비스가 refresh 토큰을 바꿔 주면 새 것을 저장한다. 옛 것은 곧 쓸 수 없게 된다 */
  async #rotate(id: string, refresh: string): Promise<void> {
    const s = this.#store.data.connections.find((c) => c.id === id)
    const l = this.#live.get(id)
    if (!s) return
    const secret = { ...(l?.secret ?? (await this.#secret(s))), refresh }
    if (l) l.secret = secret
    try {
      s.secret = await this.#crypto.encrypt(JSON.stringify(secret))
      await this.#store.save()
    } catch {
      // 저장하지 못하면 다음에 켤 때 다시 로그인한다
    }
  }

  /** QuickConnect는 집과 밖에서 주소가 달라지므로 연결할 때마다 다시 찾는다 */
  async #make(s: Saved, secret: Secret, otp?: string): Promise<NasProvider> {
    if (s.cloud) return this.#cloud(s, secret)
    const target: Target = s.protocol === 'quickconnect' ? await this.#quickTarget(s) : { protocol: s.protocol, host: s.host, port: s.port, fingerprint: s.fingerprint }
    return new SynologyProvider(target, {
      account: s.account, password: secret.password ?? '', ...(otp ? { otp } : {}),
      ...(s.remember ? { deviceName: this.#device, ...(secret.deviceId ? { deviceId: secret.deviceId } : {}) } : {}),
      ...(await this.#session(s)),
    }, this.#apis.get(this.#nasKey(s)) ?? s.apis)
  }

  /** 앱을 끌 때 남겨 둔 세션. 한 번만 쓴다 */
  async #session(s: Saved): Promise<{ sid?: string }> {
    const kept = s.session
    if (!kept) return {}
    delete s.session
    await this.#store.save().catch(() => {})
    try {
      return { sid: await this.#crypto.decrypt(kept) }
    } catch {
      return {}
    }
  }

  /** 연결 상태. 진단에 쓴다 */
  timing(id: string): { took?: number; reused?: boolean } {
    const l = this.#live.get(id)
    return { took: l?.took, reused: l?.reused }
  }

  async #secret(s: Saved): Promise<Secret | undefined> {
    const live = this.#live.get(s.id)?.secret
    if (live || !s.secret) return live
    try {
      return JSON.parse(await this.#crypto.decrypt(s.secret)) as Secret
    } catch {
      // Mac에서 앱 서명이 바뀌는 등 풀 수 없으면 다시 입력받는다
      return undefined
    }
  }

  async #open(s: Saved, secret: Secret): Promise<void> {
    if (this.#live.get(s.id)?.status === 'connecting') return
    const before = this.#live.get(s.id)?.provider
    this.#set(s.id, { status: 'connecting', secret })
    void before?.close()
    let provider: NasProvider | undefined
    let next: Live
    let certificate = false
    const began = Date.now()
    try {
      provider = await this.#make(s, secret)
      await provider.connect()
      let reused: boolean | undefined
      if (provider instanceof SynologyProvider) {
        this.#apis.set(this.#nasKey(s), provider.apis)
        reused = provider.reused
        if (JSON.stringify(s.apis) !== JSON.stringify(provider.apis)) {
          s.apis = provider.apis
          if (this.#store.data.connections.includes(s)) await this.#store.save().catch(() => {})
        }
      }
      next = { status: 'connected', provider, secret, took: Date.now() - began, reused }
      s.useOtp ??= !!secret.deviceId // 0.0.2까지는 저장하지 않던 값
    } catch (e) {
      void provider?.close()
      this.#apis.delete(this.#nasKey(s))
      if (s.apis) {
        delete s.apis
        if (this.#store.data.connections.includes(s)) await this.#store.save().catch(() => {})
      }
      certificate = e instanceof CertificateError
      next = { status: (e instanceof SynologyError && e.api === 'SYNO.API.Auth') || e instanceof LoginError ? 'login' : 'offline', error: message(e), secret }
    }
    // 연결하는 동안 목록에서 지웠을 수 있다
    if (this.#store.data.connections.some((c) => c.id === s.id) && this.#live.get(s.id)?.status === 'connecting') {
      this.#set(s.id, next)
      // 인증서가 바뀐 것은 다시 시도해도 같다. 사용자가 확인해야 한다
      this.#later(s.id, next.status === 'offline' && !certificate)
    } else void provider?.close()
  }

  /** 끊기면 점점 긴 간격으로 다시 연결한다. 앱을 켤 때 네트워크가 아직 준비되지 않았거나 NAS가 잠시 꺼진 경우 */
  #later(id: string, offline: boolean): void {
    const r = this.#retry.get(id)
    clearTimeout(r?.timer)
    if (!offline || this.#stopped) return void this.#retry.delete(id)
    const tries = (r?.tries ?? 0) + 1
    const ms = this.retryDelays[Math.min(tries, this.retryDelays.length) - 1]!
    const timer = setTimeout(() => {
      if (this.#live.get(id)?.status === 'offline' && this.#store.data.connections.some((c) => c.id === id)) void this.reconnect(id)
    }, ms)
    timer.unref?.()
    this.#retry.set(id, { timer, tries })
  }

  /** 네트워크가 돌아왔거나 잠에서 깼을 때. 기다리지 않고 끊긴 것을 모두 다시 연결한다 */
  retryNow(): void {
    for (const [id, r] of this.#retry) { clearTimeout(r.timer); this.#retry.set(id, { tries: 0 }) }
    for (const c of this.views()) if (c.status === 'offline') void this.reconnect(c.id)
  }

  #nasKey(s: Saved): string {
    return `${s.protocol ?? 'https'}|${s.host}|${s.port}`
  }

  /** QuickConnect: 지난번에 바로 닿은 주소가 지금도 닿으면 안내 서버에 묻지 않는다 */
  async #quickTarget(s: Saved): Promise<Target> {
    const hint: Target | undefined = s.quick && { protocol: s.quick.protocol ?? 'https', host: s.quick.host, port: s.quick.port }
    if (hint && (await this.#reach(hint))) return hint
    const t = await this.#quick(s.host)
    // 릴레이는 쿠키가 붙고 오래가지 않아 기억하지 않는다
    const keep = t.headers ? undefined : { host: t.host, port: t.port, ...(t.protocol === 'http' ? { protocol: 'http' as const } : {}) }
    if (JSON.stringify(keep) !== JSON.stringify(s.quick)) {
      if (keep) s.quick = keep
      else delete s.quick
      if (this.#store.data.connections.includes(s)) void this.#store.save()
    }
    return t
  }
}

/** 인증서는 아직 승인 전이다. 로그인 정보 없이 DSM인지만 묻고, 승인은 그다음에 받는다.
 *  앞의 포트를 먼저 고르되, 뒤의 포트가 DSM으로 답했으면 앞의 포트는 잠깐만 더 기다린다 (막힌 443이 6초를 잡지 않게) */
async function findPort(host: string, ports: number[], grace = 600): Promise<number> {
  const got: (boolean | undefined)[] = ports.map(() => undefined)
  return new Promise((resolve) => {
    let late: NodeJS.Timeout | undefined
    const ok = (p: number) => { clearTimeout(late); resolve(p) }
    const decide = (force: boolean) => {
      for (const [i, g] of got.entries()) {
        if (g === undefined && !force) return
        if (g) return ok(ports[i]!)
      }
      if (got.every((g) => g === false)) ok(ports[0]!)
    }
    ports.forEach(async (port, i) => {
      try {
        const { fingerprint } = await inspectCertificate({ host, port }, 6000)
        got[i] = await isDsm({ host, port, fingerprint })
      } catch {
        got[i] = false
      }
      if (got[i] && !late) late = setTimeout(() => decide(true), grace)
      decide(false)
    })
  })
}

export async function listAll(nas: NasProvider, path: string, signal?: AbortSignal): Promise<FileItem[]> {
  const found = new Map<string, FileItem>()
  for (let offset = 0; ; offset += PAGE) {
    signal?.throwIfAborted()
    const { total, items } = await nas.list(path, { offset, limit: PAGE })
    for (const i of items) found.set(i.path, i)
    if (!items.length || offset + items.length >= total) return [...found.values()]
  }
}

/** 서비스마다 로그인 주소와 파일을 다루는 것 */
const SERVICES: Record<CloudKind, { auth: Pick<OAuth, 'authorize' | 'token' | 'scope' | 'extra'>; make: (o: CloudOptions) => CloudProvider }> = {
  onedrive: { auth: ONEDRIVE, make: (o) => new OneDriveProvider(o) },
  google: { auth: GOOGLE, make: (o) => new GoogleDriveProvider(o) },
  dropbox: { auth: DROPBOX, make: (o) => new DropboxProvider(o) },
  box: { auth: BOX, make: (o) => new BoxProvider(o) },
}
