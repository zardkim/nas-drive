import type { Readable } from 'node:stream'

export type FileItem = {
  path: string
  name: string
  isDir: boolean
  /** 바이트. 폴더는 0 */
  size: number
  /** 수정 시각 (ms) */
  mtime: number
}
export type FileList = { total: number; items: FileItem[] }
export type ListOptions = { offset?: number; limit?: number; sortBy?: 'name' | 'size' | 'mtime' | 'type'; desc?: boolean }

/** 같은 이름이 있을 때. error면 NAS가 오류로 답한다 */
export type Conflict = 'error' | 'overwrite' | 'skip'
export type Job = { signal?: AbortSignal; /** 받는 쪽이 오래 쉬어도 끊지 않는다 */ patient?: boolean; onProgress?: (done: number, total: number) => void }
/** 세션이 끝나 다시 보내야 할 수 있어 스트림이 아니라 여는 함수를 받는다 */
export type UploadSource = { size: number; mtime?: number; open: () => Readable }
export type Download = { body: Readable; size: number | undefined; partial: boolean; /** Content-Range 그대로 */ range?: string }

/** 바이트. 남은 공간을 모르면 묻지 않는다 */
export type Space = { total: number; free: number }
/** 숫자로 바꿀 수 있고 말이 되는 값만 받는다 */
export const space = (total: unknown, free: unknown): Space | undefined => {
  const [t, f] = [Number(total), Number(free)]
  return Number.isFinite(t) && Number.isFinite(f) && t > 0 && f >= 0 ? { total: t, free: Math.min(f, t) } : undefined
}

export interface NasProvider {
  connect(): Promise<void>
  close(): Promise<void>
  /** path가 '/'면 공유 폴더 목록 */
  list(path: string, options?: ListOptions): Promise<FileList>
  stat(path: string): Promise<FileItem>
  mkdir(parent: string, name: string): Promise<void>
  rename(path: string, name: string): Promise<void>
  remove(paths: string[], job?: Job): Promise<void>
  copyMove(paths: string[], dest: string, move: boolean, conflict: Conflict, job?: Job): Promise<void>
  upload(dest: string, name: string, source: UploadSource, conflict: Conflict, job?: Job): Promise<void>
  download(path: string, job?: Job, range?: { start: number; end?: number }): Promise<Download>
  /** NAS가 만들어 둔 큰 미리보기 (JPEG) */
  thumbnail(path: string, job?: Job): Promise<Download>
  /** 파일을 읽는 방법을 하나씩 시험한 결과. 주소, 계정, 파일 이름은 넣지 않는다 */
  diagnose(): Promise<string[]>
  /** path가 있는 저장소의 전체와 남은 공간 */
  space?(path: string): Promise<Space | undefined>
}
