// README와 위키에 쓰는 화면을 찍는다. 자료는 모두 지어낸 것이다. 실행: npm run screenshots (docs/images에 저장)
import { statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { startMock } from '../mock-dsm.ts'
import { zip } from '../files.ts'

const out = process.env.SHOTS!
type Box = { x: number; y: number; width: number; height: number }
const WORDS = {
  ko: { home: '집 NAS', office: '사무실 NAS', trip: '2026 제주 여행', days: ['1일차 성산', '2일차 협재', '3일차 한라산'], photo: '성산일출봉', cost: '여행 경비.xlsx', plan: '제주 일정표.docx', memo: '준비물.txt', movie: '협재 해변.mp4', shares: ['사진', '영상', '음악'], work: ['계약서', '견적서', '회의록'], word: '제주', all: '모든 NAS에서 찾기', report: '제주 출장 보고서.docx', project: '프로젝트', settings: '설정', about: '정보', tile: '타일', list: '자세히', archive: '제주 사진 모음.zip' },
  en: { home: 'Home NAS', office: 'Office NAS', trip: '2026 Jeju trip', days: ['Day 1 Seongsan', 'Day 2 Hyeopjae', 'Day 3 Hallasan'], photo: 'Sunrise Peak', cost: 'Trip budget.xlsx', plan: 'Jeju itinerary.docx', memo: 'Packing list.txt', movie: 'Hyeopjae beach.mp4', shares: ['Photos', 'Videos', 'Music'], work: ['Contracts', 'Quotes', 'Meeting notes'], word: 'Jeju', all: 'Search all NAS', report: 'Jeju business trip report.docx', project: 'Projects', settings: 'Settings', about: 'About', tile: 'Tiles', list: 'Details', archive: 'Jeju photos.zip' },
}
for (const lang of ['ko', 'en'] as const) {
  const w = WORDS[lang]
  const [home, office] = [await startMock({ plain: true }), await startMock({ plain: true })]
  const work = await mkdtemp(join(tmpdir(), 'nas-shots-'))
  for (const m of [home, office]) for (const d of ['test', 'photo']) await rm(join(m.root, d), { recursive: true })
  const trip = join(home.root, w.shares[0]!, w.trip)
  for (const s of w.shares) await mkdir(join(home.root, s), { recursive: true })
  for (const d of w.days) await mkdir(join(trip, d), { recursive: true })
  for (const d of w.work) await mkdir(join(office.root, w.project, d), { recursive: true })
  await writeFile(join(office.root, w.project, w.report), Buffer.alloc(184_000))
  for (const [n, size] of [[w.cost, 42_000], [w.plan, 86_000], [w.memo, 3000]] as const) await writeFile(join(trip, n), Buffer.alloc(size))
  await writeFile(join(trip, w.archive), zip(Object.fromEntries(w.days.flatMap((d, k) => [[`${d}/`, ''], ...[1, 2, 3, 4].map((i) => [`${d}/${w.photo}_${k + 1}${i}.jpg`, Buffer.alloc(40_000 + i * 9000, i)])]).concat([[w.plan, Buffer.alloc(86_000, 1)]]))))
  await mkdir(join(work, 'profile'))
  await writeFile(join(work, 'profile', 'config.json'), JSON.stringify({ settings: { language: lang, skin: 'win', mode: 'light', infoWidth: 260 } }))
  await mkdir(join(work, lang === 'ko' ? '문서' : 'Documents'))
  const app = await _electron.launch({ args: ['--no-sandbox', `--user-data-dir=${join(work, 'profile')}`, '.'], env: { ...process.env as Record<string, string>, NAS_DRIVE_TEST_FOLDER: join(work, lang === 'ko' ? '문서' : 'Documents') } })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(15_000)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1280, 800))
    // 사진도 직접 그린다
    const art = await page.evaluate(() => [0, 1, 2].map((k) => {
      const c = Object.assign(document.createElement('canvas'), { width: 1800, height: 1200 })
      const g = c.getContext('2d')!
      const sky = g.createLinearGradient(0, 0, 0, 900)
      for (const [i, color] of [['#27406b', '#d9738a', '#ffd9a0'], ['#3f8fd0', '#a9d9f2', '#f4fbff'], ['#1c2b4a', '#6a5a94', '#f0a58c']][k]!.entries()) sky.addColorStop(i / 2, color)
      g.fillStyle = sky
      g.fillRect(0, 0, 1800, 1200)
      g.fillStyle = 'rgba(255,244,214,.95)'
      g.beginPath()
      g.arc(1180 - k * 260, 520 - k * 90, 78, 0, 7)
      g.fill()
      for (const [base, high, color] of [[760, 190, '#5d6f93'], [840, 250, '#3b4f70'], [930, 160, '#26384f']] as const) {
        g.fillStyle = color
        g.beginPath()
        g.moveTo(0, 1200)
        for (let x = 0; x <= 1800; x += 6) g.lineTo(x, base - high * (Math.sin(x / 310 + base + k) * 0.5 + Math.sin(x / 131 + base * 2) * 0.18 + 0.4))
        g.lineTo(1800, 1200)
        g.fill()
      }
      const sea = g.createLinearGradient(0, 930, 0, 1200)
      sea.addColorStop(0, '#35618a')
      sea.addColorStop(1, '#173552')
      g.fillStyle = sea
      g.fillRect(0, 960, 1800, 240)
      return c.toDataURL('image/jpeg', 0.92).split(',')[1]!
    }))
    for (const [i, a] of art.entries()) await writeFile(join(trip, `${w.photo}_0${i + 1}.jpg`), Buffer.from(a, 'base64'))
    execFileSync(join('vendor', 'ffmpeg', `${process.platform}-${process.arch}`, 'ffmpeg'), ['-loglevel', 'error', '-loop', '1', '-framerate', '30', '-i', join(trip, `${w.photo}_02.jpg`), '-f', 'lavfi', '-i', 'sine=220:r=48000', '-t', '42', '-vf', 'scale=1920:1280,crop=1920:1080', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ac', '2', join(trip, w.movie)])
    for (const [i, n] of [w.cost, w.plan, w.memo, w.movie, ...w.days, w.archive, ...art.map((_, k) => `${w.photo}_0${k + 1}.jpg`)].entries()) { const t = new Date(2026, 4, 3 + (i % 5), 9 + i, 7 * i); await utimes(join(trip, n), t, t) }
    for (const [name, m, color] of [[w.home, home, 0], [w.office, office, 1]] as const) {
      const r = await page.evaluate((i) => window.nas.connect(i), { name, protocol: 'http' as const, host: m.host, port: m.port, account: m.account, password: m.password, save: false, useOtp: false, remember: false, color })
      if (!r.ok) throw new Error(r.message)
    }
    const state = () => page.evaluate(() => window.nas.state())
    while ((await state()).connections.some((c) => c.index.state !== 'ready')) await page.waitForTimeout(100)
    const [a, b] = (await state()).connections
    await page.evaluate((favorites) => window.nas.setSettings({ favorites }), [{ conn: a!.id, path: `/${w.shares[0]}/${w.trip}` }, { conn: b!.id, path: `/${w.project}` }])
    const shot = async (n: string, clip?: Box) => { await page.mouse.move(1270, 120); await page.waitForTimeout(300); await page.screenshot({ path: join(out, `${n}-${lang}.png`), ...(clip ? { clip } : {}) }) }
    /** 여러 요소를 모두 감싸는 자리 */
    const around = async (selectors: string[], pad = 8): Promise<Box> => {
      const all = await Promise.all(selectors.map(async (x) => (await page.locator(x.split('@')[0]!).first().boundingBox())!))
      const [x, y] = [Math.max(0, Math.min(...all.map((b) => b.x)) - pad), Math.max(0, Math.min(...all.map((b) => b.y)) - pad)]
      return { x, y, width: Math.min(1280, Math.max(...all.map((b) => b.x + b.width)) + pad) - x, height: Math.min(800, Math.max(...all.map((b) => b.y + b.height)) + pad) - y }
    }
    /** 요소의 왼쪽 위에 1부터 번호를 붙여 찍고 번호를 지운다. 도움말의 설명이 이 순서를 따른다 */
    const numbered = async (n: string, selectors: string[], clip?: Box) => {
      for (const x of selectors.map((y) => y.split('@')[0]!)) if ((await page.locator(x).count()) < 1) throw new Error(`도움말 그림에 없는 요소: ${x}`)
      await page.evaluate((list) => {
        for (const [i, x] of list.entries()) {
          // '선택자@40'은 번호를 오른쪽으로 40px 옮긴다. 겹친 요소를 따로 가리킬 때 쓴다
          const [q, dx = '0'] = x.split('@')
          const b = document.querySelector(q!)!.getBoundingClientRect()
          const r = { left: b.left + Number(dx), top: b.top }
          const e = Object.assign(document.createElement('b'), { className: 'shot-no', textContent: String(i + 1) })
          Object.assign(e.style, { position: 'fixed', zIndex: '99', left: `${Math.max(2, r.left - 5)}px`, top: `${Math.max(2, r.top - 5)}px`, width: '17px', height: '17px', display: 'grid', placeItems: 'center', borderRadius: '50%', background: '#c2255c', color: '#fff', font: '700 10px sans-serif', boxShadow: '0 0 0 1.5px #fff' })
          document.body.append(e)
        }
      }, selectors)
      await shot(n, clip)
      await page.evaluate(() => document.querySelectorAll('.shot-no').forEach((e) => e.remove()))
    }
    const row = (n: string) => page.getByRole('row').filter({ hasText: n })
    const favorite = async (n: string) => {
      const item = page.getByRole('menuitem', { name: n })
      // 설정이 화면에 닿기 전에 연 메뉴에는 항목이 없으므로 다시 연다
      let last = ''
      for (let i = 0; i < 20; i++) {
        await page.locator('.starlist').click()
        await page.locator('.menu').waitFor() // 자리를 잡기 전에는 숨겨져 있다
        last = await page.locator('.menu').innerText()
        if (await item.isVisible()) return item.click()
        await page.keyboard.press('Escape')
        await page.locator('.menu').waitFor({ state: 'detached' })
      }
      throw new Error(`즐겨찾기에 없습니다: ${n}, 메뉴: ${last}`)
    }
    await favorite(w.project)
    await row(w.report).waitFor()
    await favorite(w.trip)
    await row(`${w.photo}_01.jpg`).click()
    await page.locator('.thumb img').waitFor()
    await shot('main')
    await numbered('screen', ['.tab.on', '.address', '.side', '.commands', '.scroll', '.info', 'footer', 'footer>button'])
    const bar = (n: number) => `.address>button:nth-of-type(${n})`
    const left = [bar(1), bar(2), bar(3), bar(4), bar(5), bar(6), '.crumbs>button', '.crumbs .star', '.crumbs .star+.copypath']
    await numbered('address', left, { ...(await around(left)), x: 0 })
    const right = ['.search .go', '.search input@40', '.search select', bar(7), bar(8), bar(9)]
    await numbered('address2', right, await around(right))
    const tools = [...Array.from({ length: 7 }, (_, i) => `.commands>button:nth-of-type(${i + 1})`), ...[1, 2, 3, 4].map((i) => `.commands .toggle:nth-of-type(${i})`), '.commands .seg button:nth-of-type(1)', '.commands .seg button:nth-of-type(2)']
    await numbered('commands', tools, await around(tools))
    const near = (b: Box, pad: [number, number, number, number]): Box => { const [x, y] = [Math.max(0, b.x - pad[3]), Math.max(0, b.y - pad[0])]; return { x, y, width: Math.min(1280, b.x + b.width + pad[1]) - x, height: Math.min(800, b.y + b.height + pad[2]) - y } }
    await page.locator('.starlist').click()
    await shot('favorites', near((await page.locator('.menu').boundingBox())!, [50, 160, 16, 180]))
    await page.keyboard.press('Escape')
    await row(`${w.photo}_02.jpg`).click({ button: 'right', position: { x: 120, y: 12 } })
    await shot('menu', near((await page.locator('.menu').boundingBox())!, [60, 60, 16, 130]))
    await page.keyboard.press('Escape')
    await page.locator('.side .new').click()
    await page.locator('dialog').waitFor()
    await page.locator('dialog input[autocomplete]').nth(0).fill(w.home)
    await page.locator('dialog input[autocomplete]').nth(1).fill('mynas.synology.me')
    await page.locator('dialog input[autocomplete]').nth(2).fill('jeju')
    await shot('connect', near((await page.locator('dialog').boundingBox())!, [16, 16, 16, 16]))
    // 클라우드 > Google Drive. 비밀키 칸까지 보인다
    await page.locator('dialog input[name=kind]').nth(1).check()
    await page.locator('dialog input[name=cloud]').nth(1).check()
    await page.locator('dialog input[autocomplete]').nth(1).fill('123456789012-abcdefghijklmnop.apps.googleusercontent.com')
    await page.locator('dialog input[type=password]').fill('GOCSPX-example')
    await shot('cloud', near((await page.locator('dialog').boundingBox())!, [16, 16, 16, 16]))
    await page.keyboard.press('Escape')
    // 받은 것과 올린 것이 하나씩 있는 전송 목록
    await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [f] })) as typeof dialog.showOpenDialog }, join(trip, w.memo))
    const [movie, photo] = [`/${w.shares[0]}/${w.trip}/${w.movie}`, `/${w.shares[0]}/${w.trip}/${w.photo}_01.jpg`]
    const sizes = { [movie]: statSync(join(trip, w.movie)).size, [photo]: statSync(join(trip, `${w.photo}_01.jpg`)).size }
    await page.evaluate(async ({ conn, a, b, name, sizes }) => {
      await window.nas.setSettings({ downloadFolder: '' })
      for (const p of [a, b]) { const s = await window.nas.pickDownload(conn, [{ path: p, name: p.slice(p.lastIndexOf('/') + 1), isDir: false, size: sizes[p]!, mtime: 0 }]); if (s) await window.nas.download(s.token, 'keep') }
      const u = await window.nas.pickUpload(false)
      if (u) await window.nas.upload(u.token, conn, name, 'overwrite')
    }, { conn: a!.id, a: movie, b: photo, name: `/${w.shares[1]}`, sizes })
    while ((await state()).jobs.some((j) => j.status !== 'done')) { if ((await state()).jobs.some((j) => j.status === 'error')) throw new Error('전송 실패'); await page.waitForTimeout(100) }
    await page.locator('.app>footer>button').click()
    await page.locator('.transfers li').nth(2).waitFor()
    await page.locator('.notice').waitFor({ state: 'detached' })
    await shot('transfers', near((await page.locator('.transfers').boundingBox())!, [12, 16, 62, 12]))
    await page.locator('.app>footer>button').click()
    await row(`${w.photo}_01.jpg`).click()
    await page.locator('.search select').selectOption('all')
    await page.locator('.search input').fill(w.word)
    await page.locator('.search input').press('Enter')
    await page.locator('.found').nth(2).waitFor()
    await shot('search')
    await page.locator('.search input').fill('')
    await page.locator('.search select').selectOption('nas')
    await row(`${w.photo}_01.jpg`).dblclick()
    await page.locator('.picture img').waitFor()
    await shot('viewer')
    await page.keyboard.press('Escape')
    await row(w.archive).click()
    await page.locator('.info .archive li').nth(2).waitFor()
    await shot('archive')
    // 두 칸: 왼쪽은 집 NAS의 여행 폴더, 오른쪽은 사무실 NAS의 프로젝트 폴더
    await page.locator('.commands .toggle').nth(2).click()
    await page.locator('.pane').nth(1).locator('.pane-head').click()
    await favorite(w.project)
    await row(w.report).waitFor()
    await row(w.report).click()
    await page.locator('.pane').nth(0).locator('.pane-head').click()
    await row(`${w.photo}_01.jpg`).click()
    await page.locator('.thumb img').waitFor()
    await shot('split')
    await page.locator('.commands .toggle').nth(2).click()
    await page.locator('.pane-head').waitFor({ state: 'detached' })
    await page.evaluate(() => window.nas.setSettings({ skin: 'mac', mode: 'dark' }))
    await page.locator('.app.mac-dark').waitFor()
    await page.getByRole('button', { name: w.tile, exact: true }).click()
    await page.locator('[role=row],.tile').filter({ hasText: w.movie }).first().click()
    await page.locator('.info').getByText('H.264').waitFor()
    await page.locator('.thumb img').waitFor()
    await shot('mac-dark')
    await page.getByRole('button', { name: w.list, exact: true }).click()
    await page.evaluate(() => window.nas.setSettings({ skin: 'win', mode: 'light' }))
    await page.getByRole('button', { name: w.settings, exact: true }).click()
    await shot('settings')
  } finally {
    await app.close().catch(() => {})
    await Promise.all([home.stop(), office.stop()])
  }
}
