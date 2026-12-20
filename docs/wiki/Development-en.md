# Getting started

[한국어](Development-ko)

## Requirements

- Node.js 24 or later
- `openssl`, used to create test certificates
- Docker, to run the app tests on Linux

```bash
git clone https://github.com/zardkim/nas-drive.git
cd nas-drive
npm ci
npm start
```

`npm start` opens the app on a computer with a display. To try video playback, first get FFmpeg with `node scripts/ffmpeg.ts`.

## Commands

| Command | What it does |
|---|---|
| `npm run typecheck` | Type check |
| `npm test` | Unit tests |
| `npm run build` | Build `dist/` |
| `npm start` | Build and run |
| `scripts/e2e.sh [folder]` | Drive the built app (Docker). Saves screenshots if you give a folder |
| `npm run screenshots` | Retake the README screenshots (Docker) |
| `npm run probe` | Check against a real NAS |
| `scripts/wiki.sh` | Upload `docs/wiki` to the GitHub and Gitea wikis |

## Technology

Electron, TypeScript, React and Vite. The only npm packages used at runtime are React and TanStack Virtual. Node runs TypeScript directly, so tests and scripts need no build step.

## Text and languages

Korean sentences are the translation keys.

- Interface: wrap text, as in `t('{0}개 선택', n)`.
- Main process: errors are written in Korean, and `tr()` translates them before they reach the interface.
- English goes in `src/shared/en.ts`. With `'{0} item|{0} items'`, the form depends on whether the first value is 1.

`npm test` fails if an English text is missing or unused.

## Repositories

[Gitea](https://gitea.nurilab.pe.kr/nuricom/nas-drive) is the main repository. The same commits are pushed to GitHub for builds and releases. Design decisions and their reasons are in [PLAN.md](https://github.com/zardkim/nas-drive/blob/main/PLAN.md) (Korean).
