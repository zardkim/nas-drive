import { useEffect, useState, type ReactNode } from 'react'
import { LOCAL } from '../shared/api.ts'
import type { DocPreview, FileItem, MediaInfo } from '../shared/api.ts'
import { fileUrl, needsPreview, openKind } from '../shared/open.ts'
import { date, kind, parentOf, size } from './format.ts'
import { FileIcon } from './icons.tsx'
import { clock } from './Player.tsx'
import { decodeText } from './Viewer.tsx'
import { t } from '../shared/i18n.ts'

const CODEC: Record<string, string> = {
  h264: 'H.264', hevc: 'H.265 (HEVC)', av1: 'AV1', mpeg4: 'MPEG-4', mpeg2video: 'MPEG-2', mpeg1video: 'MPEG-1', wmv3: 'WMV 9', wmv2: 'WMV 8', vc1: 'VC-1', msmpeg4v3: 'DivX 3', mjpeg: 'Motion JPEG', prores: 'ProRes',
  ac3: 'Dolby Digital (AC-3)', eac3: 'Dolby Digital Plus (E-AC-3)', truehd: 'Dolby TrueHD', vorbis: 'Vorbis', opus: 'Opus', wmav1: 'WMA', wmav2: 'WMA', wmapro: 'WMA Pro', wmalossless: 'WMA Lossless',
}
const codec = (c: string) => CODEC[c] ?? (c.startsWith('pcm_') ? 'PCM' : c.toUpperCase())
const join = (...x: (string | number | false | undefined)[]) => x.filter(Boolean).join(', ')
const channels = (c: string) => (c === 'mono' ? t('모노') : c === 'stereo' ? t('스테레오') : c.replace(/\(.*\)/, ''))
const rate = (k: number) => (k >= 1000 ? `${(k / 1000).toFixed(1)} Mb/s` : k ? `${k} kb/s` : '')

function mediaFacts(m: MediaInfo): [string, string][] {
  const { video: v, audio: a, tags: g } = m
  return ([
    [t('제목'), g.title], [t('가수'), g.artist], [t('앨범'), g.album], [t('앨범 가수'), g.album_artist !== g.artist && g.album_artist], [t('발매'), g.date], [t('장르'), g.genre], [t('트랙'), g.track],
    [t('길이'), m.duration > 0 && clock(m.duration)],
    [t('해상도'), v && v.width > 0 && `${v.width}×${v.height}`],
    [t('영상'), v && join(codec(v.codec), v.profile, v.bits > 8 && `${v.bits}-bit`, v.hdr, v.fps > 0 && `${v.fps} fps`)],
    [t('소리'), a && `${join(codec(a.codec), channels(a.channels), a.rate > 0 && `${a.rate / 1000} kHz`, rate(a.bitrate))}${a.count > 1 ? t(' 외 {0}개', a.count - 1) : ''}`],
    [t('비트레이트'), rate(m.bitrate)],
  ] as [string, string | false | undefined][]).filter((x): x is [string, string] => !!x[1])
}

/** 다시 고른 파일은 NAS에 또 묻지 않는다 */
const cache = new Map<string, unknown>()
function useLoad<T>(key: string | false, load: () => Promise<T>): { value?: T; error?: string } {
  const [got, setGot] = useState<{ value?: T; error?: string }>(() => (key && cache.has(key) ? { value: cache.get(key) as T } : {}))
  useEffect(() => {
    if (!key || cache.has(key)) return
    let on = true
    load().then((value) => {
      cache.set(key, value)
      if (cache.size > 200) cache.delete(cache.keys().next().value!)
      if (on) setGot({ value })
    }, (e: Error) => on && setGot({ error: e.message }))
    return () => void (on = false)
  }, [key])
  return got
}

/** 정보 창: 고른 파일의 미리보기와 자세한 정보 */
export function FileInfo({ conn, item, path, relative }: { conn: string; item: FileItem; path: string; relative: boolean }) {
  const k = openKind(item.name)
  const local = conn === LOCAL
  const url = fileUrl(conn, item.path, item.mtime)
  // 화살표로 빠르게 지나가는 파일까지 NAS에서 읽지 않는다
  const [stay, setStay] = useState(false)
  useEffect(() => {
    const x = setTimeout(() => setStay(true), 250)
    return () => clearTimeout(x)
  }, [])
  const av = k === 'video' || k === 'audio'
  const media = useLoad(stay && av && item.size > 0 && `m${url}`, () => window.nas.mediaInfo(conn, item.path))
  const doc = useLoad(stay && k === 'app' && `d${url}`, () => window.nas.docPreview(conn, item.path, item.size))
  const text = useLoad(stay && k === 'text' && item.size > 0 && `t${url}`, () => firstText(url, item.size))

  const info = media.value
  const pictures: (string | false | undefined)[] = !stay || !item.size ? []
    : k === 'image' ? (/\.svg$/i.test(item.name) ? [url] : [`${url}&${local ? 'still=0' : 'thumb=1'}`, !needsPreview(item.name) && item.size <= 25 << 20 && url, !local && `${url}&still=0`])
    : k === 'video' ? [!local && `${url}&thumb=1`, !!info && `${url}&still=${Math.min(10, info.duration * 0.1).toFixed(1)}`]
    : k === 'audio' ? [!!info?.cover && `${url}&still=0`]
    : [doc.value?.image]
  const note = doc.value?.note ?? doc.error ?? text.error ?? (item.size === 0 ? t('빈 파일입니다') : stay && ((av && !media.error && info === undefined) || (k === 'app' && !doc.value) || (k === 'text' && text.value === undefined)) ? t('불러오는 중입니다') : info === null || media.error ? t('파일의 정보를 읽지 못했습니다') : '')
  return (
    <>
      {k === 'pdf' && stay && item.size > 0 && item.size <= 50 << 20 ? <iframe className="page" tabIndex={-1} src={`${url}#toolbar=0&navpanes=0&view=FitH`} title={t('{0} 미리보기', item.name)} /> : <Thumb list={pictures.filter((x) => !!x) as string[]} item={item} />}
      <h2>{item.name}</h2>
      <dl>
        <dt>{t('종류')}</dt><dd>{kind(item)}</dd><dt>{t('크기')}</dt><dd>{size(item.size)}</dd><dt>{t('수정일')}</dt><dd>{date(item.mtime, relative)}</dd>
        {info && mediaFacts(info).map(([a, b]) => <Fact key={a} name={a}>{b}</Fact>)}
        <dt>{t('위치')}</dt><dd>{path || parentOf(item.path)}</dd>
      </dl>
      {note && <p className="sub" role="status">{note}</p>}
      <Doc {...(doc.value ?? (text.value ? { text: text.value } : {}))} />
    </>
  )
}
const Fact = ({ name, children }: { name: string; children: ReactNode }) => <><dt>{name}</dt><dd>{children}</dd></>

/** 되는 것이 나올 때까지 차례로 시도하고, 그동안은 종류 그림을 보여 준다 */
function Thumb({ list, item }: { list: string[]; item: FileItem }) {
  const [bad, setBad] = useState<string[]>([])
  const [shown, setShown] = useState('')
  const src = list.find((x) => !bad.includes(x))
  return (
    <div className="thumb">
      {shown !== src && <FileIcon name={item.name} isDir={false} size={84} />}
      {src && <img key={src} src={src} alt={t('{0} 미리보기', item.name)} hidden={shown !== src} onLoad={() => setShown(src)} onError={() => setBad((b) => [...b, src])} />}
    </div>
  )
}

function Doc({ text, rows }: DocPreview) {
  if (rows?.length) return <div className="sheet" tabIndex={0}><table><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></div>
  return text ? <pre className="excerpt" tabIndex={0}>{text}</pre> : null
}

const PART = 16 * 1024
async function firstText(url: string, total: number): Promise<string> {
  const r = await fetch(url, { headers: { Range: `bytes=0-${Math.min(total, PART) - 1}` } })
  if (!r.ok) throw new Error(await r.text())
  const parts: Uint8Array[] = []
  let n = 0
  const reader = r.body!.getReader()
  while (n < PART) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
    n += value.length
  }
  void reader.cancel()
  return decodeText(new Uint8Array(await new Blob(parts as BlobPart[]).arrayBuffer()).subarray(0, PART), total > PART).slice(0, 4000)
}
