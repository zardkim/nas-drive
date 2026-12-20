// 영상과 음악을 받으면서 바로 재생한다. 화면이 풀지 못하는 형식은 FFmpeg로 바꿔 가며 보낸다.
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'
import type { MediaInfo, MediaPlan } from '../shared/api.ts'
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

const TAGS = ['title', 'artist', 'album', 'album_artist', 'date', 'genre', 'track'] as const
/** 예전 한국 음악 파일은 태그가 EUC-KR인데 다른 글자로 표시돼 있다. 글자가 모두 한글 범위일 때만 바로잡는다 */
export function fixKorean(s: string): string {
  if (!/[\x80-\xff]/.test(s) || !/^(?:[\x00-\x7f]|[\xb0-\xc8][\xa1-\xfe])+$/.test(s)) return s
  return new TextDecoder('euc-kr').decode(Buffer.from(s, 'latin1'))
}
/** 정보 창에 보여 줄 내용을 `ffmpeg -i`의 출력에서 읽는다 */
export function parseInfo(out: string): MediaInfo | undefined {
  const p = parseProbe(out)
  if (!p) return
  const lines = out.split(/\r?\n/)
  const streams = lines.filter((l) => /^ +Stream #0:\d+/.test(l))
  const v = streams.find((l) => l.includes(': Video: ') && !l.includes('(attached pic)'))
  const sounds = streams.filter((l) => l.includes(': Audio: '))
  const a = sounds[0]
  const num = (l: string, r: RegExp) => Number(r.exec(l)?.[1] ?? 0)
  const [, width, height] = /, (\d{2,5})x(\d{2,5})/.exec(v ?? '') ?? []
  // 태그는 파일 전체에 붙거나(mp3, m4a, flac) 소리에 붙는다(ogg). 앨범 그림과 장의 제목은 읽지 않는다
  const tags: MediaInfo['tags'] = {}
  let mine = true
  for (const l of lines) {
    if (/^ +Stream #/.test(l)) mine = l === a
    else if (/^ +(Chapters?|Program)\b/.test(l)) mine = false
    const m = mine && /^ +(\w+) *: (.*)$/.exec(l)
    const k = m && TAGS.find((x) => x === m[1]!.toLowerCase())
    if (k && m[2]!.trim()) tags[k] ??= fixKorean(m[2]!.trim()).slice(0, 300)
  }
  return {
    duration: p.duration, container: p.container, bitrate: num(out, /Duration: .*bitrate: (\d+) kb\/s/), cover: streams.some((l) => l.includes('(attached pic)')), tags,
    ...(v && p.video ? { video: { codec: p.video.codec, profile: /Video: \w+ \(([^)/]+)\)/.exec(v)?.[1] ?? '', width: Number(width ?? 0), height: Number(height ?? 0), fps: num(v, /([\d.]+) fps/), bits: Number(/p0?(10|12|16)/.exec(p.video.pixel)?.[1] ?? 8), hdr: v.includes('smpte2084') ? 'HDR10' : v.includes('arib-std-b67') ? 'HLG' : '' } } : {}),
    ...(a && p.audio ? { audio: { codec: p.audio, rate: num(a, /(\d+) Hz/), channels: /Hz, ([^,]+)/.exec(a)?.[1]?.trim() ?? '', bitrate: num(a, /(\d+) kb\/s/), count: sounds.length } } : {}),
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

/** 실제 영상, 음악, 이미지 형식만 읽는다. 이름만 영상인 재생 목록(hls, dash, concat 등)은 안에 적힌 다른 주소로 접속할 수 있어 뺀다 */
const FORMATS = 'mov,matroska,webm,avi,asf,flv,live_flv,mpeg,mpegts,mpegvideo,m4v,h264,hevc,av1,obu,vc1,dv,mxf,rm,ogg,mp3,aac,ac3,eac3,dts,truehd,flac,wav,w64,aiff,caf,ape,wv,tta,tak,amr,au,jpeg_pipe,png_pipe,gif,gif_pipe,bmp_pipe,webp_pipe,tiff_pipe,ico'
/** 이 컴퓨터 안의 주소 말고 파일이나 다른 방식으로는 읽지 못한다 */
export const SAFE = ['-protocol_whitelist', 'http,tcp', '-format_whitelist', FORMATS]

export class Media {
  #ffmpeg: string
  #use: Use
  /** 주소마다 파일 하나만 열린다. FFmpeg가 끝나면 주소도 사라진다 */
  #open = new Map<string, URL>()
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
        const file = this.#open.get(q.url?.slice(1) ?? '')
        if (q.method !== 'GET' || !file) return void r.writeHead(403).end()
        const range = q.headers.range
        void serveFile(new Request(`${SCHEME}://${file.hostname}${file.pathname}`, { headers: range ? { range } : {} }), this.#use).then((res) => {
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
  async #input(url: URL): Promise<{ input: string[]; done: (c: ChildProcess) => void }> {
    const { port } = (await this.#listen()).address() as AddressInfo
    const token = randomBytes(24).toString('hex')
    this.#open.set(token, url)
    return { input: [...SAFE, '-i', `http://127.0.0.1:${port}/${token}`], done: (c) => { this.#running.delete(c); this.#open.delete(token) } }
  }

  /** 정보 창은 항목을 빠르게 옮겨 다니므로 앞의 것을 멈추고 하나만 읽는다 */
  #peek: ChildProcess | undefined
  async info(url: string): Promise<MediaInfo | undefined> {
    return parseInfo(await this.#ask(url, (c) => { this.#peek?.kill('SIGKILL'); this.#peek = c }))
  }
  async probe(url: string, hevc: boolean): Promise<MediaPlan> {
    const p = parseProbe(await this.#ask(url))
    if (p) return plan(p, hevc)
    // FFmpeg가 못 읽으면 그대로 시도하고, NAS가 준 오류는 화면이 따로 물어본다
    return { mode: 'direct', duration: 0 }
  }
  async #ask(url: string, started?: (c: ChildProcess) => void): Promise<string> {
    const { input, done } = await this.#input(new URL(url))
    return new Promise<string>((ok) => {
      const c = execFile(this.#ffmpeg, ['-hide_banner', '-nostdin', ...input], { timeout: 45_000, maxBuffer: 4 << 20, windowsHide: true }, (_e, _o, err) => {
        done(c)
        ok(err)
      })
      this.#running.add(c)
      started?.(c)
    })
  }

  /** ?still=초 : 영상의 한 장면, 음악의 앨범 그림, 화면이 못 그리는 이미지를 작은 JPEG로 만든다 */
  async still(request: Request): Promise<Response> {
    const u = new URL(request.url)
    const at = Math.max(0, Number(u.searchParams.get('still')) || 0)
    const { input, done } = await this.#input(u)
    const jpg = await new Promise<Buffer>((ok) => {
      const c = execFile(this.#ffmpeg, ['-hide_banner', '-loglevel', 'error', '-nostdin', ...(at ? ['-noaccurate_seek', '-ss', at.toFixed(2)] : []), ...input, '-map', '0:v:0', '-frames:v', '1', '-vf', "scale=w='min(640,iw)':h=-2", '-c:v', 'mjpeg', '-pix_fmt', 'yuvj420p', '-q:v', '4', '-f', 'image2pipe', 'pipe:1'],
        { timeout: 45_000, maxBuffer: 8 << 20, windowsHide: true, encoding: 'buffer' }, (_e, data) => {
          done(c)
          ok(data)
        })
      this.#running.add(c)
      request.signal.addEventListener('abort', () => void c.kill('SIGKILL'))
    })
    return new Response(new Uint8Array(jpg), { status: jpg.length ? 200 : 502, headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' } })
  }

  /** ?play=copy|encode&at=초 */
  async stream(request: Request): Promise<Response> {
    const u = new URL(request.url)
    const copy = u.searchParams.get('play') === 'copy'
    const at = Math.max(0, Number(u.searchParams.get('at')) || 0)
    const { input, done } = await this.#input(u)
    const video = copy ? ['-c:v', 'copy', ...(u.searchParams.has('hevc') ? ['-tag:v', 'hvc1'] : [])]
      : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-maxrate', '12M', '-bufsize', '24M', '-pix_fmt', 'yuv420p', '-vf', "yadif=deint=interlaced,scale=w='trunc(min(1920,iw)/2)*2':h=-2", '-g', '60']
    const c = spawn(this.#ffmpeg, [
      '-hide_banner', '-loglevel', 'error', '-nostdin', '-fflags', '+genpts', ...(at ? ['-noaccurate_seek', '-ss', at.toFixed(2)] : []), ...input,
      '-map', '0:V:0?', '-map', '0:a:0?', '-sn', '-dn', ...video, '-c:a', 'aac', '-ac', '2', '-b:a', '192k',
      '-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-frag_duration', '1000000', '-f', 'mp4', 'pipe:1',
    ], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    this.#running.add(c)
    c.once('close', () => done(c))
    c.once('error', () => done(c))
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
