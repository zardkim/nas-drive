// 드라이브가 많을 때 앱을 켜고 끄는 데 걸리는 시간을 잰다. SCRIPT=tests/e2e/startup.ts scripts/e2e.sh
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron, type ElectronApplication, type Page } from 'playwright-core'
import { startMock } from '../mock-dsm.ts'

const N = Number(process.env.DRIVES ?? 8)
const work = await mkdtemp(join(tmpdir(), 'nas-drive-start-'))
const mocks = await Promise.all(Array.from({ length: N }, () => startMock({ plain: true, delay: Number(process.env.DELAY ?? 30), loginMs: Number(process.env.LOGIN ?? 700) })))
let app!: ElectronApplication
let page!: Page
const t0 = () => performance.now()
async function launch(): Promise<number> {
  const at = t0()
  app = await _electron.launch({ args: ['--no-sandbox', `--user-data-dir=${join(work, 'profile')}`, '.'], env: { ...process.env as Record<string, string>, NAS_DRIVE_TEST_FOLDER: work } })
  page = await app.firstWindow()
  return at
}
const since = (at: number) => `${Math.round(t0() - at)}ms`
const states = () => page.evaluate(async () => (await window.nas.state()).connections.map((c) => c.status))

await launch()
for (let i = 0; i < N; i++) {
  const m = mocks[i]!
  await page.evaluate((x) => window.nas.connect({ name: `NAS ${x.i}`, protocol: 'http', host: '127.0.0.1', port: x.port, account: 'tester', password: 'p&ss 한글+1', save: true, useOtp: false, remember: false }), { i, port: m.port })
}
console.log('연결함', await states())
const quit = async () => {
  const at = t0()
  await app.evaluate(({ app }) => app.quit())
  await new Promise<void>((ok) => app.process().once('exit', () => ok()))
  console.log('끄기', since(at))
}
await quit()

for (let round = 0; round < 2; round++) {
  const at = await launch()
  console.log('창이 생김', since(at))
  await page.waitForFunction(() => document.querySelector('.side') !== null, undefined, { polling: 20, timeout: 60_000 })
  console.log('화면이 그려짐', since(at))
  let first = ''
  for (;;) {
    const s = await states()
    if (!first && s.includes('connected')) { first = since(at); console.log('첫 드라이브 연결', first) }
    if (s.every((x) => x === 'connected')) break
    await new Promise((ok) => setTimeout(ok, 20))
  }
  console.log('모두 연결', since(at))
  await quit()
}
for (const m of mocks) await m.stop().catch(() => {})
process.exit(0)
