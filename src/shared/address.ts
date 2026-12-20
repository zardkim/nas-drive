export type Protocol = 'http' | 'https' | 'quickconnect'

/** 주소 칸의 글자를 이름과 포트로 나눈다. https는 포트를 적지 않으면 443이다. QuickConnect는 이름을 'ID.quickconnect.to'로 맞춘다 */
export function parseAddress(protocol: Protocol, text: string, port?: number): { host: string; port: number } {
  if (protocol === 'quickconnect') {
    const host = quickConnect(text) ?? quickConnect(`${text.trim()}.quickconnect.to`)
    if (!host) throw new Error('QuickConnect ID를 넣으세요. 예: mynas 또는 mynas.quickconnect.to')
    return { host, port: 443 }
  }
  const t = text.trim()
  let u: URL | undefined
  if (t && !/[\s/@?#\\]/.test(t)) u = URL.parse(`${protocol}://${t}`) ?? undefined
  if (!u?.hostname) throw new Error('주소에는 이름이나 IP를 넣으세요. 예: 192.168.0.10')
  const typed = portIn(t)
  const n = typed ?? (protocol === 'https' ? 443 : (port ?? 5000))
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error('포트는 1에서 65535 사이로 입력하세요')
  return { host: u.hostname.replace(/^\[|\]$/g, ''), port: n }
}
/** 주소 뒤에 직접 적은 포트 */
export function portIn(text: string): number | undefined {
  const typed = /:(\d+)$/.exec(text.trim().replace(/^\[.*\]/, ''))?.[1]
  return typed ? Number(typed) : undefined
}
/** 브라우저에서 복사한 QuickConnect 주소의 여러 모양을 하나로 맞춘다. 아니면 undefined */
export function quickConnect(text: string): string | undefined {
  const t = text.trim().toLowerCase().replace(/^https?:\/\//, '')
  const m = /^(?:www\.)?quickconnect\.(to|cn)\/([a-z][a-z0-9-]*)(?:[/?#].*)?$/.exec(t)
  if (m) return `${m[2]}.quickconnect.${m[1]}`
  const h = /^([a-z][a-z0-9-]*)(?:\.[a-z0-9-]+)?\.quickconnect\.(to|cn)(?::443)?(?:[/?#].*)?$/.exec(t)
  return h && h[1] !== 'global' && h[1] !== 'www' ? `${h[1]}.quickconnect.${h[2]}` : undefined
}
/** 주소 칸에 다시 보여 줄 글자. http는 포트 칸이 따로 있다 */
export function addressText(c: { protocol: Protocol; host: string; port: number }): string {
  const host = c.host.includes(':') ? `[${c.host}]` : c.host
  return c.protocol === 'https' && c.port !== 443 ? `${host}:${c.port}` : host
}
/** 목록에 보여 줄 전체 주소 */
export function fullAddress(c: { protocol: Protocol; host: string; port: number }): string {
  return c.protocol === 'quickconnect' ? c.host : `${c.protocol}://${addressText(c)}${c.protocol === 'http' ? `:${c.port}` : ''}`
}
