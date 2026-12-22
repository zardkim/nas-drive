// 클라우드 로그인: 기본 브라우저에서 로그인하면 이 컴퓨터 안의 주소로 돌아온다 (OAuth 2.0, PKCE).
// 비밀번호는 앱이 보지 않는다. 받은 토큰만 암호화해 저장한다.
import { createHash, randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { REDIRECT, REDIRECT_PORT } from '../shared/cloud.ts'

export type OAuth = {
  authorize: string; token: string; scope: string; clientId: string; clientSecret?: string
  /** 서비스마다 더 붙이는 값 */
  extra?: Record<string, string>
}
export type Tokens = { access: string; refresh: string; /** ms */ expires: number }
/** 다시 로그인해야 한다. 연결은 '로그인 필요'로 표시한다 */
export class LoginError extends Error {
  override name = 'LoginError'
}
/** 브라우저에 보여 줄 마지막 화면의 글 */
export type Page = { title: string; ok: string; fail: string }

const WAIT_MS = 10 * 60_000
const b64 = (b: Buffer) => b.toString('base64url')
const html = (title: string, text: string) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title><body style="font:16px system-ui;margin:15vh auto;max-width:32em;padding:0 1em;text-align:center"><h1 style="font-size:20px">${esc(title)}</h1><p>${esc(text)}</p>`
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** 브라우저에서 로그인을 받고 토큰을 돌려준다. open은 브라우저를 여는 함수 */
export async function login(o: OAuth, open: (url: string) => Promise<void>, page: Page, signal: AbortSignal): Promise<Tokens> {
  const verifier = b64(randomBytes(32))
  const state = b64(randomBytes(16))
  let done!: (code: string) => void
  let fail!: (e: Error) => void
  const got = new Promise<string>((ok, no) => { done = ok; fail = no })
  // 브라우저를 여는 동안 거절이 먼저 올 수 있다. 나중에 기다릴 때 받는다
  got.catch(() => {})
  const answer: Parameters<typeof createServer>[1] = (req, res) => {
    const u = new URL(req.url ?? '/', REDIRECT)
    // 브라우저가 함께 묻는 favicon 같은 것은 무시한다
    if (u.pathname !== '/' || !u.searchParams.has('state')) return void res.writeHead(404).end()
    const ok = u.searchParams.get('state') === state && u.searchParams.get('code')
    res.writeHead(ok ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(html(page.title, ok ? page.ok : page.fail))
    if (ok) done(ok)
    else if (u.searchParams.get('state') === state) fail(new Error(u.searchParams.get('error') === 'access_denied' ? '로그인을 취소했거나 권한을 허락하지 않았습니다' : '로그인하지 못했습니다'))
  }
  const servers = await listen(answer)
  const stop = () => fail(new Error('로그인을 취소했습니다'))
  signal.addEventListener('abort', stop)
  const timer = setTimeout(() => fail(new Error('로그인을 기다리다 시간이 지났습니다. 다시 시도하세요')), WAIT_MS)
  try {
    const q = new URLSearchParams({
      client_id: o.clientId, response_type: 'code', redirect_uri: REDIRECT, ...(o.scope ? { scope: o.scope } : {}), state,
      code_challenge: b64(createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256', ...o.extra,
    })
    await open(`${o.authorize}?${q}`)
    const code = await got
    return await tokens(o, { grant_type: 'authorization_code', code, redirect_uri: REDIRECT, code_verifier: verifier })
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', stop)
    for (const s of servers) s.close()
  }
}

/** 저장해 둔 토큰으로 새 토큰을 받는다. 서비스가 새 refresh 토큰을 주면 그것을 저장해야 한다 */
export async function refresh(o: OAuth, token: string): Promise<Tokens> {
  return tokens(o, { grant_type: 'refresh_token', refresh_token: token }, token)
}

async function tokens(o: OAuth, body: Record<string, string>, old?: string): Promise<Tokens> {
  let res: Response
  try {
    res = await fetch(o.token, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({ client_id: o.clientId, ...(o.clientSecret ? { client_secret: o.clientSecret } : {}), ...body }), signal: AbortSignal.timeout(30_000),
    })
  } catch (e) {
    throw network(e)
  }
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string }
  if (!res.ok || !j.access_token) {
    // 토큰이 만료되거나 취소됐다. 서버 오류는 잠시 뒤 다시 연결해 본다
    if (res.status === 400 || res.status === 401) throw new LoginError(j.error === 'invalid_client' || j.error === 'unauthorized_client' ? '클라이언트 ID나 비밀키가 맞지 않습니다' : '다시 로그인하세요')
    throw Object.assign(new Error('클라우드가 응답하지 않습니다'), { code: 'ECONNRESET' })
  }
  const r = j.refresh_token ?? old
  if (!r) throw new LoginError('다시 로그인하세요')
  return { access: j.access_token, refresh: r, expires: Date.now() + (j.expires_in ?? 3600) * 1000 }
}

/** fetch의 네트워크 오류는 원인에 코드가 있다. 연결이 끊김으로 표시되도록 꺼낸다 */
export function network(e: unknown): Error {
  if ((e as Error)?.name === 'AbortError' || (e as Error)?.name === 'TimeoutError') return e as Error
  const code = (e as { cause?: { code?: unknown } })?.cause?.code
  return Object.assign(new Error('클라우드에 연결할 수 없습니다'), { code: typeof code === 'string' ? code : 'ECONNRESET' })
}

/** IPv4와 IPv6 모두에서 받는다. 브라우저가 localhost를 어느 쪽으로 찾을지 모른다 */
async function listen(answer: Parameters<typeof createServer>[1]): Promise<Server[]> {
  const up = (host: string) => new Promise<Server>((ok, no) => {
    const s = createServer(answer)
    s.once('error', no)
    s.listen(REDIRECT_PORT, host, () => ok(s))
  })
  const [v4, v6] = await Promise.allSettled([up('127.0.0.1'), up('::1')])
  if (v4.status === 'rejected') {
    if (v6.status === 'fulfilled') v6.value.close()
    const code = (v4.reason as { code?: string }).code
    throw new Error(code === 'EADDRINUSE' ? '다른 프로그램이 로그인에 쓰는 포트(53980)를 쓰고 있습니다' : '로그인을 받을 준비를 하지 못했습니다')
  }
  return v6.status === 'fulfilled' ? [v4.value, v6.value] : [v4.value]
}
