import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, readlink, rename, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import type { JobContext } from '../src/main/jobs.ts'
import { downloadJob, uploadJob } from '../src/main/transfer.ts'
import { LocalProvider, systemRoots } from '../src/nas/local.ts'
import { SynologyProvider } from '../src/nas/synology.ts'
import { startMock } from './mock-dsm.ts'

const ctx: JobContext = { signal: new AbortController().signal, progress: () => {} }
async function setup(t: TestContext) {
  const d = await mkdtemp(join(tmpdir(), 'nas-local-'))
  t.after(() => rm(d, { recursive: true, force: true }))
  await mkdir(join(d, 'a', '안쪽'), { recursive: true })
  await mkdir(join(d, 'b'))
  await mkdir(join(d, 'bin'))
  await writeFile(join(d, 'a', '1.txt'), '하나')
  await writeFile(join(d, 'a', '안쪽', '2.txt'), '둘')
  const nas = new LocalProvider(async () => [{ name: 'D:', path: d }, { name: 'a', path: join(d, 'a') }], async (p) => { await rename(p, join(d, 'bin', basename(p))) })
  return { d, nas }
}

test('내 컴퓨터: 목록, 만들기, 이름 변경, 휴지통', async (t) => {
  const { d, nas } = await setup(t)
  await symlink('없는 곳', join(d, 'a', '끊어짐'))
  assert.deepEqual((await nas.list('/')).items.map((i) => i.path), ['/D:', '/a'])
  const l = (await nas.list('/D:/a')).items
  assert.deepEqual(l.map((i) => [i.path, i.isDir, i.size]).sort(), [['/D:/a/1.txt', false, 6], ['/D:/a/끊어짐', false, l.find((i) => i.name === '끊어짐')!.size], ['/D:/a/안쪽', true, 0]])
  await nas.mkdir('/D:', '새것')
  await assert.rejects(nas.mkdir('/D:', '새것'), { code: 'EEXIST' })
  await nas.rename('/D:/새것', '바뀜')
  await assert.rejects(nas.rename('/D:/바뀜', 'b'), { code: 'EEXIST' })
  for (const n of ['', '..', 'x/y']) await assert.rejects(nas.mkdir('/D:', n), /쓸 수 없는 이름/)
  for (const p of ['/D:/../x', '/없음/a', '/D:/./a', '/D://a', '/']) await assert.rejects(nas.real(p), /찾을 수 없습니다/, p)
  await nas.remove(['/D:/바뀜'])
  assert.ok(existsSync(join(d, 'bin', '바뀜')))
  const r = await nas.download('/D:/a/1.txt', {}, { start: 3 })
  assert.deepEqual([r.partial, r.size, r.range], [true, 3, 'bytes 3-5/6'])
  r.body.destroy()
})

test('내 컴퓨터 안에서 복사와 이동', async (t) => {
  const { d, nas } = await setup(t)
  await symlink('1.txt', join(d, 'a', '바로가기'))
  await utimes(join(d, 'a', '1.txt'), 1e9, 1e9)
  await nas.copyMove(['/D:/a'], '/D:/b', false, 'error')
  assert.equal(await readFile(join(d, 'b', 'a', '안쪽', '2.txt'), 'utf8'), '둘')
  assert.equal(await readlink(join(d, 'b', 'a', '바로가기')), '1.txt')
  assert.equal((await stat(join(d, 'b', 'a', '1.txt'))).mtimeMs, 1e12)
  await assert.rejects(nas.copyMove(['/D:/a'], '/D:/b', false, 'error'), { code: 'EEXIST' })
  await writeFile(join(d, 'a', '1.txt'), '새것')
  // 건너뛰면 원본이 남고, 나머지는 옮겨진다
  await writeFile(join(d, 'a', '3.txt'), '셋')
  await nas.copyMove(['/D:/a'], '/D:/b', true, 'skip')
  assert.equal(await readFile(join(d, 'b', 'a', '1.txt'), 'utf8'), '하나')
  assert.equal(await readFile(join(d, 'a', '1.txt'), 'utf8'), '새것')
  assert.ok(existsSync(join(d, 'b', 'a', '3.txt')) && !existsSync(join(d, 'a', '3.txt')))
  await nas.copyMove(['/D:/a/1.txt'], '/D:/b/a', true, 'overwrite')
  assert.equal(await readFile(join(d, 'b', 'a', '1.txt'), 'utf8'), '새것')
})

test('같은 파일 위에 덮어써서 잃지 않는다', async (t) => {
  const { d, nas } = await setup(t)
  for (const [from, to] of [['/D:/a/1.txt', '/D:/a'], ['/a/1.txt', '/D:/a'], ['/D:/a', '/D:/a/안쪽'], ['/D:/a', '/a/안쪽'], ['/D:/a', '/a']] as const) await assert.rejects(nas.copyMove([from], to, true, 'overwrite'), /같은 폴더|자기 안으로/, `${from} → ${to}`)
  await mkdir(join(d, 'b', 'x'))
  await symlink(join(d, 'a'), join(d, 'b', 'x', 'a')) // 링크를 거쳐 원본으로 돌아온다
  await assert.rejects(nas.copyMove(['/D:/a'], '/D:/b/x', true, 'overwrite'), /같은 폴더/)
  assert.deepEqual([await readFile(join(d, 'a', '1.txt'), 'utf8'), await readFile(join(d, 'a', '안쪽', '2.txt'), 'utf8')], ['하나', '둘'])
})

test('드라이브와 자주 쓰는 폴더', async (t) => {
  const { d } = await setup(t)
  const r = await systemRoots([join(d, 'a'), join(d, 'a'), join(d, '없음')], 'linux', 'nobody')
  assert.deepEqual(r.map((x) => x.name), ['a', 'a (2)', 'File System'])
})

async function pair(t: TestContext) {
  const { d } = await setup(t)
  const m = await startMock({ plain: true })
  t.after(() => m.stop())
  const nas = new SynologyProvider({ protocol: 'http', host: m.host, port: m.port }, { account: m.account, password: m.password })
  await nas.connect()
  t.after(() => nas.close())
  return { d, m, nas }
}
const tree = async (p: string) => (await readdir(p, { recursive: true })).map((n) => n.replaceAll('\\', '/')).sort()

test('내 컴퓨터에서 NAS로 이동: 올린 것만 지운다', async (t) => {
  const { d, m, nas } = await pair(t)
  await uploadJob(() => nas, '/photo', [join(d, 'a')], 'error', true)(ctx)
  assert.deepEqual(await tree(join(m.root, 'photo', 'a')), ['1.txt', '안쪽', '안쪽/2.txt'])
  assert.ok(!existsSync(join(d, 'a')))
  await mkdir(join(d, 'a'))
  await writeFile(join(d, 'a', '1.txt'), '다른 내용')
  await writeFile(join(d, 'a', '9.txt'), '아홉')
  await uploadJob(() => nas, '/photo', [join(d, 'a')], 'skip', true)(ctx)
  assert.deepEqual(await tree(join(d, 'a')), ['1.txt']) // 건너뛴 파일은 남는다
  assert.equal(await readFile(join(m.root, 'photo', 'a', '1.txt'), 'utf8'), '하나')
  assert.ok(existsSync(join(m.root, 'photo', 'a', '9.txt')))
  // 중간에 실패하면 아무것도 지우지 않는다
  await writeFile(join(d, 'a', '0.txt'), '영')
  await assert.rejects(uploadJob(() => nas, '/photo', [join(d, 'a')], 'error', true)(ctx))
  assert.deepEqual(await tree(join(d, 'a')), ['0.txt', '1.txt'])
})

test('NAS에서 내 컴퓨터로 이동: 받은 것만 지운다', async (t) => {
  const { d, m, nas } = await pair(t)
  const at = join(m.root, 'photo', 'c')
  await mkdir(join(at, '안'), { recursive: true })
  await writeFile(join(at, '1.txt'), '하나')
  await writeFile(join(at, '안', '2.txt'), '둘')
  const item = await nas.stat('/photo/c')
  // 받는 동안 새로 생긴 파일은 남는다
  let added = false
  await downloadJob(() => nas, [item], join(d, 'b'), 'error', undefined, true)({ ...ctx, progress: () => { if (!added) { added = true; void writeFile(join(at, '나중.txt'), '새 파일') } } })
  assert.deepEqual(await tree(join(d, 'b')), ['c', 'c/1.txt', 'c/안', 'c/안/2.txt'])
  assert.deepEqual(await tree(at), ['나중.txt', '안'])
  await writeFile(join(at, '1.txt'), '다름')
  await downloadJob(() => nas, [await nas.stat('/photo/c')], join(d, 'b'), 'skip', undefined, true)(ctx)
  assert.deepEqual(await tree(at), ['1.txt', '안'])
  assert.equal(await readFile(join(d, 'b', 'c', '1.txt'), 'utf8'), '하나')
  await downloadJob(() => nas, [await nas.stat('/photo/c')], join(d, 'b'), 'overwrite', undefined, true)(ctx)
  assert.ok(!existsSync(at))
})

test('내 컴퓨터: 폴더가 있는 디스크의 남은 공간', async (t) => {
  const { nas } = await setup(t)
  const s = await nas.space('/D:/a')
  assert.ok(s && s.total > 0 && s.free >= 0 && s.free <= s.total)
  assert.equal(await nas.space('/'), undefined)
})
