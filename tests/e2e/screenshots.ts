// README와 위키에 쓰는 화면을 찍는다. 자료는 모두 지어낸 것이다. 실행: npm run screenshots (docs/images에 저장)
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { startMock } from '../mock-dsm.ts'

const out = process.env.SHOTS!
const WORDS = {
  ko: { home: '집 NAS', office: '사무실 NAS', trip: '2026 제주 여행', days: ['1일차 성산', '2일차 협재', '3일차 한라산'], photo: '성산일출봉', cost: '여행 경비.xlsx', plan: '제주 일정표.docx', memo: '준비물.txt', movie: '협재 해변.mp4', shares: ['사진', '영상', '음악'], work: ['계약서', '견적서', '회의록'], word: '제주', all: '모든 NAS에서 찾기', report: '제주 출장 보고서.docx', project: '프로젝트', settings: '설정', about: '정보', tile: '타일', list: '자세히' },
  en: { home: 'Home NAS', office: 'Office NAS', trip: '2026 Jeju trip', days: ['Day 1 Seongsan', 'Day 2 Hyeopjae', 'Day 3 Hallasan'], photo: 'Sunrise Peak', cost: 'Trip budget.xlsx', plan: 'Jeju itinerary.docx', memo: 'Packing list.txt', movie: 'Hyeopjae beach.mp4', shares: ['Photos', 'Videos', 'Music'], work: ['Contracts', 'Quotes', 'Meeting notes'], word: 'Jeju', all: 'Search all NAS', report: 'Jeju business trip report.docx', project: 'Projects', settings: 'Settings', about: 'About', tile: 'Tiles', list: 'Details' },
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
    for (const [i, n] of [w.cost, w.plan, w.memo, w.movie, ...w.days, ...art.map((_, k) => `${w.photo}_0${k + 1}.jpg`)].entries()) { const t = new Date(2026, 4, 3 + (i % 5), 9 + i, 7 * i); await utimes(join(trip, n), t, t) }
    for (const [name, m, color] of [[w.home, home, 0], [w.office, office, 1]] as const) {
      const r = await page.evaluate((i) => window.nas.connect(i), { name, protocol: 'http' as const, host: m.host, port: m.port, account: m.account, password: m.password, save: false, useOtp: false, remember: false, color })
      if (!r.ok) throw new Error(r.message)
    }
    const state = () => page.evaluate(() => window.nas.state())
    while ((await state()).connections.some((c) => c.index.state !== 'ready')) await page.waitForTimeout(100)
    const [a, b] = (await state()).connections
    await page.evaluate((favorites) => window.nas.setSettings({ favorites }), [{ conn: a!.id, path: `/${w.shares[0]}/${w.trip}` }, { conn: b!.id, path: `/${w.project}` }])
    const shot = async (n: string) => { await page.mouse.move(1270, 120); await page.waitForTimeout(300); await page.screenshot({ path: join(out, `${n}-${lang}.png`) }) }
    const row = (n: string) => page.getByRole('row').filter({ hasText: n })
    const favorite = async (n: string) => {
      const item = page.getByRole('menuitem', { name: n })
      // 설정이 화면에 닿기 전에 연 메뉴에는 항목이 없으므로 다시 연다
      for (let i = 0; i < 20; i++) {
        await page.locator('.starlist').click()
        if (await item.isVisible()) return item.click()
        await page.keyboard.press('Escape')
        await page.waitForTimeout(100)
      }
      throw new Error(`즐겨찾기에 없습니다: ${n}`)
    }
    await favorite(w.project)
    await row(w.report).waitFor()
    await favorite(w.trip)
    await row(`${w.photo}_01.jpg`).click()
    await page.locator('.thumb img').waitFor()
    await shot('main')
    await page.locator('.search select').selectOption('all')
    await page.locator('.search input').fill(w.word)
    await page.locator('.found').nth(2).waitFor()
    await shot('search')
    await page.locator('.search input').fill('')
    await page.locator('.search select').selectOption('nas')
    await row(`${w.photo}_01.jpg`).dblclick()
    await page.locator('.picture img').waitFor()
    await shot('viewer')
    await page.keyboard.press('Escape')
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
