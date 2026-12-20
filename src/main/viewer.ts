// 보기 화면에 NAS의 파일을 바로 흘려보낸다. 디스크에 저장하지 않는다.
import { Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'
import type { NasProvider } from '../nas/types.ts'
import { mimeOf } from '../shared/open.ts'
import { tr } from '../shared/i18n.ts'
import { message } from './errors.ts'

export type Use = <T>(id: string, run: (nas: NasProvider) => Promise<T>) => Promise<T>

export async function serveFile(request: Request, use: Use): Promise<Response> {
  const u = new URL(request.url)
  const plain = { 'Content-Type': 'text/plain; charset=utf-8' }
  let path: string
  try {
    path = decodeURIComponent(u.pathname)
  } catch {
    return new Response('', { status: 400 })
  }
  const mime = mimeOf(path)
  if (request.method !== 'GET' || !mime) return new Response('', { status: 403 })
  const thumb = u.searchParams.has('thumb')
  const m = thumb ? null : /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range') ?? '')
  try {
    const d = await use(u.hostname, (nas) => thumb ? nas.thumbnail(path) : nas.download(path, { patient: true }, m ? { start: Number(m[1]), ...(m[2] ? { end: Number(m[2]) } : {}) } : undefined))
    d.body.on('error', () => {}) // 보다가 닫으면 전송이 중간에 끊긴다
    return new Response(Readable.toWeb(d.body) as ReadableStream<Uint8Array> as unknown as BodyInit, {
      status: d.partial ? 206 : 200,
      headers: {
        'Content-Type': thumb ? 'image/jpeg' : mime, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Access-Control-Allow-Origin': '*',
        // 그림 파일(SVG) 안의 스크립트와 외부 주소를 막는다
        ...(mime === 'application/pdf' ? {} : { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" }),
        ...(d.size === undefined ? {} : { 'Content-Length': String(d.size) }),
        ...(d.range ? { 'Content-Range': d.range } : {}),
      },
    })
  } catch (e) {
    return new Response(tr(message(e)), { status: 502, headers: { ...plain, 'Access-Control-Allow-Origin': '*' } })
  }
}
