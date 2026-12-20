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
| `src/main/search.ts` | NAS별 검색 색인 (SQLite) |
| `src/main/media.ts`, `viewer.ts` | 영상 변환과 파일 보기 |
| `src/main/docs.ts` | 정보 창에 보여 줄 문서의 앞부분 꺼내기 |
| `src/main/update.ts` | 앱 업데이트 |
| `src/main/store.ts`, `portable.ts` | 설정 저장, 내보내기와 가져오기 |
| `src/nas/synology.ts` | DSM File Station API |
| `src/nas/quickconnect.ts` | QuickConnect 주소 찾기 |
| `src/nas/local.ts` | 내 컴퓨터를 NAS와 같은 모양으로 보여 주는 코드 |
| `src/shared/` | 양쪽이 같이 쓰는 타입, 테마, 번역 |

## NAS를 다루는 공통 모양

`src/nas/types.ts`의 `NasProvider`가 목록, 만들기, 이름 변경, 삭제, 복사, 업로드, 다운로드를 정합니다. 다른 회사의 NAS를 더하려면 이 모양을 구현합니다.

## 전송

- 올리는 파일은 크기를 먼저 확인하고, 보내는 동안 바뀌면 실패로 처리합니다.
- 받는 파일은 임시 이름으로 저장하고 다 받은 뒤 이름을 바꿉니다.
- 옮기기는 모두 전송한 뒤 원본을 지웁니다. 건너뛴 파일과 그사이 바뀐 파일은 남깁니다.

## 파일 읽기

NAS나 프록시에 따라 막히는 방식이 다릅니다. 주소(GET), 본문(POST), 쿠키 순서로 시도하고 되는 방법을 기억합니다.

영상은 그대로 재생할 수 있으면 그대로, 아니면 FFmpeg가 소리만 바꾸거나 H.264로 바꾸면서 보냅니다. 변환은 이 컴퓨터에서 합니다.

## 보안

- 화면은 sandbox 안에서 돌고 Node를 쓸 수 없습니다. 메인 프로세스는 우리 화면에서 온 요청인지 확인하고 값을 모두 검사합니다.
- 비밀번호와 기기 값은 운영체제의 보안 저장소 키로 암호화해 저장합니다. 화면으로 보내지 않습니다.
- 공인 인증서가 아니면 사용자가 승인한 지문과 같을 때만 연결합니다.
- 내보낸 설정에 비밀번호를 넣을 때는 scrypt와 AES-256-GCM으로 잠급니다.
- 업데이트 파일은 크기와 SHA-256이 릴리스와 같을 때만 설치합니다.
