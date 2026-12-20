# NAS Drive

여러 Synology NAS를 탐색기처럼 쓰는 Windows·Mac 앱. 개발 중이다.
계획과 결정 사항은 [PLAN.md](PLAN.md)에 있다.

## 개발

Node 24 이상이 필요하다.

```bash
npm ci
npm run typecheck
npm test          # 가짜 DSM으로 시험 (openssl 필요)
npm run probe     # 실제 NAS 확인
npm start         # 앱 실행 (화면이 있는 컴퓨터에서)

npm run build && scripts/e2e.sh   # 앱을 가상 화면에서 조작해 시험 (Docker 필요)
scripts/dist.sh                   # release/ 에 Windows 설치 파일 만들기 (Docker 필요)
```

## 설치

- **Windows:** `release/nas-drive-<버전>-x64.exe`를 실행한다. 서명이 없어 경고가 나오면 "추가 정보 > 실행"을 누른다.
- **Mac:** dmg를 열어 응용 프로그램 폴더로 옮긴다. 개발자 인증서가 없어 처음에 열리지 않으면 터미널에서 한 번 실행한다.

```bash
xattr -cr "/Applications/NAS Drive.app"
```

## 업데이트와 릴리스

앱은 GitHub `zardkim/nas-drive`의 최신 릴리스를 확인한다. 저장소가 공개이고 아래 이름의 파일이 있어야 알림이 나온다.

| 파일 | 만드는 곳 |
|---|---|
| `nas-drive-<버전>-x64.exe` | `scripts/dist.sh`. 릴리스에 직접 첨부 |
| `nas-drive-<버전>-mac-x64.zip`, `-mac-arm64.zip` | GitHub Actions가 자동 첨부 |

릴리스 태그는 `v<버전>`이며 `package.json`의 버전과 같아야 한다.

**Gitea에서 내려받기:** 설치 파일은 [Gitea 릴리스](https://gitea.nurilab.pe.kr/nuricom/nas-drive/releases)에도 올린다 (로그인 필요). `scripts/release-gitea.sh "바뀐 점"`으로 만든다. 앱의 업데이트 알림은 GitHub 릴리스만 본다.

Mac 앱은 GitHub Actions의 "Mac 빌드"에서만 만든다. 직접 실행하면 릴리스 없이 시험 빌드를 받을 수 있다.

## 실제 NAS 확인 (`npm run probe`)

DSM 7 이상에서 로그인, OTP 생략, 파일 작업, 이어받기, 대용량 전송이 되는지 확인한다.

1. DSM에서 시험용 공유 폴더와, 그 폴더에만 읽기/쓰기 권한이 있는 계정을 만든다. File Station 사용 권한이 필요하다.
2. OTP 생략을 확인하려면 그 계정에 2단계 인증을 켠다.
3. 터미널에서 `npm run probe`를 실행하고 묻는 대로 입력한다.

지정한 폴더 안에 새 폴더를 만들어 그 안에서만 작업하고 지운다. 결과는 `probe-result.json`에 남으며 주소, 계정, 비밀번호는 적지 않는다.
시험이 끝나면 DSM의 신뢰할 수 있는 기기 목록에서 "NAS Drive 확인 도구"를 지워도 된다.

## 구조

| 경로 | 내용 |
|---|---|
| `src/nas/` | NAS 연결 코드 |
| `src/main/` | 앱 본체: 창, 연결 관리, 전송 목록, 저장 |
| `src/preload/` | 화면과 본체 사이의 통로 |
| `src/renderer/` | 화면 |
| `src/shared/` | 양쪽이 같이 쓰는 타입과 테마 값 |
| `tests/e2e/` | 실제 앱을 조작하는 시험 |
| `tests/mock-dsm.ts` | 공식 명세로 만든 가짜 DSM |
| `tools/probe.ts` | 실제 NAS 확인 도구 |
| `design/` | 화면 디자인 원본 |
