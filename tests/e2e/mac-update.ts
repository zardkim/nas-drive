// 실제 Mac에서 업데이트 교체를 확인한다: 옛 앱 자리에 새 앱이 들어가고, 서명이 맞고, 켜져야 한다.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MAC_SWAP, target } from '../../src/main/update.ts'

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }
const run = (c: string, ...a: string[]) => execFileSync(c, a, { encoding: 'utf8' }).trim()
const d = realpathSync(mkdtempSync(join(tmpdir(), 'nas-swap-')))
const zip = join(d, 'update.zip')
copyFileSync(`release/nas-drive-${version}-mac-${process.arch}.zip`, zip)
const apps = join(d, 'Applications')
mkdirSync(apps)
run('ditto', '-x', '-k', zip, apps)
const app = join(apps, 'NAS Drive.app')
const plist = join(app, 'Contents', 'Info.plist')
const read = () => run('/usr/libexec/PlistBuddy', '-c', 'Print CFBundleShortVersionString', plist)
run('/usr/libexec/PlistBuddy', '-c', 'Set CFBundleShortVersionString 0.0.0', plist)
assert.equal(read(), '0.0.0')
const exe = join(app, 'Contents', 'MacOS', 'NAS Drive')
assert.equal(target('darwin', exe), app)

const script = join(d, 'swap.sh')
writeFileSync(script, MAC_SWAP, { mode: 0o700 })
run('/bin/bash', script, '99999999', zip, app)
assert.equal(read(), version)
run('codesign', '--verify', '--deep', '--strict', app)
assert.ok(!existsSync(`${app}.old`) && !existsSync(zip))
// open이 켠 앱이 잠시 뒤에도 살아 있는지 본다
const alive = () => spawnSync('pgrep', ['-f', exe]).status === 0
for (const end = Date.now() + 20_000; !alive(); await new Promise((ok) => setTimeout(ok, 200))) assert.ok(Date.now() < end, '새 앱이 켜지지 않았습니다')
await new Promise((ok) => setTimeout(ok, 5000))
assert.ok(alive(), '새 앱이 바로 꺼졌습니다')
spawnSync('pkill', ['-f', exe])
console.log(`정상: 업데이트 교체 후 ${version} 실행`)
