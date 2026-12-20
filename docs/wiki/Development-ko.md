# 개발 시작하기

[English](Development-en)

## 준비

- Node.js 24 이상
- 시험용 인증서를 만드는 `openssl`
- 앱 조작 시험을 Linux에서 돌리려면 Docker

```bash
git clone https://github.com/zardkim/nas-drive.git
cd nas-drive
npm ci
npm start
```

화면이 있는 컴퓨터에서 `npm start`를 실행하면 앱이 열립니다. 영상 재생까지 확인하려면 먼저 `node scripts/ffmpeg.ts`로 FFmpeg를 받습니다.

## 명령

| 명령 | 하는 일 |
|---|---|
| `npm run typecheck` | 타입 검사 |
| `npm test` | 단위 시험 |
| `npm run build` | `dist/` 만들기 |
| `npm start` | 빌드하고 실행 |
| `scripts/e2e.sh [폴더]` | 빌드한 앱을 조작해 시험 (Docker). 폴더를 주면 화면을 저장 |
| `npm run screenshots` | README의 화면을 다시 찍기 (Docker) |
| `npm run probe` | 실제 NAS에서 확인 |
| `scripts/wiki.sh` | `docs/wiki`를 GitHub와 Gitea 위키에 올리기 |

## 기술

Electron, TypeScript, React, Vite. 실행할 때 쓰는 npm 패키지는 React와 TanStack Virtual뿐입니다. Node가 TypeScript를 바로 실행하므로 시험과 스크립트는 따로 빌드하지 않습니다.

## 문구와 언어

한국어 문장이 그대로 번역의 열쇠입니다.

- 화면: `t('{0}개 선택', n)`처럼 감쌉니다.
- 메인 프로세스: 오류를 한국어로 만들면 화면으로 보내기 전에 `tr()`이 바꿉니다.
- 영어는 `src/shared/en.ts`에 적습니다. `'{0} item|{0} items'`처럼 쓰면 첫 값이 1인지로 고릅니다.

영어가 빠지거나 남으면 `npm test`가 실패합니다.

## 저장소

정본은 [Gitea](https://gitea.nurilab.pe.kr/nuricom/nas-drive)입니다. GitHub에는 빌드와 배포를 위해 같은 커밋을 올립니다. 설계와 결정의 이유는 저장소의 [PLAN.md](https://github.com/zardkim/nas-drive/blob/main/PLAN.md)에 있습니다.
