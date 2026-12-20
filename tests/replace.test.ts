import assert from 'node:assert/strict'
import { mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { replace } from '../src/nas/replace.ts'

test('다른 곳에서 잠깐 열어 둔 파일도 새것으로 바꾼다', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'nas-replace-'))
  const [from, to] = [join(dir, '새것'), join(dir, '원래')]
  await writeFile(from, '새 내용')
  await writeFile(to, '원래 내용')
  const held = await open(to, 'r')
  setTimeout(() => void held.close(), 300)
  await replace(from, to)
  assert.equal(await readFile(to, 'utf8'), '새 내용')
  await assert.rejects(replace(from, to), { code: 'ENOENT' })
  await rm(dir, { recursive: true, force: true })
})
