// 재생할 때 쓰는 FFmpeg를 vendor/ffmpeg/<OS>-<CPU>/ 에 받는다. 버전과 해시를 고정한다.
//   node scripts/ffmpeg.ts win32-x64 darwin-x64 darwin-arm64   (적지 않으면 이 컴퓨터용)
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'

const FROM = 'https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1'
/** [압축 파일, 실행 파일, 라이선스] */
const HASH: Record<string, [string, string, string]> = {
  'win32-x64': ['8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77', '04e1307997530f9cf2fe35cba2ca7e8875ca91da02f89d6c7243df819c94ad00', '8ceb4b9ee5adedde47b31e975c1d90c73ad27b6b165a1dcd80c7c545eb65b903'],
  'darwin-x64': ['929b375c1182d956c51f7ac25e0b2b0411fb01f6f407aa15c9758efeb4242106', 'ebdddc936f61e14049a2d4b549a412b8a40deeff6540e58a9f2a2da9e6b18894', '2e1d16c72fd74e12063776371da757322f8b77589386532f4fd8634bde7de1af'],
  'darwin-arm64': ['8923876afa8db5585022d7860ec7e589af192f441c56793971276d450ed3bbfa', 'a90e3db6a3fd35f6074b013f948b1aa45b31c6375489d39e572bea3f18336584', 'cb48bf09a11f5fb576cddb0431c8f5ed0a60157a9ec942adffc13907cbe083f2'],
  'linux-x64': ['bfe8a8fc511530457b528c48d77b5737527b504a3797a9bc4866aeca69c2dffa', 'e7e7fb30477f717e6f55f9180a70386c62677ef8a4d4d1a5d948f4098aa3eb99', '8ceb4b9ee5adedde47b31e975c1d90c73ad27b6b165a1dcd80c7c545eb65b903'],
}
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
async function get(name: string, want: string): Promise<Buffer> {
  const r = await fetch(`${FROM}/${name}`)
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`)
  const b = Buffer.from(await r.arrayBuffer())
  if (sha(b) !== want) throw new Error(`${name}: 해시가 다릅니다`)
  return b
}
const list = process.argv.slice(2)
await Promise.all((list.length ? list : [`${process.platform}-${process.arch}`]).map(async (p) => {
  const h = HASH[p]
  if (!h) throw new Error(`${p}용은 없습니다`)
  const dir = join(import.meta.dirname, '..', 'vendor', 'ffmpeg', p)
  const file = join(dir, p.startsWith('win32') ? 'ffmpeg.exe' : 'ffmpeg')
  if (existsSync(file) && sha(await readFile(file)) === h[1]) return
  await mkdir(dir, { recursive: true })
  const [bin, license] = await Promise.all([get(`ffmpeg-${p}.gz`, h[0]).then((b) => gunzipSync(b)), get(`${p}.LICENSE`, h[2])])
  if (sha(bin) !== h[1]) throw new Error(`${p}: 해시가 다릅니다`)
  await writeFile(join(dir, 'LICENSE.txt'), license)
  await writeFile(join(dir, 'README.txt'), `FFmpeg 6.1.1 (https://ffmpeg.org)\n받은 곳: ${FROM}\n소스: https://ffmpeg.org/releases/ffmpeg-6.1.1.tar.xz\nNAS Drive와 별개의 프로그램이며 LICENSE.txt의 조건을 따릅니다.\n`)
  await writeFile(`${file}.tmp`, bin, { mode: 0o755 })
  await rename(`${file}.tmp`, file)
  console.log(`받음: ${p}`)
}))
