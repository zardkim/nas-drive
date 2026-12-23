import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pack, read, type Portable } from '../src/main/portable.ts'
import { date, isHidden, shownName, sorted } from '../src/renderer/format.ts'
import type { FileItem } from '../src/shared/api.ts'

const FP = Array(32).fill('AB').join(':')
const list: Portable[] = [
  { name: '집', protocol: 'https', host: 'fd00::1', port: 5001, account: 'me', save: true, useOtp: true, remember: true, color: 3, fingerprint: FP, password: '비밀 번호+1' },
  { name: '별장', protocol: 'http', host: '10.0.0.2', port: 5000, account: 'you', save: false, useOtp: false, remember: false },
]

test('암호 없이 내보내면 비밀번호와 승인한 인증서가 없다', async () => {
  const t = await pack(list)
  assert.ok(!t.includes('비밀') && !t.includes('AB:AB'))
  const f = read(t)
  assert.equal(f.locked, false)
  const { password: _p, fingerprint: _f, ...home } = list[0]!
  assert.deepEqual(await f.open(), [home, list[1]])
  // 손으로 넣은 비밀번호와 지문도 받지 않는다
  const forged = JSON.parse(t) as { connections: object[] }
  Object.assign(forged.connections[0]!, { password: 'x', fingerprint: FP })
  assert.deepEqual((await read(JSON.stringify(forged)).open())[0], home)
})

test('암호로 잠근 파일은 맞는 암호로만 열리고, 내용이 드러나지 않는다', async () => {
  const t = await pack(list, '파일 암호 1')
  assert.ok(!t.includes('fd00') && !t.includes('비밀'))
  const f = read(t)
  assert.ok(f.locked)
  await assert.rejects(f.open('다른 암호'), /암호가 맞지 않/)
  assert.deepEqual(await f.open('파일 암호 1'.normalize('NFD')), list)
  const broken = JSON.parse(t) as { locked: { data: string } }
  broken.locked.data = `AAAA${broken.locked.data.slice(4)}`
  await assert.rejects(read(JSON.stringify(broken)).open('파일 암호 1'), /손상/)
})

test('클라우드는 서비스와 앱 ID를 옮기고, 로그인 정보는 잠근 파일에만 넣는다', async () => {
  const cloud: Portable = { name: '내 Box', cloud: 'box', clientId: 'app-id', host: '', port: 0, account: 'me@example.com', save: true, remember: false, color: 2, refresh: 'refresh-token', clientSecret: 'client-secret' }
  const plain = await pack([cloud])
  assert.ok(!plain.includes('refresh-token') && !plain.includes('client-secret'))
  const { refresh: _r, clientSecret: _s, ...bare } = cloud
  assert.deepEqual(await read(plain).open(), [bare])
  assert.deepEqual(await read(await pack([cloud], '12345678')).open('12345678'), [cloud])
  for (const c of [{ cloud: 'icloud', clientId: 'x' }, { cloud: 'box' }]) {
    await assert.rejects(read(JSON.stringify({ app: 'nas-drive', format: 1, connections: [c] })).open())
  }
})

test('다른 파일이나 이상한 값은 받지 않는다', async () => {
  for (const t of ['', '[]', 'null', '{"app":"x"}', '{"app":"nas-drive","format":2}']) assert.throws(() => read(t), t)
  for (const c of [{}, { host: 'a/b', account: 'x', port: 1 }, { host: 'a', account: 'x', port: 99999 }, { host: 'a', port: 1 }, null]) {
    await assert.rejects(read(JSON.stringify({ app: 'nas-drive', format: 1, connections: [c] })).open())
  }
})

test('보기 옵션: 확장명, 숨김, 최근 날짜, 폴더 먼저', () => {
  const f = (name: string, isDir = false, mtime = 0): FileItem => ({ path: `/${name}`, name, isDir, size: 0, mtime })
  assert.deepEqual(['a.tar.gz', '.env', 'v1.2 계획서', '폴더.x'].map((n) => shownName(f(n, n === '폴더.x'), false)), ['a.tar', '.env', 'v1.2 계획서', '폴더.x'])
  assert.ok(isHidden('.git') && isHidden('@eaDir') && !isHidden('#recycle') && !isHidden('a.txt'))
  const now = new Date(2026, 2, 1, 9).getTime()
  assert.equal(date(new Date(2026, 2, 1, 8, 5).getTime(), true, now), '오늘 08:05')
  assert.equal(date(new Date(2026, 1, 28, 23, 0).getTime(), true, now), '어제 23:00')
  assert.equal(date(new Date(2026, 1, 27, 23, 0).getTime(), true, now), '2026-02-27 23:00')
  const l = [f('b'), f('c', true), f('a')]
  assert.deepEqual(sorted(l, 'name', false, true).map((i) => i.name), ['c', 'a', 'b'])
  assert.deepEqual(sorted(l, 'name', false, false).map((i) => i.name), ['a', 'b', 'c'])
})
