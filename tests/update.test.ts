import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'
import { GITHUB, MAC_SWAP, newer, pick, target, Updater } from '../src/main/update.ts'

const body = Buffer.from('설치 파일')
const sha = createHash('sha256').update(body).digest('hex')
const asset = (name: string, more = {}) => ({ name, size: body.length, digest: `sha256:${sha}`, browser_download_url: `${GITHUB.downloads}v0.2.0/${name}`, ...more })
const ALL = ['nas-drive-0.2.0-x64.exe', 'nas-drive-0.2.0-mac-x64.zip', 'nas-drive-0.2.0-mac-arm64.zip']

test('버전은 숫자로 비교한다', () => {
  assert.ok(newer('v0.10.0', '0.9.9') && newer('1.0.0', '0.99.99'))
  assert.ok(!newer('0.9.9', '0.10.0') && !newer('0.1.0', '0.1.0') && !newer('v2.0.0-beta', '1.0.0'))
})

test('이 컴퓨터에 맞는 파일만 고르고, 없거나 의심스러우면 업데이트하지 않는다', () => {
  const find = (p: string, a: string, assets: object[] = ALL.map((n) => asset(n)), tag = 'v0.2.0') => pick({ tag_name: tag, assets }, '0.1.0', p, a, GITHUB)?.name
  assert.equal(find('win32', 'x64'), ALL[0])
  assert.equal(find('darwin', 'x64'), ALL[1])
  assert.equal(find('darwin', 'arm64'), ALL[2])
  assert.equal(find('darwin', 'arm64', [asset(ALL[0]!)]), undefined)
  assert.equal(find('win32', 'x64', [asset(ALL[0]!, { digest: null })]), undefined)
  assert.equal(find('win32', 'x64', [asset(ALL[0]!, { browser_download_url: 'https://example.com/a.exe' })]), undefined)
  assert.equal(find('win32', 'x64', undefined, 'v0.1.0'), undefined)
})

async function updater(answer: (url: string) => Response | Promise<Response>) {
  const folder = join(await mkdtemp(join(tmpdir(), 'nas-update-')), 'update')
  return { folder, u: new Updater({ current: '0.1.0', platform: 'win32', arch: 'x64', folder, source: GITHUB, target: 'x', changed: () => {}, fetch: async (url) => answer(url) }) }
}
const release = () => Response.json({ tag_name: 'v0.2.0', assets: [asset(ALL[0]!)] })

test('릴리스가 없으면 최신, 연결이 안 되면 직접 확인했을 때만 알린다', async () => {
  const { u } = await updater(() => new Response('', { status: 404 }))
  await u.check(false)
  assert.equal(u.view.phase, 'latest')
  const { u: off } = await updater(() => Promise.reject(new Error('offline')))
  await off.check(true)
  assert.equal(off.view.error, undefined)
  await off.check(false)
  assert.match(off.view.error!, /확인하지 못했습니다/)
})

test('받은 파일의 해시가 맞을 때만 설치 명령을 준다', async () => {
  for (const [data, phase] of [[body, 'ready'], [Buffer.alloc(body.length), 'available'], [body.subarray(1), 'available'], [Buffer.concat([body, body]), 'available']] as const) {
    const { u, folder } = await updater((url) => (url === GITHUB.latest ? release() : new Response(data)))
    await u.check(true)
    await u.download()
    assert.equal(u.view.phase, phase)
    if (phase === 'ready') assert.deepEqual(await u.command(1), [join(folder, ALL[0]!), ['/S', '--updated', '--force-run']])
    else {
      assert.match(u.view.error!, /올바르지 않아/)
      assert.ok(!existsSync(join(folder, ALL[0]!)))
      await assert.rejects(u.command(1))
    }
  }
})

test('설치본이 아니면 스스로 바꾸지 않는다', async () => {
  const d = await mkdtemp(join(tmpdir(), 'nas-target-'))
  assert.equal(target('win32', join(d, 'NAS Drive.exe')), undefined)
  await writeFile(join(d, 'Uninstall NAS Drive.exe'), '')
  assert.ok(target('win32', join(d, 'NAS Drive.exe')))
  const exe = join(d, 'NAS Drive.app', 'Contents', 'MacOS', 'NAS Drive')
  await mkdir(join(exe, '..'), { recursive: true })
  assert.equal(target('darwin', exe), join(d, 'NAS Drive.app'))
  assert.equal(target('darwin', '/private/var/AppTranslocation/1/NAS Drive.app/Contents/MacOS/NAS Drive'), undefined)
})

test('맥 교체 스크립트: 성공하면 바꾸고, 서명에 실패하면 원래 앱을 둔다', { skip: process.platform === 'win32' }, async () => {
  for (const sign of [0, 1]) {
    const d = await mkdtemp(join(tmpdir(), 'nas-swap-'))
    const [bin, old, zip] = [join(d, 'bin'), join(d, '내 앱', 'NAS Drive.app'), join(d, 'a.zip')]
    await mkdir(bin)
    await mkdir(old, { recursive: true })
    await mkdir(join(d, 'Library', 'Logs'), { recursive: true })
    await writeFile(join(old, 'v'), 'old')
    await writeFile(zip, '')
    // 맥에만 있는 명령을 흉내 낸다
    const stub = (n: string, s: string) => writeFile(join(bin, n), `#!/bin/sh\n${s}\n`, { mode: 0o755 })
    await stub('ditto', 'mkdir "$4/NAS Drive.app" && printf new > "$4/NAS Drive.app/v"')
    await stub('xattr', 'exit 0')
    await stub('codesign', `exit ${sign}`)
    await stub('open', `printf '%s' "$1" > '${d}/opened'`)
    await writeFile(join(d, 'swap.sh'), MAC_SWAP, { mode: 0o700 })
    await promisify(execFile)('/bin/bash', [join(d, 'swap.sh'), '999999999', zip, old], { env: { HOME: d, PATH: `${bin}:${process.env.PATH}` } })
    assert.equal(await readFile(join(old, 'v'), 'utf8'), sign ? 'old' : 'new')
    assert.equal(await readFile(join(d, 'opened'), 'utf8'), old)
    assert.ok(!existsSync(`${old}.old`) && !existsSync(zip))
    await rm(d, { recursive: true })
  }
})
