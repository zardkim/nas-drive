// 파일을 어떻게 여는지. 여기 없는 확장자(실행 파일 등)는 열지 않고 내려받는다.
export type ViewKind = 'image' | 'video' | 'audio' | 'text' | 'pdf'
/** app: 앱 안에서는 못 보여 줘서 컴퓨터의 기본 앱으로 연다 */
export type OpenKind = ViewKind | 'app'

const MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon', svg: 'image/svg+xml',
  heic: 'image/heic', heif: 'image/heif', tif: 'image/tiff', tiff: 'image/tiff',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', ogv: 'video/ogg',
  avi: 'video/x-msvideo', wmv: 'video/x-ms-wmv', asf: 'video/x-ms-asf', flv: 'video/x-flv', mpg: 'video/mpeg', mpeg: 'video/mpeg', vob: 'video/mpeg', ts: 'video/mp2t', m2ts: 'video/mp2t', mts: 'video/mp2t', '3gp': 'video/3gpp',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wma: 'audio/x-ms-wma', aiff: 'audio/aiff', aif: 'audio/aiff',
  pdf: 'application/pdf',
}
const TEXT = new Set('txt md log csv tsv json xml yml yaml ini conf cfg toml env srt smi vtt sub lrc html htm css js mjs jsx tsx py java c h cpp cs go rs rb php sh bat cmd ps1 sql nfo'.split(' '))
const APP = new Set('doc docx xls xlsx ppt pptx hwp hwpx odt ods odp rtf epub'.split(' '))

const ext = (name: string) => /[^/]\.([^./]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''
export function openKind(name: string): OpenKind | undefined {
  const e = ext(name)
  const m = Object.hasOwn(MIME, e) ? MIME[e]! : ''
  return m === 'application/pdf' ? 'pdf' : m ? (m.split('/')[0] as ViewKind) : TEXT.has(e) ? 'text' : APP.has(e) ? 'app' : undefined
}
/** 기본 앱으로 열어도 되는지. 스크립트는 열면 실행될 수 있어 막는다 */
export const canOpenOutside = (name: string): boolean => !['text', undefined].includes(openKind(name)) && ext(name) !== 'svg'
/** HTML과 스크립트도 글자로만 보낸다 */
export function mimeOf(name: string): string | undefined {
  const k = openKind(name)
  return k === 'text' ? 'text/plain; charset=utf-8' : k && k !== 'app' ? MIME[ext(name)] : undefined
}

/** 화면이 직접 그리지 못해 NAS의 미리보기로 보는 이미지 */
export const needsPreview = (name: string): boolean => /\.(heic|heif|tiff?)$/i.test(name)

export const SCHEME = 'nasfile'
export const fileUrl = (conn: string, path: string, mtime: number): string => `${SCHEME}://${conn}${path.split('/').map(encodeURIComponent).join('/')}?v=${mtime}`

export type ArchiveKind = 'zip' | 'tar' | 'tgz' | 'gz' | 'other'
/** 이름만 보고 압축 파일인지. other는 목록을 볼 수 없는 형식이다 */
export function archiveKind(name: string): ArchiveKind | undefined {
  const n = name.toLowerCase()
  if (/\.(zip|jar|apk|cbz)$/.test(n)) return 'zip'
  if (/\.tar$/.test(n)) return 'tar'
  if (/\.(tar\.gz|tgz)$/.test(n)) return 'tgz'
  if (/\.gz$/.test(n)) return 'gz'
  if (/\.(7z|rar|egg|alz|bz2|xz|zst|cab|iso|tar\.bz2|tar\.xz|tbz2?|txz)$/.test(n)) return 'other'
  return undefined
}

