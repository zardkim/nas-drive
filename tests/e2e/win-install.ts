// 실제 Windows에서 설치 파일을 확인한다: 설치, 실행, 자동 시작, 앱 내 업데이트와 같은 방식의 교체, 제거.
// 이 컴퓨터에 설치하고 지우므로 GitHub Actions에서만 실행한다.
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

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

// 설치본은 Node 실행기나 디버거로 쓸 수 없어야 한다. 그래서 Playwright도 화면에만 붙는다
const fuses = execFileSync('npx', ['@electron/fuses', 'read', '--app', `"${exe}"`], { encoding: 'utf8', shell: true })
for (const x of ['RunAsNode is Disabled', 'EnableNodeOptionsEnvironmentVariable is Disabled', 'EnableNodeCliInspectArguments is Disabled', 'EnableEmbeddedAsarIntegrityValidation is Enabled', 'OnlyLoadAppFromAsar is Enabled']) assert.ok(fuses.includes(x), `${x}\n${fuses}`)
console.log('ok   실행 파일 보호 설정')
spawn(exe, ['--remote-debugging-port=9333', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'nas-install-'))}`], { stdio: 'ignore' })
const port = () => spawnSync('curl', ['-sf', '-m', '2', 'http://127.0.0.1:9333/json/version']).status === 0
await until('실행', port)
const browser = await chromium.connectOverCDP('http://127.0.0.1:9333')
const context = browser.contexts()[0]!
const page = context.pages()[0] ?? (await context.waitForEvent('page'))
await page.getByRole('main').waitFor()
assert.equal((await page.evaluate(() => window.nas.state())).update.current, version)
const roots = await page.evaluate(() => window.nas.list('local', '/'))
console.log(`     내 컴퓨터: ${roots.map((r) => r.name).join(', ')}`)
assert.ok(roots.some((r) => r.name === 'C:'))
assert.ok((await page.evaluate(() => window.nas.list('local', '/C:'))).some((i) => i.name === 'Windows' && i.isDir))
assert.equal(await page.evaluate(() => window.nas.realPath('/C:/Windows')), 'C:\\Windows')
const about = await page.evaluate(() => window.nas.about())
console.log(`     ${about.os}, Electron ${about.electron}`)
assert.ok(about.licenses.length > 5 && about.licenses.every((l) => l.text.length > 500))
const setLogin = (on: boolean) => page.evaluate((v) => window.nas.setAutoStart(v), on).catch(async (e) => { console.log(spawnSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run']).stdout.toString()); throw e })
await setLogin(true)
assert.ok(autoRun() && (await page.evaluate(() => window.nas.state())).autoStart)
await setLogin(false)
assert.equal((await page.evaluate(() => window.nas.state())).autoStart, false)
await setLogin(true)
console.log(`     ${spawnSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', 'NAS Drive']).stdout.toString().trim().split('\n').at(-1)}`)
console.log('ok   실행, 드라이브, 자동 시작')
// 트레이로 보내지 않게 하고 X와 같은 닫기 신호를 보내면 앱이 끝난다 (/F가 없으면 창에 WM_CLOSE를 보낸다)
await page.evaluate(() => window.nas.setSettings({ closeToTray: false }))
console.log(`     ${spawnSync('taskkill', ['/IM', 'NAS Drive.exe'], { encoding: 'utf8' }).stdout.trim()}`)
await until('종료', () => !running())

// 앱 안의 업데이트가 쓰는 것과 같은 방식. 끝나면 앱이 다시 켜져야 하고 자동 시작도 남아야 한다
execFileSync(setup, ['/S', '--updated', '--force-run'])
await until('교체한 뒤 다시 실행', running)
assert.ok(autoRun())
spawnSync('taskkill', ['/F', '/T', '/IM', 'NAS Drive.exe'])
await until('종료', () => !running())
execFileSync(join(dir, 'Uninstall NAS Drive.exe'), ['/S'])
await until('제거', () => !existsSync(exe) && !autoRun())
