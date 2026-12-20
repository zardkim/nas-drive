// 재생할 때 쓰는 FFmpeg를 vendor/ffmpeg/<OS>-<CPU>/ 에 받는다.
//   node scripts/ffmpeg.ts win32-x64 darwin-x64 darwin-arm64   (적지 않으면 이 컴퓨터용)
// 공식 소스에서 직접 빌드해(scripts/build-ffmpeg.sh, .github/workflows/ffmpeg.yml) 이 저장소의
// 사전 릴리스에 올린 것을 받는다. 압축 파일의 해시를 고정하고, 압축은 OS에 들어 있는 tar로 푼다.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FFMPEG } from '../src/shared/ffmpeg.ts'

const TAG = `ffmpeg-${FFMPEG}-3`
const FROM = `https://github.com/zardkim/nas-drive/releases/download/${TAG}`
/** ffmpeg-<대상>.tar.gz의 해시 */
const HASH: Record<string, string> = {
  'win32-x64': 'ad3e906d470ac2808d7a7d4947395afe20ec07aac5f45818cb74233f48f1b354',
  'darwin-x64': '03d11051b2ffbd7e03fdac337c6fd0b4f878ab349ac98e6b50b95889427bab0f',
  'darwin-arm64': 'df1902b7d809f23646869588186cc5e5e97be0687ed3d3dc77ef32dc8d715aee',
  'linux-x64': '954655ac09f3f8d0ee69b12af6fd02d55eab27b75b893ae74d8946d685809e17',
}
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')

const list = process.argv.slice(2)
await Promise.all((list.length ? list : [`${process.platform}-${process.arch}`]).map(async (p) => {
  const want = HASH[p]
  if (!want) throw new Error(`${p}용은 없습니다`)
  const dir = join(import.meta.dirname, '..', 'vendor', 'ffmpeg', p)
  const name = p.startsWith('win32') ? 'ffmpeg.exe' : 'ffmpeg'
  // 받은 압축 파일의 해시를 적어 두고, 같으면 다시 받지 않는다
  if (existsSync(join(dir, name)) && (await readFile(join(dir, 'SOURCE.sha256'), 'utf8').catch(() => '')).trim() === want) return
  const r = await fetch(`${FROM}/ffmpeg-${p}.tar.gz`)
  if (!r.ok) throw new Error(`ffmpeg-${p}.tar.gz: HTTP ${r.status}`)
  const b = Buffer.from(await r.arrayBuffer())
  if (sha(b) !== want) throw new Error(`ffmpeg-${p}.tar.gz: 해시가 다릅니다`)
  const work = await mkdtemp(join(tmpdir(), 'ffmpeg-'))
  try {
    await writeFile(join(work, 'a.tar.gz'), b)
    execFileSync('tar', ['-xzf', 'a.tar.gz'], { cwd: work }) // Git Bash의 GNU tar는 C:\ 경로를 원격 주소로 읽는다
    // 라이선스와 출처가 없으면 넣지 않는다
    for (const f of [name, 'LICENSE.txt', 'README.txt']) if (!existsSync(join(work, f))) throw new Error(`ffmpeg-${p}.tar.gz에 ${f}이(가) 없습니다`)
    await rm(dir, { recursive: true, force: true })
    await mkdir(join(dir, '..'), { recursive: true })
    await rm(join(work, 'a.tar.gz'))
    await writeFile(join(work, 'SOURCE.sha256'), `${want}\n`)
    await rename(work, dir).catch(async () => { await mkdir(dir); for (const f of [name, 'LICENSE.txt', 'README.txt', 'SOURCE.sha256']) await writeFile(join(dir, f), await readFile(join(work, f)), { mode: 0o755 }) })
    console.log(`받음: ${p}`)
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}))
