// 파일을 어떻게 여는지. 여기 없는 확장자(실행 파일 등)는 열지 않고 내려받는다.
export type ViewKind = 'image' | 'video' | 'audio' | 'text' | 'pdf'
/** app: 앱 안에서는 못 보여 줘서 컴퓨터의 기본 앱으로 연다 */
export type OpenKind = ViewKind | 'app'

const MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon', svg: 'image/svg+xml',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', ogv: 'video/ogg',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg',
  pdf: 'application/pdf',
}
const TEXT = new Set('txt md log csv tsv json xml yml yaml ini conf cfg toml env srt smi vtt sub lrc html htm css js mjs jsx tsx py java c h cpp cs go rs rb php sh bat cmd ps1 sql nfo'.split(' '))
const APP = new Set('doc docx xls xlsx ppt pptx hwp hwpx odt ods odp rtf epub heic heif tif tiff avi wmv flv mpg mpeg ts m2ts 3gp wma aiff aif'.split(' '))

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

export const SCHEME = 'nasfile'
export const fileUrl = (conn: string, path: string, mtime: number): string => `${SCHEME}://${conn}${path.split('/').map(encodeURIComponent).join('/')}?v=${mtime}`
