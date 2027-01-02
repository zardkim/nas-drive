// 색인에서 이름으로 찾는다. 앱에서는 작업 스레드에서 돌아, 찾는 동안에도 메인 프로세스가 멈추지 않는다
import { DatabaseSync } from 'node:sqlite'
import { isMainThread, parentPort } from 'node:worker_threads'

export const LIMIT = 500
export type Row = { path: string; name: string; isDir: boolean; size: number; mtime: number }
export type Ask = { id: number; file: string; words: string[]; hidden: boolean } | { id: number; close: string }
export type Answer = { id: number; rows?: Row[]; error?: string; errcode?: number }

/** 세 글자 이상은 글자 색인(trigram)으로 바로 찾는다. 짧은 말만 있으면 이름을 하나씩 본다 */
export function findIn(db: DatabaseSync, words: string[], hidden: boolean): Row[] {
  // LIKE의 %와 _는 글자 그대로 찾을 수 없으니 그 앞뒤로 나눠 색인에 쓴다. 정확히 맞는지는 instr로 다시 본다
  const fast = [...new Set(words.flatMap((w) => w.split(/[%_\\]+/)).filter((w) => [...w].length >= 3))]
  const where = [...fast.map(() => 'n.key LIKE ?'), ...words.map(() => 'instr(i.key,?)>0'), ...(hidden ? [] : ["substr(i.name,1,1)<>'.'"])].join(' AND ')
  const from = fast.length ? 'names n JOIN items i ON i.id=n.rowid' : 'items i'
  const rows = db.prepare(`SELECT i.path,i.name,i.isdir,i.size,i.mtime FROM ${from} WHERE ${where} LIMIT ${LIMIT * 4}`).all(...fast.map((w) => `%${w}%`), ...words)
  return rows.map((r) => ({ path: String(r.path), name: String(r.name), isDir: !!r.isdir, size: Number(r.size), mtime: Number(r.mtime) }))
}

if (!isMainThread && parentPort) {
  const port = parentPort
  const open = new Map<string, DatabaseSync>()
  port.on('message', (m: Ask) => {
    if ('close' in m) {
      open.get(m.close)?.close()
      open.delete(m.close)
      return port.postMessage({ id: m.id } satisfies Answer)
    }
    try {
      let db = open.get(m.file)
      if (!db) open.set(m.file, (db = new DatabaseSync(m.file, { readOnly: true })))
      port.postMessage({ id: m.id, rows: findIn(db, m.words, m.hidden) } satisfies Answer)
    } catch (e) {
      port.postMessage({ id: m.id, error: (e as Error).message, errcode: (e as { errcode?: number }).errcode } satisfies Answer)
    }
  })
}
