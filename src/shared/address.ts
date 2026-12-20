export type Protocol = 'http' | 'https'

/** 주소 칸의 글자를 이름과 포트로 나눈다. https는 포트를 적지 않으면 443이다 */
export function parseAddress(protocol: Protocol, text: string, port?: number): { host: string; port: number } {
  const t = text.trim()
  let u: URL | undefined
  if (t && !/[\s/@?#\\]/.test(t)) u = URL.parse(`${protocol}://${t}`) ?? undefined
  if (!u?.hostname) throw new Error('주소에는 이름이나 IP를 넣으세요. 예: 192.168.0.10')
  const typed = /:(\d+)$/.exec(t.replace(/^\[.*\]/, ''))?.[1]
  const n = typed ? Number(typed) : protocol === 'https' ? 443 : (port ?? 5000)
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error('포트는 1에서 65535 사이로 입력하세요')
  return { host: u.hostname.replace(/^\[|\]$/g, ''), port: n }
}
/** 주소 칸에 다시 보여 줄 글자. http는 포트 칸이 따로 있다 */
export function addressText(c: { protocol: Protocol; host: string; port: number }): string {
  const host = c.host.includes(':') ? `[${c.host}]` : c.host
  return c.protocol === 'https' && c.port !== 443 ? `${host}:${c.port}` : host
}
