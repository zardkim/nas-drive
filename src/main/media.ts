// 영상과 음악을 받으면서 바로 재생한다. 화면이 풀지 못하는 형식은 FFmpeg로 바꿔 가며 보낸다.
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'
import type { MediaPlan } from '../shared/api.ts'
import { SCHEME } from '../shared/open.ts'
import { serveFile, type Use } from './viewer.ts'

export type Probe = { duration: number; container: string; video?: { codec: string; pixel: string }; audio?: string }

/** `ffmpeg -i`가 알려 주는 내용을 읽는다 */
export function parseProbe(out: string): Probe | undefined {
  const container = /^Input #0, ([^ ]+), from/m.exec(out)?.[1]
  if (!container) return
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(out)
  // 음악 파일의 앨범 그림은 영상이 아니다
  const v = out.split('\n').find((l) => /Stream #0:\d+.*: Video: /.test(l) && !l.includes('(attached pic)'))
  const video = v && /Video: (\w+)/.exec(v)
  const audio = /Stream #0:\d+.*: Audio: (\w+)/.exec(out)?.[1]
  return {
    duration: d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : 0, container,
    ...(video ? { video: { codec: video[1]!, pixel: /\b(yuvj?\d+p\w*|nv12|p010\w*|gbr\w*|rgb\w*)/.exec(v)?.[1] ?? '' } } : {}), ...(audio ? { audio } : {}),
  }
}

/** direct: 그대로 재생. copy: 영상은 그대로 두고 소리와 포장만 바꾼다. encode: 영상까지 바꾼다 */
export function plan(p: Probe, hevc: boolean): MediaPlan {
  const h264 = p.video?.codec === 'h264' && /^yuvj?420p$/.test(p.video.pixel)
  const modern = p.video !== undefined && (h264 || ['vp8', 'vp9', 'av1'].includes(p.video.codec) || (hevc && p.video.codec === 'hevc'))
  const sound = p.audio === undefined || ['aac', 'mp3', 'opus', 'vorbis', 'flac'].includes(p.audio) || (!p.video && /^pcm_(s16le|s24le|u8|f32le)$/.test(p.audio))
  const box = /^(mov,mp4|matroska|mp3|ogg|flac|wav|aac)/.test(p.container)
  const mode = box && sound && (modern || !p.video) ? 'direct' : h264 || (hevc && p.video?.codec === 'hevc') ? 'copy' : 'encode'
  return { mode, duration: p.duration, video: p.video?.codec, audio: p.audio }
}

export class Media {
  #ffmpeg: string
  #use: Use
  #secret = randomBytes(24).toString('hex')
  #server: Promise<Server> | undefined
  #running = new Set<ChildProcess>()
  constructor(ffmpeg: string, use: Use) {
    this.#ffmpeg = ffmpeg
    this.#use = use
  }
  get running(): number {
    return this.#running.size
  }

  /** FFmpeg는 이 컴퓨터 안에서만 열리는 주소로 파일을 읽는다. NAS의 주소와 로그인 정보는 넘기지 않는다 */
  #listen(): Promise<Server> {
    this.#server ??= new Promise((ok, no) => {
      const s = createServer((q, r) => {
        const prefix = `/${this.#secret}/`
        if (q.method !== 'GET' || !q.url?.startsWith(prefix)) return void r.writeHead(403).end()
        const range = q.headers.range
        void serveFile(new Request(`${SCHEME}://${q.url.slice(prefix.length)}`, { headers: range ? { range } : {} }), this.#use).then((res) => {
          r.writeHead(res.status, Object.fromEntries(res.headers))
          if (!res.body) return void r.end()
          const body = Readable.fromWeb(res.body as ReadableStream)
          body.on('error', () => r.destroy())
          r.on('close', () => body.destroy())
          body.pipe(r)
        }, () => r.destroy())
      })
      s.requestTimeout = 0
      s.once('error', no)
      s.listen(0, '127.0.0.1', () => ok(s))
    })
    return this.#server
  }
  async #input(url: URL): Promise<string> {
    const { port } = (await this.#listen()).address() as AddressInfo
    return `http://127.0.0.1:${port}/${this.#secret}/${url.hostname}${url.pathname}`
  }

  async probe(url: string, hevc: boolean): Promise<MediaPlan> {
    const input = await this.#input(new URL(url))
    const out = await new Promise<string>((ok) => {
      const c = execFile(this.#ffmpeg, ['-hide_banner', '-nostdin', '-i', input], { timeout: 45_000, maxBuffer: 4 << 20, windowsHide: true }, (_e, _o, err) => {
        this.#running.delete(c)
        ok(err)
      })
      this.#running.add(c)
    })
    const p = parseProbe(out)
    if (p) return plan(p, hevc)
    // FFmpeg가 못 읽으면 그대로 시도하고, NAS가 준 오류는 화면이 따로 물어본다
    return { mode: 'direct', duration: 0 }
  }

  /** ?play=copy|encode&at=초 */
  async stream(request: Request): Promise<Response> {
    const u = new URL(request.url)
    const copy = u.searchParams.get('play') === 'copy'
    const at = Math.max(0, Number(u.searchParams.get('at')) || 0)
    const input = await this.#input(u)
    const video = copy ? ['-c:v', 'copy', ...(u.searchParams.has('hevc') ? ['-tag:v', 'hvc1'] : [])]
      : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-maxrate', '12M', '-bufsize', '24M', '-pix_fmt', 'yuv420p', '-vf', "yadif=deint=interlaced,scale=w='trunc(min(1920,iw)/2)*2':h=-2", '-g', '60']
    const c = spawn(this.#ffmpeg, [
      '-hide_banner', '-loglevel', 'error', '-nostdin', '-fflags', '+genpts', ...(at ? ['-noaccurate_seek', '-ss', at.toFixed(2)] : []), '-i', input,
      '-map', '0:V:0?', '-map', '0:a:0?', '-sn', '-dn', ...video, '-c:a', 'aac', '-ac', '2', '-b:a', '192k',
      '-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-frag_duration', '1000000', '-f', 'mp4', 'pipe:1',
    ], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    this.#running.add(c)
    c.once('close', () => this.#running.delete(c))
    c.once('error', () => this.#running.delete(c))
    const kill = () => void c.kill('SIGKILL')
    request.signal.addEventListener('abort', kill)
    c.stdout.once('close', kill)
    c.stdout.on('error', () => {})
    return new Response(Readable.toWeb(c.stdout) as ReadableStream<Uint8Array> as unknown as BodyInit, { headers: { 'Content-Type': 'video/mp4', 'Cache-Control': 'no-store', 'Accept-Ranges': 'none' } })
  }

  close(): void {
    for (const c of this.#running) c.kill('SIGKILL')
    void this.#server?.then((s) => { s.close(); s.closeAllConnections() }, () => {})
  }
}
