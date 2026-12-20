import type { FileItem } from '../shared/api.ts'

export function size(n: number): string {
  if (n < 1024) return `${n} B`
  const units = ['KB', 'MB', 'GB', 'TB', 'PB']
  let i = -1
  do n /= 1024; while (++i < units.length - 1 && n >= 1023.95)
  return `${n >= 100 ? Math.round(n) : Math.round(n * 10) / 10} ${units[i]}`
}
const D = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short' })
export const date = (ms: number): string => (ms ? D.format(ms) : '')

const KINDS: [RegExp, string][] = [
  [/^(jpe?g|png|gif|webp|heic|bmp|tiff?|svg)$/, '이미지'], [/^(mp4|mkv|mov|avi|wmv|webm|ts)$/, '동영상'], [/^(mp3|flac|wav|m4a|ogg|aac)$/, '음악'],
  [/^(xlsx?|csv)$/, 'Excel 문서'], [/^docx?$/, 'Word 문서'], [/^pptx?$/, 'PowerPoint 문서'], [/^hwpx?$/, '한글 문서'], [/^(zip|7z|rar|tar|gz)$/, '압축 파일'], [/^txt$/, '텍스트'],
]
export function kind(i: FileItem): string {
  if (i.isDir) return '폴더'
  const dot = i.name.lastIndexOf('.')
  const ext = dot > 0 ? i.name.slice(dot + 1).toLowerCase() : ''
  return KINDS.find(([r]) => r.test(ext))?.[1] ?? (ext ? `${ext.toUpperCase()} 파일` : '파일')
}

export type SortKey = 'name' | 'mtime' | 'kind' | 'size'
const C = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' })
export function sorted(items: FileItem[], key: SortKey, desc: boolean): FileItem[] {
  const by = (a: FileItem, b: FileItem) =>
    (key === 'mtime' ? a.mtime - b.mtime : key === 'size' ? a.size - b.size : key === 'kind' ? C.compare(kind(a), kind(b)) : 0) || C.compare(a.name, b.name)
  return [...items].sort((a, b) => Number(b.isDir) - Number(a.isDir) || (desc ? -by(a, b) : by(a, b)))
}
export const parentOf = (path: string): string => path.slice(0, path.lastIndexOf('/')) || '/'
export const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1)
