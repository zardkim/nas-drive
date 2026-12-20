// 앱과 트레이 아이콘을 그린다. 결과(build/)를 커밋하므로 모양을 바꿀 때만 실행한다.
//   CHROME=<크로뮴 실행 파일> node scripts/icons.ts
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'

const box = (y: number, fill: string, dot: string) => `<rect x="5" y="${y}" width="22" height="9" rx="2.5" fill="${fill}"/><circle cx="9.500" cy="${y + 4.5}" r="1.4" fill="${dot}"/><path d="M14 ${y + 4.5}h9" stroke="${dot}" stroke-width="1.8" stroke-linecap="round"/>`
const app = `<rect x="1" y="1" width="30" height="30" rx="7" fill="#005fb8"/>${box(6, '#fff', '#005fb8')}${box(17, '#bfe0fb', '#005fb8')}`
const glyph = (c: string) => `<g fill="none" stroke="${c}" stroke-width="3" stroke-linejoin="round"><rect x="3" y="4" width="26" height="10.500" rx="3"/><rect x="3" y="17.500" width="26" height="10.500" rx="3"/></g><circle cx="9" cy="9.250" r="1.800" fill="${c}"/><circle cx="9" cy="22.750" r="1.800" fill="${c}"/>`
const browser = await chromium.launch({ executablePath: process.env.CHROME })
const page = await browser.newPage()
async function draw(svg: string, size: number): Promise<Buffer> {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>body{margin:0}svg{display:block}</style><svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32">${svg}</svg>`)
  return page.screenshot({ omitBackground: true })
}
await mkdir('build/icons', { recursive: true })
await writeFile('build/icon.png', await draw(app, 1024))
await writeFile('build/icons/icon.png', await draw(app, 256))
for (const [name, svg, s] of [['tray', app, 16], ['trayTemplate', glyph('#000'), 18]] as const) {
  await writeFile(`build/icons/${name}.png`, await draw(svg, s))
  await writeFile(`build/icons/${name}@2x.png`, await draw(svg, s * 2))
}
// ICO: PNG를 그대로 담는다
const sizes = [16, 24, 32, 48, 64, 128, 256]
const pngs: Buffer[] = []
for (const s of sizes) pngs.push(await draw(app, s))
const head = Buffer.alloc(6 + 16 * sizes.length)
head.writeUInt16LE(1, 2)
head.writeUInt16LE(sizes.length, 4)
let at = head.length
sizes.forEach((s, i) => {
  const o = 6 + 16 * i
  head.writeUInt8(s % 256, o)
  head.writeUInt8(s % 256, o + 1)
  head.writeUInt16LE(1, o + 4)
  head.writeUInt16LE(32, o + 6)
  head.writeUInt32LE(pngs[i]!.length, o + 8)
  head.writeUInt32LE(at, o + 12)
  at += pngs[i]!.length
})
await writeFile('build/icon.ico', Buffer.concat([head, ...pngs]))
await browser.close()
