# NAS Drive

여러 Synology NAS를 탐색기처럼 쓰는 Windows·Mac 앱. 개발 중이며 아직 설치 파일은 없다.
계획과 결정 사항은 [PLAN.md](PLAN.md)에 있다.

## 개발

Node 24 이상이 필요하다.

```bash
npm ci
npm run typecheck
npm test          # 가짜 DSM으로 시험 (openssl 필요)
npm run probe     # 실제 NAS 확인
```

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
| `src/nas/` | NAS 연결 코드. 앱에서 그대로 쓴다 |
| `tests/mock-dsm.ts` | 공식 명세로 만든 가짜 DSM |
| `tools/probe.ts` | 실제 NAS 확인 도구 |
| `docker/builder/` | 설치 파일을 만드는 이미지 (Harbor `nasdrive/builder`) |
| `design/` | 화면 디자인 원본 |
