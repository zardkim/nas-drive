import { rename } from 'node:fs/promises'

/** 파일을 새것으로 바꾼다. Windows는 백신 등이 잠깐 열어 둔 파일을 바꾸지 못하므로 2초쯤 다시 시도한다 */
export async function replace(from: string, to: string): Promise<void> {
  for (let wait = 20; ; wait *= 2) {
    try {
      return await rename(from, to)
    } catch (e) {
      if (process.platform !== 'win32' || wait > 1000 || !['EPERM', 'EACCES', 'EBUSY'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e
      await new Promise((ok) => setTimeout(ok, wait))
    }
  }
}
