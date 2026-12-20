// NAS 하나와 통신하는 HTTP(S) 클라이언트.
// Electron net은 Content-Length를 지정할 수 없어 Node https를 쓴다 (Synology 업로드에 필요).
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import tls from 'node:tls'
import type { IncomingMessage } from 'node:http'
import { Transform, type Duplex, type Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

/** fingerprint: 사용자가 승인한 인증서의 SHA-256 지문. 없으면 일반 인증서 검증 */
export type Target = { protocol?: 'http' | 'https'; host: string; port: number; fingerprint?: string; /** QuickConnect 릴레이에 모든 요청마다 붙이는 값 */ headers?: Record<string, string> }

export class CertificateError extends Error {
  override name = 'CertificateError'
}
export class HttpError extends Error {
  override name = 'HttpError'
  status: number
  constructor(status: number) {
    super(status === 413 ? '중간 프록시가 큰 파일을 막았습니다 (HTTP 413)' : status >= 300 && status < 400 ? `NAS가 다른 주소로 보냈습니다 (HTTP ${status}). 연결 방식을 https로 바꿔 보세요` : `NAS가 HTTP ${status}로 응답했습니다`)
    this.status = status
  }
}

const CONNECT_MS = 15_000
const IDLE_MS = 60_000

function tlsOptions(t: Target): tls.ConnectionOptions {
  return { host: t.host, port: t.port, ALPNProtocols: ['http/1.1'], ...(net.isIP(t.host) ? {} : { servername: t.host }) }
}

/** 연결 화면에서 지문을 보여 줄 때 쓴다. HTTP 요청은 보내지 않는다 */
export function inspectCertificate(t: Target, ms = CONNECT_MS): Promise<{ fingerprint: string; trusted: boolean; subject: string; validTo: string }> {
  return new Promise((ok, no) => {
    const s = tls.connect({ ...tlsOptions(t), rejectUnauthorized: false })
    s.setTimeout(ms, () => s.destroy(new Error('연결 시간이 초과됐습니다')))
    s.once('error', no)
    s.once('secureConnect', () => {
      const c = s.getPeerCertificate()
      const cn = c.subject?.CN
      ok({ fingerprint: c.fingerprint256, trusted: s.authorized, subject: Array.isArray(cn) ? cn.join(', ') : (cn ?? ''), validTo: c.valid_to })
      s.destroy()
    })
  })
}

/** 인증서를 확인한 뒤에야 소켓을 넘긴다. 다른 인증서면 요청(비밀번호 포함)이 한 바이트도 나가지 않는다 */
class VerifiedAgent extends https.Agent {
  #target: Target
  constructor(target: Target, keepAlive: boolean) {
    super({ keepAlive, maxSockets: 8 })
    this.#target = target
  }
  override createConnection(_options: https.RequestOptions, callback?: (err: Error | null, stream: Duplex) => void): undefined {
    // 실패하면 소켓 없이 오류만 넘긴다
    const done = callback as (err: Error | null, stream?: Duplex) => void
    const want = this.#target.fingerprint
    const s = tls.connect({ ...tlsOptions(this.#target), rejectUnauthorized: !want })
    const fail = (e: Error) => {
      s.destroy()
      done(e)
    }
    s.setTimeout(CONNECT_MS, () => s.destroy(new Error('연결 시간이 초과됐습니다')))
    s.once('error', fail)
    s.once('secureConnect', () => {
      if (want && s.getPeerCertificate().fingerprint256 !== want) {
        s.removeListener('error', fail)
        s.on('error', () => {})
        return fail(new CertificateError('NAS의 인증서가 승인한 것과 다릅니다'))
      }
      s.removeListener('error', fail)
      s.removeAllListeners('timeout')
      s.setTimeout(0)
      done(null, s)
    })
  }
}

export type SendOptions = {
  method: 'GET' | 'POST'
  path: string
  headers?: Record<string, string | number>
  body?: Buffer | { head: Buffer; file: Readable; size: number; tail: Buffer }
  signal?: AbortSignal
  /** 0이면 응답이 시작된 뒤에는 쉬어도 끊지 않는다 (재생을 잠시 멈춘 영상) */
  idleMs?: number
  onSent?: (bytes: number) => void
}

export class NasHttp {
  #target: Target
  #agent: http.Agent
  /** 업로드는 다시 보내기 어려우므로, NAS가 이미 닫았을 수 있는 쉬던 연결을 쓰지 않는다 */
  #uploadAgent: http.Agent
  constructor(target: Target) {
    this.#target = target
    const plain = target.protocol === 'http'
    this.#agent = plain ? new http.Agent({ keepAlive: true, maxSockets: 8 }) : new VerifiedAgent(target, true)
    this.#uploadAgent = plain ? new http.Agent({ maxSockets: 8 }) : new VerifiedAgent(target, false)
  }

  close(): void {
    this.#agent.destroy()
    this.#uploadAgent.destroy()
  }

  send(o: SendOptions): Promise<IncomingMessage> {
    return this.#send(o, true)
  }

  async #send(o: SendOptions, retry: boolean): Promise<IncomingMessage> {
    o.signal?.throwIfAborted()
    const b = o.body
    const length = b === undefined ? 0 : Buffer.isBuffer(b) ? b.length : b.head.length + b.size + b.tail.length
    const stream = b !== undefined && !Buffer.isBuffer(b)
    const plain = this.#target.protocol === 'http'
    const { Cookie: relay, ...extra } = this.#target.headers ?? {}
    const cookie = [relay, o.headers?.Cookie].filter(Boolean).join('; ')
    const req = (plain ? http : https).request({
      agent: stream ? this.#uploadAgent : this.#agent, host: this.#target.host, port: this.#target.port, method: o.method, path: o.path, signal: o.signal,
      // 이름을 밝히지 않는 요청을 막는 프록시가 있다
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; NAS-Drive)', Accept: '*/*', ...extra, ...o.headers, ...(cookie ? { Cookie: cookie } : {}), ...(b === undefined ? {} : { 'Content-Length': length }) },
    })
    // https는 VerifiedAgent가 같은 시간 안에 끊는다
    if (plain) req.once('socket', (s) => {
      if (!s.connecting) return
      const t = setTimeout(() => req.destroy(new Error('연결 시간이 초과됐습니다')), CONNECT_MS)
      for (const e of ['connect', 'close'] as const) s.once(e, () => clearTimeout(t))
    })
    req.setTimeout(o.idleMs || IDLE_MS, () => req.destroy(new Error('NAS 응답이 없습니다')))
    if (o.idleMs === 0) req.once('response', () => req.setTimeout(0))
    const response = new Promise<IncomingMessage>((ok, no) => {
      req.once('response', ok)
      req.on('error', no)
    })
    if (b === undefined || Buffer.isBuffer(b)) {
      req.end(b)
      try {
        return await response
      } catch (e) {
        // 쉬던 연결을 NAS가 먼저 닫은 경우. 새 연결로 한 번만 다시 보낸다
        const closed = ['ECONNRESET', 'EPIPE'].includes((e as NodeJS.ErrnoException).code ?? '')
        if (retry && closed && req.reusedSocket) return this.#send(o, false)
        throw e
      }
    }
    const sent = pipeline(b.file, frame(b.head, b.size, b.tail, o.onSent), req)
    sent.catch(() => {})
    response.catch(() => {})
    // 본문을 다 받기 전에 NAS가 오류로 답할 수도 있다
    return Promise.race([response, sent.then(() => response)])
  }
}

/** 파일 앞뒤에 multipart 머리와 꼬리를 붙이고, 알린 크기와 실제 크기가 같은지 확인한다 */
function frame(head: Buffer, size: number, tail: Buffer, onSent?: (bytes: number) => void): Transform {
  let sent = 0
  let first = true
  const changed = () => new Error('전송 중에 파일 크기가 바뀌었습니다')
  return new Transform({
    transform(chunk: Buffer, _enc, cb) {
      if (first) this.push(head)
      first = false
      sent += chunk.length
      if (sent > size) return cb(changed())
      onSent?.(sent)
      cb(null, chunk)
    },
    flush(cb) {
      if (sent !== size) return cb(changed())
      if (first) this.push(head)
      this.push(tail)
      cb()
    },
  })
}

const JSON_MAX = 64 << 20
export async function readJson(res: IncomingMessage): Promise<unknown> {
  const parts: Buffer[] = []
  let size = 0
  for await (const c of res) {
    parts.push(c as Buffer)
    // 목록 한 번은 커도 몇 MB다. 끝없이 보내는 서버에 메모리를 다 쓰지 않는다
    if ((size += (c as Buffer).length) > JSON_MAX) throw new Error('NAS의 응답이 너무 깁니다')
  }
  if (res.statusCode !== 200) throw new HttpError(res.statusCode ?? 0)
  try {
    return JSON.parse(Buffer.concat(parts).toString('utf8'))
  } catch {
    throw new Error(`DSM이 아닌 곳에서 응답했습니다. 주소와 포트를 확인하세요 (${res.headers['content-type'] ?? '종류 없음'})`)
  }
}
