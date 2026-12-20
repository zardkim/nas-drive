// dist/ 를 만든다: main(ESM), preload(CJS, sandbox에서는 ESM을 못 쓴다), renderer, 아이콘
import { cp, rm } from 'node:fs/promises'
import { build, type BuildOptions } from 'esbuild'
import { build as vite } from 'vite'

await rm('dist', { recursive: true, force: true })
const common = { bundle: true, platform: 'node', target: 'node24', external: ['electron'], logLevel: 'warning' } satisfies BuildOptions
await Promise.all([
  build({ ...common, entryPoints: ['src/main/main.ts'], outfile: 'dist/main/main.mjs', format: 'esm' }),
  build({ ...common, entryPoints: ['src/preload/preload.ts'], outfile: 'dist/preload/preload.cjs', format: 'cjs' }),
  vite({ logLevel: 'warn' }),
])
await cp('build/icons', 'dist/icons', { recursive: true })
