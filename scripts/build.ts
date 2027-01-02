// dist/ 를 만든다: main(ESM), preload(CJS, sandbox에서는 ESM을 못 쓴다), renderer, 아이콘
import { cp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { build, type BuildOptions } from 'esbuild'
import { build as vite } from 'vite'

await rm('dist', { recursive: true, force: true })
// 화면에 실제로 들어간 패키지의 라이선스를 모아 설정 > 정보에서 보여 준다
const used = new Set(['electron'])
const collect = { name: 'licenses', generateBundle(_o: unknown, bundle: Record<string, { type: string; moduleIds?: string[] }>) { for (const c of Object.values(bundle)) for (const id of c.moduleIds ?? []) { const m = /.*node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(id.replaceAll('\\', '/')); if (m) used.add(m[1]!) } } }
const common = { bundle: true, platform: 'node', target: 'node24', external: ['electron'], logLevel: 'warning' } satisfies BuildOptions
// 찾기 스레드는 글자로 main에 넣는다. app.asar 안의 파일로 스레드를 띄우지 않아도 된다
const finder = await build({ ...common, entryPoints: ['src/main/finder.ts'], format: 'cjs', write: false })
await Promise.all([
  build({ ...common, entryPoints: ['src/main/main.ts'], outfile: 'dist/main/main.mjs', format: 'esm', define: { FINDER_SOURCE: JSON.stringify(finder.outputFiles[0]!.text) } }),
  build({ ...common, entryPoints: ['src/preload/preload.ts'], outfile: 'dist/preload/preload.cjs', format: 'cjs' }),
  vite({ logLevel: 'warn', plugins: [collect] }),
])
await cp('build/icons', 'dist/icons', { recursive: true })
await writeFile('dist/licenses.json', JSON.stringify(await Promise.all([...used].sort().map(async (name) => {
  const dir = join('node_modules', name)
  const p = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8')) as { version: string; license: string }
  return { name: name === 'electron' ? 'Electron' : name, version: p.version, license: p.license, text: await readFile(join(dir, 'LICENSE'), 'utf8') } // 파일이 없으면 빌드를 멈춘다
}))))
