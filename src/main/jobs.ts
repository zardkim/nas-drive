import type { JobKind, JobStatus, JobView } from '../shared/api.ts'
import { message } from './errors.ts'

export type JobContext = { signal: AbortSignal; progress: (done: number, total: number) => void }
type Run = (c: JobContext) => Promise<void>
/** again: 끝난 작업을 처음부터 다시 할 때 쓸 새 작업. saved: 저장한 파일의 위치 */
export type Extra = { again?: () => Run; saved?: () => string | undefined }
type Entry = Omit<JobView, 'again' | 'saved'> & Extra & { run: Run; abort?: AbortController; mark?: { at: number; done: number } }

const PER_NAS = 2

/** 전송 목록. 제한은 NAS마다 따로라서 한 NAS가 막혀도 다른 NAS의 작업은 계속된다 */
export class Jobs {
  #entries: Entry[] = []
  #next = 1
  #changed: (finished?: JobView) => void
  constructor(changed: (finished?: JobView) => void) {
    this.#changed = changed
  }

  views(): JobView[] {
    return this.#entries.map(view)
  }
  get active(): number {
    return this.#entries.filter(busy).length
  }

  add(kind: JobKind, connection: string, title: string, run: Run, extra: Extra = {}): number {
    const id = this.#next++
    this.#entries.push({ id, kind, connection, title, status: 'queued', done: 0, total: 0, run, ...extra })
    this.#pump()
    return id
  }

  cancel(id: number): void {
    const e = this.#find(id)
    if (e?.status === 'queued') this.#finish(e, 'canceled')
    else if (e?.status === 'running') e.abort?.abort()
  }
  cancelAll(connection?: string): void {
    for (const e of [...this.#entries]) if (!connection || e.connection === connection) this.cancel(e.id)
  }

  /** 멈췄거나 실패한 작업은 이어서, 끝난 다운로드는 처음부터 다시 한다 */
  retry(id: number): void {
    const e = this.#find(id)
    if (!e || busy(e)) return
    if (e.status === 'done') {
      if (!e.again) return
      e.run = e.again()
    }
    Object.assign(e, { status: 'queued', error: undefined, done: 0, speed: undefined, mark: undefined })
    this.#pump()
  }

  saved(id: number): string | undefined {
    const e = this.#find(id)
    return e?.status === 'done' ? e.saved?.() : undefined
  }
  /** 목록에서만 지운다. 받은 파일은 그대로 둔다 */
  remove(id: number): void {
    this.#entries = this.#entries.filter((e) => e.id !== id || busy(e))
    this.#changed()
  }
  clear(): void {
    this.#entries = this.#entries.filter(busy)
    this.#changed()
  }

  #find(id: number): Entry | undefined {
    return this.#entries.find((x) => x.id === id)
  }
  #finish(e: Entry, status: JobStatus, error?: string): void {
    e.status = status
    e.error = error
    e.speed = undefined
    this.#changed(view(e))
  }

  #pump(): void {
    for (const e of this.#entries) {
      if (e.status !== 'queued') continue
      if (this.#entries.filter((x) => x.status === 'running' && x.connection === e.connection).length >= PER_NAS) continue
      void this.#run(e)
    }
    this.#changed()
  }

  async #run(e: Entry): Promise<void> {
    const abort = new AbortController()
    e.status = 'running'
    e.abort = abort
    e.mark = { at: Date.now(), done: 0 }
    try {
      await e.run({ signal: abort.signal, progress: (done, total) => {
        e.done = done
        e.total = total
        const now = Date.now()
        const span = now - e.mark!.at
        if (span >= 1000) {
          e.speed = Math.max(0, ((done - e.mark!.done) / span) * 1000)
          e.mark = { at: now, done }
        }
        this.#changed()
      } })
      if (e.total > 0) e.done = e.total
      this.#finish(e, 'done')
    } catch (err) {
      if (abort.signal.aborted) this.#finish(e, 'canceled')
      else this.#finish(e, 'error', message(err))
    }
    this.#pump()
  }
}

const busy = (e: Entry): boolean => e.status === 'queued' || e.status === 'running'
function view({ run: _r, abort: _a, mark: _m, again, saved, ...v }: Entry): JobView {
  return { ...v, again: v.status === 'done' && !!again, saved: v.status === 'done' && !!saved?.() }
}
