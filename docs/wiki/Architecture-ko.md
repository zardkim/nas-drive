# 구조

[English](Architecture-en)

```text
화면 (src/renderer)  ──  preload  ──  메인 프로세스 (src/main)  ──  NAS 연결 (src/nas)  ──  DSM
      React               정해 둔          연결, 전송, 색인,             File Station API,
                          요청만           재생, 업데이트                내 컴퓨터
```

| 경로 | 내용 |
|---|---|
| `src/renderer/` | 화면. NAS에 직접 연결하지 않는다 |
| `src/preload/` | 화면이 부를 수 있는 요청 목록 |
| `src/main/main.ts` | 창, 메뉴, 트레이, 화면의 요청 처리 |
| `src/main/connections.ts` | NAS별 로그인과 상태 |
| `src/main/jobs.ts`, `transfer.ts` | 전송 목록, 업로드와 다운로드 |
| `src/main/search.ts` | NAS별 검색 색인 (SQLite). 이름의 글자 색인(FTS5 trigram)으로 세 글자 이상은 바로 찾는다 |
| `src/main/finder.ts` | 색인에서 찾기. 작업 스레드에서 돌아 찾는 동안 메인 프로세스가 멈추지 않는다. 빌드할 때 글자로 main에 들어간다 |
| `src/main/media.ts`, `viewer.ts` | 영상 변환과 파일 보기 |
| `src/main/docs.ts` | 정보 창에 보여 줄 문서의 앞부분 꺼내기 |
| `src/main/update.ts` | 앱 업데이트 |
| `src/main/store.ts`, `portable.ts` | 설정 저장, 내보내기와 가져오기 |
| `src/main/mdns.ts` | 같은 네트워크의 Synology NAS 찾기 (mDNS, Bonjour) |
| `src/nas/synology.ts` | DSM File Station API |
| `src/nas/quickconnect.ts` | QuickConnect 주소 찾기 |
| `src/nas/cloud.ts`, `oauth.ts` | 클라우드가 함께 쓰는 것 (토큰 갱신, 같은 이름 처리, 나눠 올리기, 경로를 ID로 바꾸기)과 브라우저 로그인 (OAuth, PKCE) |
| `src/nas/onedrive.ts`, `gdrive.ts`, `dropbox.ts`, `box.ts` | OneDrive (Microsoft Graph), Google Drive (Drive API v3), Dropbox (API v2), Box (API 2.0) |
| `src/nas/local.ts` | 내 컴퓨터를 NAS와 같은 모양으로 보여 주는 코드 |
| `src/shared/` | 양쪽이 같이 쓰는 타입, 테마, 번역 |

## NAS를 다루는 공통 모양

`src/nas/types.ts`의 `NasProvider`가 목록, 만들기, 이름 변경, 삭제, 복사, 업로드, 다운로드를 정합니다. 다른 회사의 NAS나 클라우드를 더하려면 이 모양을 구현합니다. 클라우드도 이 모양이라 복사, 전송, 검색, 미리보기를 NAS와 함께 씁니다.

## 전송

- 올리는 파일은 크기를 먼저 확인하고, 보내는 동안 바뀌면 실패로 처리합니다.
- 받는 파일은 임시 이름으로 저장하고 다 받은 뒤 이름을 바꿉니다.
- 옮기기는 모두 전송한 뒤 원본을 지웁니다. 건너뛴 파일과 그사이 바뀐 파일은 남깁니다.

## 파일 읽기

NAS나 프록시에 따라 막히는 방식이 다릅니다. 주소(GET), 본문(POST), 쿠키 순서로 시도하고 되는 방법을 기억합니다.

영상은 그대로 재생할 수 있으면 그대로, 아니면 FFmpeg가 소리만 바꾸거나 H.264로 바꾸면서 보냅니다. 변환은 이 컴퓨터에서 합니다.

## 저장하는 것

모두 앱의 사용자 데이터 폴더에 있습니다. 서버나 계정은 없습니다.

| 파일 | 내용 | 보호 |
|---|---|---|
| `config.json`, `config.json.bak` | 설정, NAS 목록, 즐겨찾기 | 비밀번호와 기기 값만 암호화. 두 파일의 내용은 같고, 하나가 깨지면 다른 쪽에서 되살린다 |
| `index/<NAS>.db` | 검색 색인 (SQLite): 경로, 크기, 날짜 | 암호화하지 않음. 내용은 저장하지 않는다. NAS를 지우거나 다른 계정으로 바꾸면 지운다 |

색인은 언제든 다시 만들 수 있으므로 깨지거나 형식이 바뀌면 버리고 새로 만듭니다.

## 화면의 공용 부품

`src/renderer/ui.tsx`에 있습니다. 새 화면도 이것을 씁니다: `IconButton`, `Segmented`, `Check`, `Dialog`, `Modal`, `PagesDialog`(설정과 도움말), `Row`, `Toggle`, `Empty`, `Notice`, `PopupMenu`, `useMedia`. 텍스트 파일의 앞부분은 `text.ts`의 `readHead`로 읽습니다.

도움말은 `src/renderer/Help.tsx`입니다. 도구 줄에 단추를 더하면 여기에도 적어야 하며, 빠지면 앱 조작 시험이 실패합니다. 그림은 `npm run screenshots`로 다시 찍습니다.

## 보안

- 화면은 sandbox 안에서 돌고 Node를 쓸 수 없습니다. 메인 프로세스는 우리 화면에서 온 요청인지 확인하고 값을 모두 검사합니다.
- 비밀번호와 기기 값은 운영체제의 보안 저장소 키로 암호화해 저장합니다. 화면으로 보내지 않습니다.
- 공인 인증서가 아니면 사용자가 승인한 지문과 같을 때만 연결합니다.
- 내보낸 설정에 비밀번호를 넣을 때는 scrypt와 AES-256-GCM으로 잠급니다.
- FFmpeg는 공식 소스에서 필요한 기능만 넣어 직접 빌드합니다. 통신 방식은 파일, 파이프, http, tcp만 들어 있고 재배포할 수 없는 라이브러리는 넣지 않습니다.
- FFmpeg에는 재생할 파일 하나만 열리는 일회용 주소를 줍니다. 실제 영상, 음악, 이미지 형식만 읽고 재생 목록 형식은 읽지 않습니다.
- 설치한 앱은 Node 실행기나 디버거로 쓸 수 없고, `app.asar`가 바뀌면 실행되지 않습니다 (`electron-builder.yml`의 `electronFuses`).
- Windows에서 기본 앱으로 여는 사본에는 인터넷에서 받은 파일이라는 표시를 붙여 Office가 매크로를 막게 합니다.
- 업데이트 파일은 크기와 SHA-256이 릴리스와 같을 때만 설치합니다.
