import type { JobKind, JobStatus, JobView } from '../shared/api.ts'
import { message } from './errors.ts'

export type JobContext = { signal: AbortSignal; progress: (done: number, total: number) => void }
type Entry = JobView & { run: (c: JobContext) => Promise<void>; abort?: AbortController }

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
    return this.#entries.filter((e) => e.status === 'queued' || e.status === 'running').length
  }

  add(kind: JobKind, connection: string, title: string, run: Entry['run']): number {
    const id = this.#next++
    this.#entries.push({ id, kind, connection, title, status: 'queued', done: 0, total: 0, run })
    this.#pump()
    return id
  }

  cancel(id: number): void {
    const e = this.#entries.find((x) => x.id === id)
    if (e?.status === 'queued') this.#finish(e, 'canceled')
    else if (e?.status === 'running') e.abort?.abort()
  }
  cancelAll(connection?: string): void {
    for (const e of [...this.#entries]) if (!connection || e.connection === connection) this.cancel(e.id)
  }

  retry(id: number): void {
    const e = this.#entries.find((x) => x.id === id)
    if (!e || (e.status !== 'error' && e.status !== 'canceled')) return
    Object.assign(e, { status: 'queued', error: undefined, done: 0 })
    this.#pump()
  }

  clear(): void {
    this.#entries = this.#entries.filter((e) => e.status === 'queued' || e.status === 'running')
    this.#changed()
  }

  #finish(e: Entry, status: JobStatus, error?: string): void {
    e.status = status
    e.error = error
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
    try {
      await e.run({ signal: abort.signal, progress: (done, total) => {
        e.done = done
        e.total = total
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

function view({ run: _r, abort: _a, ...v }: Entry): JobView {
  return { ...v }
}
