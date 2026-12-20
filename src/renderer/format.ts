import type { FileItem } from '../shared/api.ts'
import { t } from '../shared/i18n.ts'

export function size(n: number): string {
  if (n < 1024) return `${n} B`
  const units = ['KB', 'MB', 'GB', 'TB', 'PB']
  let i = -1
  do n /= 1024; while (++i < units.length - 1 && n >= 1023.95)
  return `${n >= 100 ? Math.round(n) : Math.round(n * 10) / 10} ${units[i]}`
}
const D = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short' })
export function date(ms: number, relative = false, now = Date.now()): string {
  if (!ms) return ''
  const full = D.format(ms)
  if (!relative) return full
  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  const [day, time] = full.split(' ')
  return day === D.format(now).split(' ')[0] ? t('오늘 {0}', time) : day === D.format(yesterday).split(' ')[0] ? t('어제 {0}', time) : full
}
export const isHidden = (name: string): boolean => /^(\..*|@eaDir|#snapshot|desktop\.ini|thumbs\.db|\$.*|system volume information|(page|hiber|swap)file\.sys|dumpstack\.log.*|ntuser\..*)$/i.test(name)
export function shownName(i: FileItem, showExt: boolean): string {
  return showExt || i.isDir ? i.name : i.name.replace(/(?<=[^.])\.[^. ]{1,10}$/, '')
}

const KINDS: [RegExp, string][] = [
  [/^(jpe?g|png|gif|webp|heic|bmp|tiff?|svg)$/, '이미지'], [/^(mp4|mkv|mov|avi|wmv|webm|ts)$/, '동영상'], [/^(mp3|flac|wav|m4a|ogg|aac)$/, '음악'],
  [/^(xlsx?|csv)$/, 'Excel 문서'], [/^docx?$/, 'Word 문서'], [/^pptx?$/, 'PowerPoint 문서'], [/^hwpx?$/, '한글 문서'], [/^(zip|7z|rar|tar|gz)$/, '압축 파일'], [/^txt$/, '텍스트'],
]
export function kind(i: FileItem): string {
  if (i.isDir) return t('폴더')
  const dot = i.name.lastIndexOf('.')
  const ext = dot > 0 ? i.name.slice(dot + 1).toLowerCase() : ''
  return t(KINDS.find(([r]) => r.test(ext))?.[1] ?? '') || (ext ? t('{0} 파일', ext.toUpperCase()) : t('파일'))
}

export type SortKey = 'name' | 'mtime' | 'kind' | 'size'
const C = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' })
export function sorted(items: FileItem[], key: SortKey, desc: boolean, foldersFirst = true): FileItem[] {
  const by = (a: FileItem, b: FileItem) =>
    (key === 'mtime' ? a.mtime - b.mtime : key === 'size' ? a.size - b.size : key === 'kind' ? C.compare(kind(a), kind(b)) : 0) || C.compare(a.name, b.name)
  return [...items].sort((a, b) => (foldersFirst ? Number(b.isDir) - Number(a.isDir) : 0) || (desc ? -by(a, b) : by(a, b)))
}
export const parentOf = (path: string): string => path.slice(0, path.lastIndexOf('/')) || '/'
export const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1)
