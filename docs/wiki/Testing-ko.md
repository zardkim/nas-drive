# 시험

[English](Testing-en)

| 시험 | 어디서 | 확인하는 것 |
|---|---|---|
| `npm test` | 모든 OS | 가짜 DSM으로 로그인, 파일 작업, 전송, 검색, 번역 |
| `tests/e2e/app.ts` | Linux(Docker), Windows, Mac | 빌드한 앱을 실제로 눌러 가며 주요 기능 |
| `tests/e2e/win-install.ts` | GitHub의 Windows | 설치, 실행, 자동 시작, 업데이트 교체, 제거 |
| `tests/e2e/mac-update.ts` | GitHub의 Mac | 업데이트 교체와 서명 |
| `npm run probe` | 실제 NAS | 가짜 DSM으로 알 수 없는 것 |

`win-install.ts`는 컴퓨터에 앱을 설치하고 지우므로 GitHub Actions에서만 실행됩니다.

## 가짜 DSM

`tests/mock-dsm.ts`는 공식 명세대로 만든 작은 서버입니다. 임시 폴더를 공유 폴더로 보여 주고, 파일을 막는 프록시 같은 특이한 환경도 흉내 냅니다. 실제 DSM과 똑같이 동작한다는 증거는 아닙니다.

`tests/mock-graph.ts`는 Microsoft 로그인(OAuth, PKCE)과 OneDrive의 Graph 파일 API를 흉내 냅니다. 나눠 올리기, 토큰 만료와 교체, 일부 받기를 시험합니다. `tests/mock-clouds.ts`는 Dropbox, Google Drive, Box를 메모리 안의 폴더로 흉내 내고, 세 서비스를 같은 시나리오로 시험합니다. 실제 계정으로 로그인하는 것은 직접 확인해야 합니다.

## 앱 조작 시험

```bash
npm run build
scripts/e2e.sh /tmp/shots
SIZE=1024x700 scripts/e2e.sh   # GitHub의 Mac처럼 작은 화면
```

네트워크가 없는 컨테이너에서 돌기 때문에 밖으로 나가는 통신이 없습니다.

## 실제 NAS 확인

1. DSM에서 시험용 공유 폴더와, 그 폴더에만 읽기/쓰기 권한이 있는 계정을 만듭니다. File Station 사용 권한이 필요합니다.
2. OTP를 확인하려면 그 계정에 2단계 인증을 켭니다.
3. `npm run probe`를 실행하고 묻는 대로 입력합니다.

지정한 폴더 안에 새 폴더를 만들어 그 안에서만 작업하고 지웁니다. 결과는 `probe-result.json`에 남으며 주소, 계정, 비밀번호는 적지 않습니다. 끝나면 DSM의 신뢰할 수 있는 기기 목록에서 "NAS Drive 확인 도구"를 지워도 됩니다.
