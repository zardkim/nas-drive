// 빌드한 앱을 실제로 띄워 조작한다. scripts/e2e.sh 로 실행한다 (가상 화면과 컨테이너 사용).
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { cp, mkdir, mkdtemp, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron, type ElectronApplication, type Page } from 'playwright-core'
import { startMock } from '../mock-dsm.ts'

const shots = process.env.SHOTS ?? ''
if (shots) await mkdir(shots, { recursive: true })
const work = await mkdtemp(join(tmpdir(), 'nas-drive-e2e-'))
const home = await startMock({ otp: '123456' })
const office = await startMock()
const cabin = await startMock({ plain: true })
for (const d of ['1일차 성산', '2일차 협재', '동영상 원본']) await mkdir(join(home.root, 'photo', '2026 제주 여행', d), { recursive: true })
for (const [n, s] of [['성산일출봉_01.jpg', 8_400_000], ['성산일출봉_02.jpg', 7_900_000], ['성산일출봉_10.jpg', 7_000_000], ['여행 경비.xlsx', 42_000], ['일정표.docx', 86_000], ['메모.txt', 3000]] as const) await writeFile(join(home.root, 'photo', '2026 제주 여행', n), Buffer.alloc(s))
const media = join(home.root, 'photo', '자료')
await cp(join(import.meta.dirname, 'fixtures'), media, { recursive: true })
await writeFile(join(media, '사진2.png'), '그림이 아님')
await writeFile(join(media, '옛글.txt'), Buffer.from([0xb0, 0xa1, 0xb3, 0xaa, 0xb4, 0xd9])) // EUC-KR '가나다'
await writeFile(join(media, '페이지.html'), '<script>alert(1)</script>안녕')
await writeFile(join(media, '보고서.docx'), '문서')
await writeFile(join(media, '설치.exe'), 'MZ')
await mkdir(join(office.root, 'test', '많음'))
for (let i = 0; i < 10_000; i += 500) await Promise.all(Array.from({ length: 500 }, (_, k) => writeFile(join(office.root, 'test', '많음', `파일 ${i + k}.txt`), '')))
await mkdir(join(work, 'down'))
await writeFile(join(work, '견적서.xlsx'), '새 내용')

// 가짜 업데이트 서버. 설치 파일 대신 실행되면 표시를 남기는 스크립트를 준다
const mark = join(work, '설치됨')
const setup = Buffer.from(`#!/bin/sh\necho "$@" > '${mark}'\n#${'x'.repeat(3_000_000)}\n`)
let release = '0.0.1'
let broken = true
const updates = createServer((q, r) => {
  const base = `http://127.0.0.1:${(updates.address() as AddressInfo).port}`
  if (q.url !== '/latest') return void r.end(broken ? Buffer.alloc(setup.length) : setup)
  r.end(JSON.stringify({ tag_name: `v${release}`, assets: [{ name: `nas-drive-${release}-x64.exe`, size: setup.length, digest: `sha256:${createHash('sha256').update(setup).digest('hex')}`, browser_download_url: `${base}/v/setup.exe` }] }))
})
await new Promise<void>((ok) => updates.listen(0, '127.0.0.1', ok))

const errors: string[] = []
let app: ElectronApplication
let page: Page
async function launch(): Promise<void> {
  app = await _electron.launch({ args: ['--no-sandbox', `--user-data-dir=${join(work, 'profile')}`, '.'], env: { ...process.env as Record<string, string>, NAS_DRIVE_TEST_UPDATE: `http://127.0.0.1:${(updates.address() as AddressInfo).port}` } })
  page = await app.firstWindow()
  page.setDefaultTimeout(10_000)
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1280, 800))
}
const choose = (...paths: string[]) => app.evaluate(({ dialog }, filePaths) => { dialog.showOpenDialog = (async () => ({ canceled: false, filePaths })) as typeof dialog.showOpenDialog }, paths)
const shot = async (n: string) => { if (shots) await page.screenshot({ path: join(shots, `${n}.png`) }) }
const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const row = (name: string) => page.getByRole('row').filter({ hasText: name })
const step = async (name: string, run: () => Promise<void>) => {
  const t = performance.now()
  try {
    await run()
    console.log(`ok   ${name} (${Math.round(performance.now() - t)}ms)`)
  } catch (e) {
    await shot('실패').catch(() => {})
    console.log(`FAIL ${name}`)
    throw e
  }
}
const until = async (f: () => Promise<boolean>) => {
  for (const end = Date.now() + 10_000; !(await f()); await new Promise((ok) => setTimeout(ok, 50))) if (Date.now() > end) throw new Error('기다리던 상태가 되지 않았습니다')
}

try {
  await launch()
  await step('첫 NAS 추가: 인증서 승인과 OTP', async () => {
    await page.getByRole('main').getByRole('button', { name: 'NAS 추가' }).click()
    await page.getByLabel('표시 이름').fill('집 NAS')
    assert.equal(await page.getByLabel('포트').count(), 0)
    await page.getByLabel('주소').fill(`https://${home.host}:${home.port}/`)
    assert.equal(await page.getByLabel('주소').inputValue(), `${home.host}:${home.port}`)
    await page.getByLabel('계정').fill(home.account)
    await page.getByLabel('비밀번호').fill(home.password)
    await button('연결').click()
    await page.getByText('NAS의 인증서를 확인하세요').waitFor()
    assert.equal(home.seen.requests, 0)
    await shot('인증서')
    await button('이 인증서 신뢰').click()
    // 쓰지 않는다고 했는데 NAS가 요구하면 켜서 알려 준다
    await page.getByText('OTP를 입력해야 합니다').waitFor()
    assert.ok(await page.getByLabel('OTP 사용').isChecked())
    assert.ok(!(await page.getByLabel('이 기기에서 다시 묻지 않기').isChecked()))
    await page.getByLabel('이 기기에서 다시 묻지 않기').check()
    await page.getByLabel('OTP 번호').fill('123456')
    await shot('연결')
    await button('연결').click()
    await row('photo').waitFor()
  })
  await step('두 번째 NAS 추가', async () => {
    await page.getByLabel('NAS 목록').getByRole('button', { name: 'NAS 추가' }).click()
    await page.getByLabel('표시 이름').fill('사무실 NAS')
    assert.equal(await page.getByLabel('OTP 번호').count(), 0)
    await page.getByLabel('주소').fill(`${office.host}:${office.port}`)
    await page.getByLabel('계정').fill(office.account)
    await page.getByLabel('비밀번호').fill('틀림')
    await button('연결').click()
    await button('이 인증서 신뢰').click()
    await page.getByText('계정이나 비밀번호가 맞지 않습니다').waitFor()
    await page.getByLabel('비밀번호').fill(office.password)
    await button('연결').click()
    await until(async () => (await page.getByLabel('NAS 목록').getByText('연결됨').count()) === 2)
  })
  await step('NAS마다 탭과 색이 다르고, 이름을 누르면 접힌다', async () => {
    const side = page.getByLabel('NAS 목록')
    const tabs = page.locator('.tab')
    const nasIn = (name: string) => side.getByRole('button', { name })
    assert.equal(await tabs.count(), 2) // 두 번째 NAS는 새 탭에 열렸다
    await nasIn('집 NAS').click()
    await page.locator('.tab.on', { hasText: '집 NAS' }).waitFor()
    assert.equal(await tabs.count(), 2) // 이미 열린 탭을 다시 쓴다
    const folder = side.locator(':scope > div').first().getByRole('button', { name: 'photo', exact: true })
    await folder.waitFor()
    await nasIn('집 NAS').click()
    await folder.waitFor({ state: 'hidden' })
    assert.equal(await nasIn('집 NAS').getAttribute('aria-expanded'), 'false')
    assert.equal(await nasIn('사무실 NAS').getAttribute('aria-expanded'), 'true')
    await nasIn('집 NAS').click()
    await folder.waitFor()
    const colors = await side.locator('.i-nas').evaluateAll((l) => l.map((e) => getComputedStyle(e).color))
    assert.equal(new Set(colors).size, 2)
    await nasIn('사무실 NAS').click()
    await page.locator('.tab.on', { hasText: '사무실 NAS' }).waitFor()
  })
  await step('새 폴더, 이름 변경', async () => {
    await row('test').dblclick()
    await row('많음').waitFor()
    await button('새 폴더').click()
    await page.getByLabel('이름', { exact: true }).fill('문서')
    await button('만들기').click()
    await row('문서').click()
    await page.keyboard.press('F2')
    await page.getByLabel('이름', { exact: true }).fill('견적')
    await page.keyboard.press('Enter')
    await row('견적').waitFor()
    assert.deepEqual((await readdir(join(office.root, 'test'))).sort(), ['견적', '많음'])
  })
  await step('업로드, 같은 이름이면 물어보기', async () => {
    const at = join(office.root, 'test', '견적서.xlsx')
    await writeFile(at, '원래 내용')
    await choose(join(work, '견적서.xlsx'))
    await button('업로드').click()
    await page.getByText('같은 이름이 이미 있습니다').waitFor()
    await shot('충돌')
    assert.equal(await readFile(at, 'utf8'), '원래 내용')
    await button('둘 다 유지').click()
    await row('견적서 (2).xlsx').waitFor()
    assert.equal(await readFile(at, 'utf8'), '원래 내용')
    await button('업로드').click()
    await button('덮어쓰기').click()
    await until(async () => (await readFile(at, 'utf8')) === '새 내용')
  })
  await step('복사, 붙여넣기, 다운로드', async () => {
    await row('견적서 (2).xlsx').click()
    await page.keyboard.press('ControlOrMeta+c')
    await row('견적').first().dblclick()
    await page.getByText('빈 폴더입니다').waitFor()
    await button('붙여넣기').click()
    await row('견적서 (2).xlsx').click()
    await choose(join(work, 'down'))
    await button('다운로드').click()
    await until(async () => (await readdir(join(work, 'down'))).includes('견적서 (2).xlsx'))
    assert.equal(await readFile(join(work, 'down', '견적서 (2).xlsx'), 'utf8'), '새 내용')
  })
  await step('삭제는 확인한 뒤에만', async () => {
    const dir = join(office.root, 'test', '견적')
    await page.keyboard.press('Delete')
    await page.getByText('삭제할까요?').waitFor()
    await button('취소').click()
    assert.equal((await readdir(dir)).length, 1)
    await row('견적서 (2).xlsx').click()
    await page.keyboard.press('Delete')
    await page.getByRole('dialog').getByRole('button', { name: '삭제' }).click()
    await page.getByText('빈 폴더입니다').waitFor()
    assert.equal((await readdir(dir)).length, 0)
  })
  await step('1만 개 폴더: 일부만 그리고 끝까지 이동', async () => {
    await button('위로').click()
    await row('많음').dblclick()
    await page.getByText('10,000개 항목').waitFor()
    assert.ok((await page.getByRole('row').count()) < 80)
    await row('파일 0.txt').click()
    await page.keyboard.press('End')
    await row('파일 9999.txt').waitFor()
    const worst = await page.evaluate(async () => {
      const box = document.querySelector('.scroll')!
      const frames: number[] = []
      let last = performance.now()
      for (let i = 0; i < 120; i++) {
        box.scrollTop = (box.scrollHeight * i) / 120
        await new Promise(requestAnimationFrame)
        const now = performance.now()
        frames.push(now - last)
        last = now
      }
      return frames.sort((a, b) => a - b)[Math.floor(frames.length * 0.95)]!
    })
    console.log(`     스크롤 한 화면당 시간 (95%): ${worst.toFixed(1)}ms`)
  })
  await step('새 탭과 테마 4가지', async () => {
    await page.getByLabel('NAS 목록').getByRole('button', { name: '집 NAS' }).click()
    await row('photo').dblclick()
    await row('2026 제주 여행').dblclick()
    await row('성산일출봉_01.jpg').click()
    const names = await page.getByRole('row').locator('.name').allTextContents()
    assert.ok(names.indexOf('성산일출봉_02.jpg') < names.indexOf('성산일출봉_10.jpg') && names[0] === '1일차 성산')
    for (const skin of ['Windows 11', 'Mac']) {
      for (const mode of ['라이트', '다크']) {
        await button('설정').click()
        await button('모양').click()
        await page.getByLabel(skin, { exact: true }).check()
        await page.getByLabel(mode, { exact: true }).check()
        const key = `${skin === 'Mac' ? 'mac' : 'win'}-${mode === '다크' ? 'dark' : 'light'}`
        await page.locator(`.app.${key}`).waitFor()
        if (key === 'win-light') await shot('설정')
        await button('설정 닫기').click()
        await button(key === 'mac-dark' ? '타일' : '자세히').click()
        if (key === 'win-dark') await row('성산일출봉_01.jpg').click({ button: 'right' })
        await page.waitForTimeout(150)
        await shot(key)
        if (key === 'win-dark') await page.keyboard.press('Escape')
      }
    }
  })
  await step('파일 열기: 영상, 음악, 이미지, PDF, 텍스트', async () => {
    await page.getByLabel('현재 위치').getByRole('button', { name: 'photo' }).click()
    await row('자료').dblclick()
    const view = page.getByRole('dialog')
    const open = async (name: string) => { await row(name).dblclick(); await view.waitFor() }
    const close = async () => { await view.getByRole('button', { name: '닫기' }).click(); await view.waitFor({ state: 'detached' }) }
    await open('영상.mp4')
    const video = view.locator('video')
    await until(() => video.evaluate((v: HTMLVideoElement) => v.readyState >= 2 && v.videoWidth === 640))
    await video.evaluate((v: HTMLVideoElement) => { v.currentTime = 15 })
    await until(() => video.evaluate((v: HTMLVideoElement) => !v.seeking && v.readyState >= 2 && v.currentTime >= 15))
    await shot('보기-영상')
    await close()
    await open('음악.mp3')
    await until(() => view.locator('audio').evaluate((a: HTMLAudioElement) => a.readyState >= 2 && a.duration > 2))
    await shot('보기-음악')
    await close()
    await open('사진.jpg')
    await until(() => view.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth === 800))
    await shot('보기-이미지')
    await page.keyboard.press('ArrowRight')
    await view.getByText('보여 줄 수 없는 형식').waitFor()
    await page.keyboard.press('Escape')
    await view.waitFor({ state: 'detached' })
    await open('옛글.txt')
    await view.locator('pre', { hasText: '가나다' }).waitFor()
    await page.keyboard.press('Escape')
    await view.waitFor({ state: 'detached' })
    await open('페이지.html')
    await view.locator('pre', { hasText: '<script>alert(1)</script>안녕' }).waitFor()
    await close()
    await open('문서.pdf')
    await until(async () => page.frames().some((f) => f.url().startsWith('chrome-extension://')))
    await page.waitForTimeout(1500) // PDF 화면은 다 그렸는지 알 방법이 없다
    await shot('보기-PDF')
    await close()
    await until(async () => home.seen.downloading === 0) // 닫으면 전송도 멈춘다
  })
  await step('문서는 읽기 전용 사본을 기본 앱으로, 실행 파일은 다운로드', async () => {
    await app.evaluate(({ shell }) => { shell.openPath = async (p) => { (globalThis as { opened?: string }).opened = p; return '' } })
    await row('보고서.docx').dblclick()
    const opened = () => app.evaluate(() => (globalThis as { opened?: string }).opened)
    await until(async () => !!(await opened()))
    const file = (await opened())!
    assert.equal(await readFile(file, 'utf8'), '문서')
    assert.equal((await stat(file)).mode & 0o222, 0)
    await choose(join(work, 'down'))
    await row('설치.exe').dblclick()
    await until(async () => existsSync(join(work, 'down', '설치.exe')))
  })
  await step('http NAS 추가와 매번 OTP 묻기', async () => {
    await page.getByLabel('NAS 목록').getByRole('button', { name: 'NAS 추가' }).click()
    await page.getByLabel('표시 이름').fill('별장 NAS')
    await page.getByLabel('http', { exact: true }).check()
    await page.getByLabel('주소').fill(cabin.host)
    await page.getByLabel('포트').fill(String(cabin.port))
    await page.getByLabel('계정').fill(cabin.account)
    await page.getByLabel('비밀번호').fill(cabin.password)
    await page.getByLabel('OTP 사용').check()
    await page.getByLabel('OTP 번호').fill('000000')
    await page.getByLabel('로그인 정보 저장').uncheck()
    assert.ok(await page.getByLabel('이 기기에서 다시 묻지 않기').isDisabled())
    await page.getByLabel('로그인 정보 저장').check()
    await shot('연결-http')
    await button('연결').click()
    await page.locator('.tab.on', { hasText: '별장 NAS' }).waitFor()
    await row('photo').waitFor()
  })
  await step('설정: 보기 옵션, 한 번 클릭, 확장명 경고, 다운로드 폴더', async () => {
    const at = join(cabin.root, 'test')
    await writeFile(join(at, '.숨김'), '')
    await writeFile(join(at, '메모.txt'), '내용')
    await row('test').dblclick()
    await row('메모.txt').waitFor()
    assert.equal(await row('.숨김').count(), 0)
    const set = async (section: string, run: () => Promise<void>) => {
      await button('설정').click()
      await button(section).click()
      await run()
      await button('설정 닫기').click()
    }
    const on = (name: string, v: boolean) => page.getByRole('switch', { name }).setChecked(v)
    await set('일반', async () => {
      assert.equal(await page.getByRole('switch', { name: '자동으로 실행' }).count(), 0) // Windows 설치본에만 있다
      await shot('설정-일반')
      await page.getByLabel('항목 여는 방법').selectOption('single')
      await page.getByLabel('앱을 열 때').selectOption('last')
    })
    await set('보기', async () => {
      await on('숨김 항목 표시', true)
      await on('파일 확장명 표시', false)
      await on('항목 확인란 사용', true)
      await on('항목 간격 줄이기', true)
      await on('최근 날짜를', true)
      await on('정보 창 표시', false)
      await shot('설정-보기')
    })
    await button('자세히').click()
    await row('.숨김').waitFor()
    await page.getByText('메모', { exact: true }).waitFor()
    assert.match((await row('메모').textContent())!, /오늘 \d\d:\d\d/)
    assert.equal(await page.getByLabel('선택한 항목 정보').count(), 0)
    await page.getByLabel('메모.txt 선택').click()
    await page.getByText('1개 선택').waitFor()
    await shot('옵션 적용')
    await page.keyboard.press('F2')
    await page.getByLabel('이름', { exact: true }).fill('메모.md')
    await button('변경').click()
    await page.getByText('확장명이 바뀌면').waitFor()
    assert.ok(existsSync(join(at, '메모.txt')))
    await button('변경').click()
    await until(async () => existsSync(join(at, '메모.md')))
    await row('메모').click()
    await page.getByRole('dialog').locator('pre', { hasText: '내용' }).waitFor()
    await page.keyboard.press('Escape')
    await set('파일 작업', async () => {
      await choose(join(work, 'down'))
      await button('폴더 지정').click()
      await page.getByText(join(work, 'down')).waitFor()
      await on('삭제하기 전에 확인', false)
      await shot('설정-파일')
    })
    await choose() // 이제 폴더를 묻지 않는다
    assert.ok(await page.getByLabel('메모.md 선택').isChecked()) // 열어 본 항목이 선택돼 있다
    await button('다운로드').click()
    await until(async () => existsSync(join(work, 'down', '메모.md')))
    await button('삭제').click()
    await until(async () => !existsSync(join(at, '메모.md')))
    await set('보기', async () => { await on('파일 확장명 표시', true); await on('항목 확인란 사용', false) })
    await set('일반', async () => { await page.getByLabel('항목 여는 방법').selectOption('double') })
  })
  await step('NAS 설정 내보내기와 가져오기', async () => {
    const file = join(work, 'nas.json')
    await app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = (async () => ({ canceled: false, filePath })) as typeof dialog.showSaveDialog }, file)
    await button('설정').click()
    await button('NAS').click()
    await button('내보내기').click()
    await page.getByText('NAS 설정을 내보냈습니다').waitFor()
    const plain = await readFile(file, 'utf8')
    assert.ok(plain.includes('별장 NAS') && !plain.includes(home.password))
    await page.getByLabel('비밀번호도 포함').check()
    await page.getByLabel('파일 암호').fill('12345678')
    await page.getByLabel('암호 다시 입력').fill('12345678')
    await shot('설정-NAS')
    await button('내보내기').click()
    await until(async () => (await readFile(file, 'utf8')).includes('"locked"'))
    await page.getByLabel('비밀번호도 포함').uncheck()
    await button('별장 NAS 제거').click()
    await button('제거').click()
    await button('별장 NAS 수정').waitFor({ state: 'detached' })
    await choose(file)
    await button('가져오기').click()
    await page.getByLabel('의 파일 암호').fill('87654321')
    await button('열기').click()
    await page.getByText('암호가 맞지 않거나').waitFor()
    await page.getByLabel('의 파일 암호').fill('12345678')
    await button('열기').click()
    await page.getByText('NAS 1대를 가져왔습니다. 이미 있는 2대는 건너뛰었습니다').waitFor()
    await button('별장 NAS 수정').waitFor()
    await button('설정 닫기').click()
  })
  await step('창을 닫으면 숨고, 다시 켜면 OTP 없이 연결', async () => {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close())
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isVisible()), false)
    await app.close()
    const saved = await readFile(join(work, 'profile', 'config.json'), 'utf8')
    for (const s of [home.password, '123456']) assert.ok(!saved.includes(s))
    await launch()
    await until(async () => (await page.getByLabel('NAS 목록').getByText('연결됨').count()) === 2)
    assert.ok(await page.locator('.app.mac-dark').count())
    assert.ok((await page.locator('.tab').count()) >= 2) // 지난번 탭을 복원했다
    // 매번 묻기로 한 NAS만 OTP를 기다린다. 묻지 않고 로그인을 시도하지도 않는다
    const tried = cabin.seen.logins
    await page.getByLabel('NAS 목록').getByRole('button', { name: '별장 NAS' }).click()
    await page.getByText('OTP를 입력하세요').waitFor()
    assert.equal(cabin.seen.logins, tried)
    await button('로그인').click()
    await page.getByLabel('OTP 번호').fill('000000')
    await button('연결').click()
    await row('photo').waitFor()
  })
  await step('한 대가 꺼지면 그 NAS만 끊김으로 표시', async () => {
    await office.stop()
    await page.getByLabel('NAS 목록').getByRole('button', { name: '사무실 NAS' }).click()
    await page.getByText('사무실 NAS에 연결할 수 없습니다').waitFor()
    await shot('끊김')
    await page.getByLabel('NAS 목록').getByRole('button', { name: '집 NAS' }).click()
    await row('영상.mp4').waitFor() // 복원한 탭은 보던 폴더에서 열린다
  })
  // Mac의 교체는 mac-update.ts에서 만든 앱으로 확인한다
  if (process.platform !== 'darwin') await step('업데이트: 감지, 손상된 파일 거부, 눌러서 설치하고 종료', async () => {
    await button('설정').click()
    await button('업데이트').click()
    await button('업데이트 확인').click()
    await page.getByText('최신 버전입니다').waitFor()
    release = '99.0.0'
    await button('업데이트 확인').click()
    const go = page.getByRole('dialog').getByRole('button', { name: '99.0.0 버전으로 업데이트' })
    await go.waitFor()
    await shot('업데이트-설정')
    await button('설정 닫기').click()
    await shot('업데이트')
    await button('99.0.0 버전으로 업데이트').click()
    await page.getByText('받은 파일이 올바르지 않아').waitFor()
    assert.ok(!existsSync(mark))
    broken = false
    const gone = new Promise((ok) => app.process().once('exit', ok))
    await button('99.0.0 버전으로 업데이트').click()
    await gone
    await until(async () => existsSync(mark))
    assert.equal((await readFile(mark, 'utf8')).trim(), '/S --updated --force-run')
  })
  assert.deepEqual(errors, [])
  console.log('모두 통과')
} finally {
  await app!?.close().catch(() => {})
  updates.close()
  await home.stop()
  await cabin.stop()
  await office.stop().catch(() => {})
}
