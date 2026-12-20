# NAS Drive 개발 계획서

- 작성일: 2026-12-20
- 상태: 방향 확정 (결정 내용은 9장)
- 참조: [PIXEL LOG, "시놀로지 NAS를 윈도우 탐색기처럼 쓰는 앱을 만들었습니다"](https://pixelcomputer.duckdns.org/2026/12/09/23/network-nas/%EC%8B%9C%EB%86%80%EB%A1%9C%EC%A7%80-nas%EB%A5%BC-%EC%9C%88%EB%8F%84%EC%9A%B0-%ED%83%90%EC%83%89%EA%B8%B0%EC%B2%98%EB%9F%BC-%EC%93%B0%EB%8A%94-%EC%95%B1%EC%9D%84-%EB%A7%8C%EB%93%A4%EC%97%88%EC%8A%B5/)

## 1. 결론

| 항목 | 권장안 |
|---|---|
| 앱 형태 | 자체 탐색기 화면을 가진 데스크톱 앱 (드라이브 문자로 마운트하지 않음) |
| 기술 | Electron + TypeScript, 화면은 React + Vite |
| NAS 연결 | Synology DSM 7 이상 (File Station API). 다른 NAS는 나중에 추가 |
| 테마 | Windows 11 스타일, Mac 스타일. 각각 라이트와 다크, 시스템 설정 따르기 |
| 여러 대 연결 | 연결마다 독립 세션. 왼쪽 트리에 NAS를 나란히 표시하고 탭으로 이동 |
| 대상 OS | Windows 10/11 x64, macOS (Intel, Apple Silicon) |
| 첫 작업 | 실제 NAS로 불확실한 점 5가지를 확인 (7장 0단계) |

## 2. 목표와 범위

**목표:** 브라우저로 DSM에 들어가지 않고, 여러 NAS의 파일을 하나의 탐색기 창에서 다룬다.

### 참조 앱과 비교

| 기능 | 참조 앱 | NAS Drive |
|---|---|---|
| 지원 OS | Windows | Windows, macOS |
| NAS 연결 | 로그인 화면에서 1대 | **여러 대 동시 연결** |
| 지원 NAS | Synology (DS918+ / DSM 7.3.2 기준) | Synology DSM 7 이상. 다른 NAS는 나중에 추가 |
| 테마 | 글에 언급 없음 | Windows 11, Mac 스타일과 라이트, 다크 |
| 폴더 트리, 주소줄, 검색, 정보 표시 | 있음 | 있음 |
| 타일 / 자세히 보기 | 있음 | 있음 |
| 우클릭 메뉴 (열기, 다운로드, 복사, 잘라내기, 이름 변경, 삭제, 새 폴더, 업로드, 붙여넣기) | 있음 | 있음 |
| 텍스트 편집 후 저장 | UTF-8 | UTF-8 (v1) |
| Word, Excel 편집 | 내려받아 편집 후 직접 "수정본 올리기" | 열면 저장을 감지해 **업로드 여부를 물음** (v1) |
| OTP 로그인 | 시작할 때마다 OTP 입력 | 이 기기 기억으로 생략 (0단계 확인 필요) |
| 트레이로 보내기 | 있음 | 있음 (Mac은 메뉴 막대) |
| 전송 목록, 진행률, 취소 | 글에 언급 없음 | 있음 |
| NAS 사이 복사 | 해당 없음 | 있음 (v1) |
| QuickConnect | 미지원 (0.0.6에서 지원) | 미지원 |

### 이번 범위에서 제외

- 드라이브 문자나 Finder 볼륨으로 마운트
- 오프라인 동기화
- Synology가 아닌 NAS와 DSM 6 이하 (다른 NAS는 나중에 추가)
- SMB 직접 연결
- 모바일 앱

## 3. 구현 방식 선택

### 앱 형태

| 방식 | 판단 |
|---|---|
| **자체 탐색기 앱 + NAS API** | **채택.** 추가 드라이버가 필요 없고 두 OS에서 같은 화면을 쓴다. OTP와 서버 쪽 복사도 활용할 수 있다 |
| 드라이브 마운트 (rclone 등) | 제외. Windows는 WinFsp, Mac은 macFUSE나 FUSE-T를 따로 설치해야 하고 Mac 쪽은 문제 보고가 많다 |
| SMB 네트워크 드라이브 | OS 기본 기능이라 앱으로 만들 이유가 적다. Node용 SMB 라이브러리도 0.x 단계이거나 갱신이 멈췄다 |
| Synology Drive Client | 동기화 도구라 목적이 다르고 Synology 전용이다 |

### 기술

| 후보 | 장점 | 단점 |
|---|---|---|
| **Electron (채택)** | `muzplayer-windows`에서 트레이, 인증서 승인 화면, Linux에서 Windows·Mac 빌드, 앱 내 업데이트를 이미 해결했다. 두 OS의 화면 엔진이 같다 | 설치 용량과 메모리 사용이 크다 |
| Tauri 2 | 용량이 작다. 트레이와 업데이트 기능도 있다 | 이 서버에 Rust 환경이 없다. OS마다 화면 엔진이 달라 양쪽 검증이 필요하다. 기존 코드를 재사용할 수 없다 |
| Windows WebView 앱 (참조 앱 방식) | 가볍다 | Mac용을 따로 만들어야 한다 |

설치 용량이 가장 중요하다면 Tauri가 맞다. 이 프로젝트에서는 검증된 코드를 재사용하는 이점이 더 크다.

## 4. 구조

```
┌─ 화면 (React, sandbox) ───────────────────────────────┐
│  NAS 트리 │ 탭·주소줄·파일 목록 │ 정보 │ 전송 목록    │
└──────────────────────┬────────────────────────────────┘
                       │ preload: 정해진 명령만 허용 (IPC)
┌─ 메인 프로세스 ──────┴────────────────────────────────┐
│  ConnectionManager   연결별 세션, 재로그인, 인증서     │
│  JobQueue            업로드, 다운로드, 복사, 삭제      │
│  CredentialStore     OS 보안 저장소로 암호화           │
│  NasProvider (공통 인터페이스)                         │
│    ├ SynologyProvider   File Station API               │
│    └ WebDavProvider     나중에                         │
└──────┬──────────────────┬──────────────────┬──────────┘
     NAS A              NAS B              NAS C
```

- **NAS 통신은 전부 메인 프로세스에서 한다.** 화면에는 비밀번호와 세션 ID를 넘기지 않으며 CORS 문제도 없다.
- **HTTP는 Node `https`를 쓴다.** Synology 업로드에는 `Content-Length`가 필요한데 Electron `net`은 이 헤더를 직접 지정할 수 없다. 인증서 지문 확인은 연결마다 직접 구현한다. `muzplayer-windows`의 확인 코드는 Electron 세션용이라 그대로는 적용되지 않고, 승인 화면과 저장 방식만 참고한다.
- **세션은 쿠키가 아니라 `_sid` 값으로 보낸다.** 같은 NAS에 계정 2개로 연결해도 섞이지 않는다.
- **`NasProvider` 뒤로 NAS 차이를 숨긴다.** 새 NAS 종류를 추가해도 화면은 바꾸지 않는다.
- **`capabilities`로 기능 차이를 표시한다.** 예를 들어 썸네일이나 검색이 없는 NAS에서는 해당 메뉴를 숨긴다.

```ts
interface NasProvider {
  capabilities: { thumbnail: boolean; search: boolean; serverCopy: boolean }
  connect(): Promise<void>
  list(path: string, page: Page, sort: Sort): Promise<FileList>
  stat(path: string): Promise<FileItem>
  mkdir(parent: string, name: string): Promise<void>
  rename(path: string, name: string): Promise<void>
  remove(paths: string[], job: Job): Promise<void>
  copyMove(paths: string[], dest: string, move: boolean, job: Job): Promise<void>
  download(path: string, job: Job): Promise<Readable>
  upload(dest: string, name: string, body: Readable, size: number, job: Job): Promise<void>
  thumbnail?(path: string): Promise<Buffer>
  search?(path: string, query: string): AsyncIterable<FileItem>
}
```

### 여러 NAS 처리

- 파일 위치는 항상 `연결 ID + 경로`로 다룬다. 두 NAS에 같은 경로가 있어도 섞이지 않는다.
- 한 NAS가 꺼지거나 세션이 끝나도 다른 NAS의 작업은 계속된다.
- 세션이 만료되면 저장된 정보로 다시 로그인한다. OTP가 필요하면 그 NAS만 입력창을 띄운다.
- **같은 NAS 안의 복사와 이동**은 NAS가 직접 처리하므로 PC를 거치지 않는다.
- **NAS 사이의 복사**는 PC가 내려받으면서 동시에 올린다. 속도는 PC의 네트워크에 좌우된다.
- **NAS 사이의 이동**은 복사한 파일의 크기를 확인한 뒤에만 원본을 지운다.

## 5. Synology API 대응

| 기능 | API | 참고 |
|---|---|---|
| 지원 API와 버전 확인 | `SYNO.API.Info` | 연결할 때 먼저 조회해 버전을 정한다 |
| 로그인 | `SYNO.API.Auth` | `format=sid`로 연결별 세션 유지. 문서상 기본 만료는 7일 |
| 공유 폴더, 목록 | `SYNO.FileStation.List` | 나눠 불러오기, 정렬 |
| 새 폴더, 이름 변경 | `CreateFolder`, `Rename` | |
| 복사, 이동, 삭제 | `CopyMove`, `Delete` | 백그라운드 작업. `taskid`로 진행률 조회 |
| 업로드 | `Upload` | 한 번에 보내는 multipart. 크기를 미리 알아야 한다 |
| 다운로드 | `Download` | 여러 항목은 ZIP으로 온다 |
| 썸네일, 검색 | `Thumb`, `Search` | |
| 압축, 공유 링크, 즐겨찾기 | `Compress`, `Extract`, `Sharing`, `Favorite` | v1 이후 |

### 알려진 제약

- **업로드 이어 올리기는 제공하지 않는다.** 공식 문서의 업로드에는 나눠 보내는 방법이 없다. 실패하면 처음부터 다시 보낸다.
- **공식 문서는 DSM 6 시절 내용이다.** OTP를 "아직 지원하지 않는다"고 적었지만 참조 앱은 DSM 7.3.2에서 OTP로 로그인한다. 실제 동작은 0단계에서 확인한다.
- **QNAP 전용 API는 쓰지 않는다.** 공식 PDF 링크 2개(File Station v4.1, 인증 v5.1.0)가 모두 404여서 근거로 삼을 문서를 확보하지 못했다. 나중에 다른 NAS를 추가할 때는 WebDAV를 먼저 검토한다.

## 6. 파일 작업과 보안

### 파일 작업 원칙

- **끌어서 올리기:** 탐색기나 Finder에서 앱으로 끌어 놓으면 업로드한다 (MVP).
- **끌어서 내리기:** Electron은 디스크에 있는 파일 경로로 끌기를 시작한다. 그래서 임시 폴더에 먼저 받아야 하며, 큰 파일은 "다운로드" 메뉴를 쓰게 한다 (v1).
- **이름 충돌:** 덮어쓰기, 건너뛰기, 둘 다 유지 중에서 고른다. 묻지 않고 덮어쓰지 않는다.
- **편집 후 저장:** 여는 시점의 수정 시각을 기억한다. 그 사이 NAS의 파일이 바뀌었으면 덮어쓰기 전에 알린다.
- **다운로드:** 임시 이름으로 받고, 끝나면 원래 이름으로 바꾼다.
- **삭제:** 항상 확인한다. NAS의 휴지통이 꺼져 있으면 복구할 수 없다는 점을 알린다.
- **파일명:** Mac의 한글 자모 분리(NFD)를 업로드할 때 NFC로 맞춘다. Windows에서 쓸 수 없는 문자는 내려받을 때 바꾼다.

### 테마

스타일과 밝기를 따로 고른다.

| 설정 | 선택지 | 기본값 |
|---|---|---|
| 스타일 | 자동, Windows 11, Mac | 자동 (실행 중인 OS) |
| 밝기 | 시스템 설정, 라이트, 다크 | 시스템 설정 |

- 화면 구성은 하나로 두고 색, 모서리, 간격, 글꼴, 아이콘을 CSS 변수로 바꾼다. 테마마다 화면을 따로 만들지 않는다.
- 디자인: [NAS Drive 테마 디자인](https://claude.ai/artifact/QrM9zt2hwbTvnYUaPRzC95). 색상 값은 `design/explorer.dc.html`의 `THEMES`에 있다.
- 창 단추(닫기, 최소화)는 테마와 관계없이 실행 중인 OS의 것을 쓴다.
- 글꼴은 OS에 설치된 것을 쓴다. Apple 글꼴과 아이콘은 Windows용에 넣어 배포하지 않는다.

### 보안

| 항목 | 방식 |
|---|---|
| 비밀번호, 기기 토큰 | Electron `safeStorage`의 비동기 API로 암호화 (Windows DPAPI, macOS 키체인). 저장은 선택 사항 |
| 자체 서명 인증서 | 처음 연결할 때 지문을 보여 주고, 승인한 인증서만 그 연결에서 신뢰. 바뀌면 경고 |
| HTTP 연결 | 기본 차단. 내부망에서만 경고 후 허용 |
| 화면 격리 | `contextIsolation`, `sandbox` 사용. IPC 입력값 검증 |
| 로그 | 비밀번호, OTP, 세션 ID, 토큰을 기록하지 않음 |
| 임시 파일 | 종료할 때 삭제. 아직 올리지 않은 수정본은 남기고 알림 |

## 7. 개발 단계

### 0단계: 실제 NAS로 확인

결과에 따라 설계가 바뀌므로 화면보다 먼저 한다. `npm run probe`로 진행한다 (방법은 README).

**진행 상황 (2026-12-20):** 연결 코드(`src/nas/`)와 확인 도구를 만들었고, 공식 명세로 만든 가짜 DSM에서는 전부 통과했다. 가짜 DSM은 실제 동작을 증명하지 않으므로 아래 항목은 실제 NAS에서 확인한 뒤 표시한다.

- [ ] `SYNO.API.Info`로 실제 API 목록과 버전 확인
- [ ] OTP 로그인과 "이 기기 기억"(`enable_device_token`, `device_id`) 동작. 안 되면 참조 앱처럼 시작할 때 OTP를 입력받는다
- [ ] 다운로드 `Range` 지원 여부. 안 되면 이어받기를 뺀다
- [ ] Node `https`의 연결별 인증서 지문 확인. 다른 인증서면 비밀번호를 보내기 전에 끊겨야 한다
- [ ] 4GB가 넘는 파일의 업로드와 다운로드. 메모리 사용량이 일정해야 한다

**완료 기준:** 5개 항목의 결과를 이 문서에 기록하고 5장을 고친다.

### 1단계: MVP

**진행 상황 (2026-12-20):** 아래 기능을 모두 만들었고 Windows 설치 파일과 Mac zip이 만들어진다. Linux 가상 화면에서 가짜 DSM 2대로 주요 동작을 확인했다(끌어 놓기와 트레이 클릭은 제외). 실제 Windows, Mac, NAS에서는 아직 확인하지 않았으므로 완료가 아니다. 탭은 v1에서 앞당겨 넣었다.

- NAS 추가, 수정, 삭제와 여러 대 동시 연결
- 폴더 트리, 주소줄, 뒤로·앞으로·위로, 타일·자세히 보기, 정렬
- 업로드(끌어 놓기 포함), 다운로드, 새 폴더, 이름 변경, 삭제, 같은 NAS 안의 복사·이동
- 전송 목록: 진행률, 취소, 재시도
- 로그인 정보 저장, 인증서 확인, 트레이
- 테마: Windows 11·Mac 스타일, 라이트·다크
- Windows 설치 파일과 Mac 앱

**완료 기준**
- Synology 2대를 동시에 연결해 위 작업이 Windows와 Mac에서 모두 된다 (장비가 1대면 가상 DSM이나 다른 계정으로 대신한다)
- 파일 1만 개가 있는 폴더에서 스크롤이 끊기지 않는다
- NAS 1대의 연결을 끊어도 다른 NAS의 전송이 계속된다
- 테마 4가지 조합에서 모든 화면의 글자가 읽히고, 바꿀 때 다시 시작하지 않는다

### 0.0.3에서 바꾼 것 (사용자 요청)

- 연결 방식은 https와 http 중에 고른다. https는 포트를 적지 않으면 443이고, 다른 포트는 주소 뒤에 붙인다. http는 암호화하지 않으므로 내부 네트워크용이다. 방식이나 주소를 바꾸면 저장된 비밀번호를 다시 쓰지 않는다.
- OTP 사용 여부와 다시 묻지 않기를 사용자가 고른다. 매번 묻기를 고르면 앱을 켤 때 로그인을 시도하지 않고 OTP를 기다린다.
- NAS마다 아이콘 색이 다르다. 이름을 누르면 접히고, 다른 NAS를 누르면 그 NAS의 탭으로 간다(없으면 새 탭).
- 영상, 음악, 이미지, PDF, 텍스트는 앱 안에서 연다. 필요한 부분만 NAS에서 읽고 디스크에 저장하지 않는다. Office, 한글 문서 등은 읽기 전용 사본을 기본 앱으로 연다. 실행 파일과 스크립트는 열지 않는다.

### 0.0.4에서 바꾼 것 (사용자 요청)

- **설정 페이지:** 일반, 모양, 보기, 파일 작업, NAS, 업데이트. 탐색기와 Finder의 옵션 중 NAS에도 의미가 있는 것을 골랐다. 썸네일, 암호화 파일 색, 검색 색인처럼 내 컴퓨터의 파일에만 맞는 것은 뺐다.
- **숨김 항목은 기본으로 숨긴다.** 점으로 시작하는 이름, `@eaDir`, `#snapshot`이 대상이고 휴지통(`#recycle`)은 보인다.
- **NAS 설정 내보내기와 가져오기:** 기본은 비밀번호와 승인한 인증서를 뺀다. 비밀번호를 넣으려면 파일 암호를 정해야 하며 scrypt와 AES-256-GCM으로 잠근다. OTP 기기 기억은 옮기지 않는다.
- **Windows 자동 시작:** 설치본에서만 보인다. `--hidden`으로 켜서 트레이에서 시작한다. 상태는 저장하지 않고 Windows에 물어본다. 앱을 지우면 등록도 지운다 (`build/installer.nsh`).

### 0.0.8에서 바꾼 것 (사용자 요청)

- **즐겨찾기:** 폴더만 넣는다. NAS를 목록에서 지우면 그 NAS의 즐겨찾기도 지우고, 앱에서 폴더 이름을 바꾸면 따라간다.
- **탭:** 이름을 줄이지 않는다. 다 들어가지 않으면 옆으로 넘긴다.
- **설정 > 정보:** 소개, 버전, 링크, 오픈 소스 라이선스 전문. 라이선스는 빌드할 때 실제로 들어간 패키지에서 모은다.
- **정보 창 미리보기:** 이미지와 영상은 NAS의 미리보기를 먼저 쓰고, 없으면 원본이나 FFmpeg로 만든다. 문서는 글자와 표만 꺼낸다 (`src/main/docs.ts`). hwp는 파일에 든 미리보기(PrvText, PrvImage)를 쓴다. doc, xls, ppt는 아직 안 된다. 빠르게 지나가는 파일은 읽지 않는다.
- **릴리스 시점:** 사용자가 릴리스하라고 할 때만 한다 (2026-12-20 결정).
- **배포:** 시험, 빌드, 릴리스를 모두 GitHub Actions에서 한다. Gitea 릴리스는 GitHub에 공개된 파일을 내려받아 올린다.
- **문서:** README는 소개와 화면, 개발 문서는 위키. 둘 다 한글과 영문이다. 위키의 원본은 `docs/wiki`이고 `scripts/wiki.sh`로 올린다.

### 0.0.7에서 바꾼 것 (사용자 요청)

- **내 컴퓨터** (`src/nas/local.ts`): 드라이브와 자주 쓰는 폴더를 NAS와 같은 화면에서 연다. NAS와 내 컴퓨터 사이, 내 컴퓨터 안에서 복사하고 옮긴다. 이동은 모두 전송한 뒤 원본을 지우며, 건너뛴 파일과 그사이 바뀐 파일은 남긴다. 삭제는 휴지통으로 보낸다. 색인은 만들지 않는다. NAS에서 다른 NAS로 바로 보내는 것은 아직 없다.
- **언어:** 한국어와 영어. 한국어 원문이 열쇠다 (`src/shared/en.ts`). 화면은 `t()`로 감싸고, 메인 프로세스의 한국어 메시지는 화면으로 보내기 전에 `tr()`이 바꾼다. 번역이 빠지면 `tests/i18n.test.ts`가 실패한다. 언어를 더하려면 `en.ts`와 같은 파일을 만든다.
- **정보 창:** 왼쪽 가장자리를 끌어 너비를 바꾼다. 두 번 누르면 처음 너비로 돌아간다.
- **그 밖에:** 색인 중 표시, 경로 복사, 우클릭 메뉴의 그림, Mac 메뉴 막대와 트레이의 설정(⌘,).
- **고친 것:** 설정을 연달아 바꾸면 앞의 것이 잠깐 되돌아 보이던 문제, 진단 결과의 복사 버튼이 동작하지 않던 문제.

### 0.0.6에서 바꾼 것 (사용자 요청)

- **주소 찾기:** `http://도메인:5000`, `https://도메인:5001`, `https://도메인`, DDNS, QuickConnect 주소를 그대로 붙여 넣을 수 있다. https에서 포트를 적지 않으면 로그인 정보 없이 443과 5001에 DSM인지 묻고, 응답한 쪽을 쓴다.
- **QuickConnect** (`src/nas/quickconnect.ts`): 연결할 때마다 주소를 다시 찾는다. 순서는 같은 네트워크, 사용자 도메인과 DDNS, 바깥 주소, 릴레이다. 공인 인증서가 맞고 `pingpong.cgi`의 값이 그 NAS와 같은 주소만 쓴다. 공식 문서가 없는 방식이라 Synology가 바꾸면 고쳐야 한다. 실제 ID로는 아직 시험하지 못했다.
- **OTP:** 숫자 하나에 한 칸. 붙여 넣으면 여섯 칸이 한 번에 찬다.
- **업데이트:** 0.0.2부터 GitHub 릴리스를 기준으로 확인한다. 설정 화면에도 그렇게 적었다.

### 0.0.5에서 바꾼 것 (사용자 요청)

- **파일 읽기:** 목록은 되는데 파일만 못 읽는 NAS가 있어, 주소(GET), 본문(POST), 쿠키 순서로 시도하고 되는 방법을 기억한다. 첨부 표시(Content-Disposition)가 없어도 파일로 받고, 일부 요청을 무시하는 NAS에서는 필요한 부분만 골라낸다. 실제 NAS의 원인은 설정 > NAS > 진단으로 확인한다.
- **이미지:** 원본을 못 보여 주면 NAS의 미리보기(Thumb)를 쓴다. HEIC와 TIFF도 이 방법으로 본다.
- **영상과 음악:** FFmpeg를 앱에 넣었다 (`scripts/ffmpeg.ts`, 버전과 해시 고정, GPL 라이선스 파일 동봉). 그대로 재생할 수 있으면 그대로, 아니면 소리만 바꾸거나 H.264로 바꿔 가며 보낸다. FFmpeg는 이 컴퓨터 안의 임시 주소로만 읽고 NAS 주소와 로그인 정보는 받지 않는다.
- **검색 색인:** NAS마다 SQLite 파일 하나 (`userData/index`). 연결할 때와 하루에 한 번 폴더를 두 개씩 읽는다. 앱에서 연 폴더는 바로 반영한다. 파일 이름만 찾는다.
- **전송 목록:** 취소, 다시 시도, 다시 다운로드, 폴더에서 보기, 지우기. 다시 다운로드는 전에 받은 파일을 덮어쓰지 않는다.

### 2단계: v1

- NAS 사이의 복사와 이동
- 검색, 이미지 썸네일
- 텍스트 편집, 외부 프로그램으로 편집 후 업로드
- 끌어서 내리기, 즐겨찾기
- 앱 내 업데이트 (0.0.2에서 앞당겨 만듦. 8장)

### 3단계: 이후 검토

- 공유 링크, 압축과 해제
- 다른 NAS 지원 (WebDAV 우선, 이후 SFTP)
- 영어 화면
- 드라이브 마운트 (수요가 확인될 때 별도로 판단)

### 테스트

| 종류 | 내용 |
|---|---|
| 단위 | 경로 처리, 이름 충돌, 오류 코드 변환, 작업 목록 |
| 통합 | 가짜 File Station 서버. 세션 만료, 연결 끊김, 용량 부족 재현 |
| 실제 장비 | 전용 테스트 공유 폴더에서만 실행. 업무 폴더는 건드리지 않는다 |
| 수동 | Windows와 Mac에서 설치, 끌어 놓기, 트레이, 업데이트 |

## 8. 빌드와 배포

| 위치 | 역할 |
|---|---|
| Gitea `nuricom/nas-drive` (공개) | 정본. 개발과 커밋. 릴리스에는 GitHub과 같은 파일을 올린다 |
| GitHub `zardkim/nas-drive` (공개) | 시험, 빌드, 배포, 문제 접수. 앱의 업데이트가 여기를 본다 |

- **GitHub으로 보내는 방법:** 로컬에 GitHub remote를 추가하지 않는다. Gitea의 push mirror를 쓰는 것이 원칙이지만 GitHub 토큰 등록이 필요해 아직 설정하지 않았다. 그전까지는 `scripts/release.sh`가 같은 커밋을 양쪽에 올린다.
- **빌드와 릴리스 (2026-12-20 변경):** GitHub Actions(`.github/workflows/release.yml`)가 실제 Windows와 Mac에서 시험하고 빌드한 뒤, 모두 통과하면 파일 6개를 한 번에 공개한다. 이 서버에서는 빌드하지 않는다.
- **Gitea 릴리스:** `scripts/release.sh`가 GitHub에 공개된 파일을 내려받아 해시를 확인하고 그대로 올린다.
- **미리 확인:** `ci/`로 시작하는 브랜치를 GitHub에 올리면 공개하지 않고 시험과 빌드만 한다.
- **업데이트:** `electron-updater`는 Mac에서 코드 서명을 요구하므로 직접 만들었다 (`src/main/update.ts`).
  - 시작할 때와 6시간마다 GitHub `zardkim/nas-drive`의 최신 릴리스를 확인한다. 초안과 시험판(pre-release)은 무시한다.
  - 이 컴퓨터용 파일이 릴리스에 올라온 뒤에만 알린다. 파일 이름은 빌드가 만든 그대로 둔다.
  - 버튼을 누르면 받아서 SHA-256을 확인하고, 앱을 끈 뒤 바꾸고 다시 켠다. 전송 중이면 먼저 묻는다.
  - SHA-256은 GitHub가 알려 주는 값이라 손상은 막지만, GitHub 계정이 탈취된 경우는 막지 못한다.
  - **GitHub 저장소가 공개여야 동작한다.** 비공개면 새 버전이 없는 것으로 보인다.
- **Harbor는 쓰지 않는다.** 이 앱은 컨테이너로 배포하지 않는다. 서버에서 도는 구성 요소가 생기면 그때 다시 쓴다.

### Mac 서명이 로그인 저장에 주는 영향

Electron 문서에 따르면 서명이 일정하지 않을 때 macOS가 새 버전을 다른 앱으로 볼 수 있다. 그러면 업데이트할 때마다 키체인 권한을 다시 묻는다. `muzplayer-windows`의 임시(ad-hoc) 서명이 이 경우에 해당할 수 있다.

| 선택 | 결과 |
|---|---|
| Apple Developer ID (유료) | 설치 경고와 키체인 문제가 가장 적다. 외부 배포에 권장 |
| 고정된 자체 서명 인증서 | 무료. 키체인 문제는 줄 수 있으나 확인이 필요하고 설치 경고는 남는다 |
| **임시 서명 (채택)** | 무료. 업데이트 후 다시 로그인해야 할 수 있다. 혼자 쓰므로 이 방식으로 시작한다 |

## 9. 결정 사항 (2026-12-20)

| # | 항목 | 결정 |
|---|---|---|
| 1 | 지원 NAS | Synology DSM 7 이상. 다른 NAS는 나중에 추가 |
| 2 | 사용 범위 | 개인용 |
| 3 | Mac 빌드 | GitHub |
| 4 | 소스와 릴리스 | 개발과 확인은 Gitea, 릴리스는 사용자가 정해 GitHub에서 |
| 5 | 테마 | Windows 11, Mac 스타일과 라이트, 다크 |

**남은 결정:** GitHub 저장소를 공개로 할지 비공개로 할지. 첫 릴리스 전에 정하면 된다. 공개로 하면 앱 내 업데이트를 쓸 수 있지만, 릴리스한 버전뿐 아니라 커밋 기록 전체가 공개된다.

## 10. 주요 위험

| 위험 | 대응 |
|---|---|
| DSM 7 로그인 방식이 공식 문서와 다름 | 0단계에서 확인하고 버전은 `SYNO.API.Info` 결과로 정함 |
| 대용량 전송 중 메모리 부족 | 파일 전체를 메모리에 올리지 않고 스트림으로 처리 |
| 잘못된 덮어쓰기나 삭제 | 충돌 확인, 수정 시각 비교, 이동은 복사 확인 후 삭제 |
| 외부 접속 시 프록시의 업로드 제한 | 오류 413을 구분해 안내. 내부 주소와 외부 주소를 함께 등록하는 기능 검토 |
| Electron 보안 업데이트 | 지원되는 버전을 유지하고 릴리스마다 갱신 |

## 11. 근거 자료

- [Synology File Station API Guide (PDF)](https://cndl.synology.cn/download/Document/Software/DeveloperGuide/Package/FileStation/All/enu/Synology_File_Station_API_Guide.pdf): 5장의 API와 제약
- [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage): 저장 방식과 서명의 영향
- [Electron ClientRequest](https://www.electronjs.org/docs/latest/api/client-request): `Content-Length` 제한
- [Electron 파일 끌어 놓기](https://www.electronjs.org/docs/latest/tutorial/native-file-drag-drop)
- [electron-builder 자동 업데이트](https://www.electron.build/docs/features/auto-update): Mac 서명 요구
- [rclone mount](https://rclone.org/commands/rclone_mount/), [rclone 포럼의 Mac 마운트 문제](https://forum.rclone.org/t/issues-rclone-mount-mac-sequoia/49600)
- 로컬 프로젝트 `/home/nuricom/project/muzplayer-windows`: 빌드 설정과 재사용할 코드
