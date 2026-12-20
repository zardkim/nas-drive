// 실제 Windows에서 설치 파일을 확인한다: 설치, 실행, 자동 시작, 앱 내 업데이트와 같은 방식의 교체, 제거.
// 이 컴퓨터에 설치하고 지우므로 GitHub Actions에서만 실행한다.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'

assert.ok(process.platform === 'win32' && process.env.GITHUB_ACTIONS)
const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }
const setup = `release/nas-drive-${version}-x64.exe`
const dir = join(process.env.LOCALAPPDATA!, 'Programs', 'NAS Drive')
const exe = join(dir, 'NAS Drive.exe')
const until = async (what: string, f: () => boolean) => {
  for (const end = Date.now() + 90_000; !f(); await new Promise((ok) => setTimeout(ok, 500))) if (Date.now() > end) throw new Error(`되지 않음: ${what}`)
  console.log(`ok   ${what}`)
}
const running = () => spawnSync('tasklist', ['/FI', 'IMAGENAME eq NAS Drive.exe', '/NH'], { encoding: 'utf8' }).stdout.includes('NAS Drive.exe')
const autoRun = () => spawnSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', 'NAS Drive']).status === 0

execFileSync(setup, ['/S'])
await until('설치', () => existsSync(exe))
// 다른 OS의 FFmpeg가 들어가면 설치본에서만 재생이 안 되므로 꼭 확인한다
assert.ok(readFileSync(join(dir, 'resources', 'ffmpeg', 'ffmpeg.exe')).equals(readFileSync('vendor/ffmpeg/win32-x64/ffmpeg.exe')))
assert.ok(existsSync(join(dir, 'LICENSES.chromium.html')))

const app = await _electron.launch({ executablePath: exe, args: [`--user-data-dir=${mkdtempSync(join(tmpdir(), 'nas-install-'))}`] })
const page = await app.firstWindow()
await page.getByRole('main').waitFor()
assert.equal(await app.evaluate(({ app }) => app.getVersion()), version)
const roots = await page.evaluate(() => window.nas.list('local', '/'))
console.log(`     내 컴퓨터: ${roots.map((r) => r.name).join(', ')}`)
assert.ok(roots.some((r) => r.name === 'C:'))
assert.ok((await page.evaluate(() => window.nas.list('local', '/C:'))).some((i) => i.name === 'Windows' && i.isDir))
assert.equal(await page.evaluate(() => window.nas.realPath('/C:/Windows')), 'C:\\Windows')
const about = await page.evaluate(() => window.nas.about())
console.log(`     ${about.os}, Electron ${about.electron}`)
assert.ok(about.licenses.length > 5 && about.licenses.every((l) => l.text.length > 500))
const login = () => app.evaluate(({ app }) => JSON.stringify(app.getLoginItemSettings({ args: ['--hidden'] })))
const setLogin = (on: boolean) => page.evaluate((v) => window.nas.setAutoStart(v), on).catch(async (e) => { console.log(await login(), spawnSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run']).stdout.toString()); throw e })
await setLogin(true)
assert.ok(autoRun() && (await page.evaluate(() => window.nas.state())).autoStart)
await setLogin(false)
assert.equal((await page.evaluate(() => window.nas.state())).autoStart, false)
await setLogin(true)
console.log(`     ${spawnSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', 'NAS Drive']).stdout.toString().trim().split('\n').at(-1)}`)
console.log('ok   실행, 드라이브, 자동 시작')
await app.evaluate(({ app }) => app.quit()).catch(() => {})
await until('종료', () => !running())

// 앱 안의 업데이트가 쓰는 것과 같은 방식. 끝나면 앱이 다시 켜져야 하고 자동 시작도 남아야 한다
execFileSync(setup, ['/S', '--updated', '--force-run'])
await until('교체한 뒤 다시 실행', running)
assert.ok(autoRun())
spawnSync('taskkill', ['/F', '/T', '/IM', 'NAS Drive.exe'])
await until('종료', () => !running())
execFileSync(join(dir, 'Uninstall NAS Drive.exe'), ['/S'])
await until('제거', () => !existsSync(exe) && !autoRun())
