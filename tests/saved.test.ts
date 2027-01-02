import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { KEEP, SavedResults } from '../src/main/saved.ts'
import { Store } from '../src/main/store.ts'
import type { Duplicates, Found } from '../src/shared/api.ts'

async function dir(t: TestContext) {
  const d = await mkdtemp(join(tmpdir(), 'nas-drive-saved-'))
  t.after(() => rm(d, { recursive: true, force: true }))
  return d
}
const f = (conn: string, path: string, size: number): Found => ({ conn, path, name: path.split('/').pop()!, size, mtime: 0, isDir: false })
const found = (): Duplicates => ({
  groups: [{ size: 10, items: [f('a', '/x/1.jpg', 10), f('b', '/y/1.jpg', 10), f('b', '/z/1.jpg', 10)] }, { size: 5, items: [f('a', '/2.txt', 5), f('b', '/2.txt', 5)] }],
  more: false, files: 5, wasted: 25,
})
const q = { by: 'name' as const, min: 1, ids: ['a', 'b'] }

test('중복 찾기 결과를 남기고, 지운 파일을 빼서 나중에 남은 것만 불러온다', async (t) => {
  const s = new SavedResults(await dir(t))
  assert.deepEqual(await s.list(), [])
  const id = await s.save(q, found(), 1000)
  assert.deepEqual(await s.list(), [{ id, at: 1000, query: q, groups: 2, files: 5, wasted: 25 }])
  await s.prune(id, [{ conn: 'b', path: '/y/1.jpg' }, { conn: 'b', path: '/2.txt' }])
  const back = await s.open(id)
  assert.equal(back.saved, id)
  assert.deepEqual(back.groups.map((g) => g.items.map((i) => `${i.conn}:${i.path}`)), [['a:/x/1.jpg', 'b:/z/1.jpg']])
  assert.deepEqual([back.files, back.wasted], [2, 10])
  await s.remove(id)
  assert.deepEqual(await s.list(), [])
  await assert.rejects(s.open(id), /찾을 수 없습니다/)
  await assert.rejects(s.open('../config'), /잘못된 요청/)
})

test('중복 찾기 결과는 최근 것만 남긴다', async (t) => {
  const d = await dir(t)
  const s = new SavedResults(d)
  for (let i = 0; i < KEEP + 3; i++) await s.save(q, found(), 5000)
  const l = await s.list()
  assert.equal(l.length, KEEP)
  assert.equal(new Set(l.map((x) => x.id)).size, KEEP)
  assert.equal(l[0]!.at, 5000 + KEEP + 2)
  assert.equal((await readdir(d)).length, KEEP)
})

test('예전 기본값(첫 번째 NAS)은 내 컴퓨터로 바뀌고, 고른 값은 그대로다', async (t) => {
  const d = await dir(t)
  const file = join(d, 'config.json')
  await writeFile(file, JSON.stringify({ settings: { startTabs: 'first' } }))
  const a = new Store(file)
  await a.load()
  assert.equal(a.data.settings.startTabs, 'local')
  await writeFile(file, JSON.stringify({ settings: { startTabs: 'last' } }))
  const b = new Store(file)
  await b.load()
  assert.equal(b.data.settings.startTabs, 'last')
})
