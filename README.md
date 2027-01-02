# NAS Drive

**한국어** | [English](README.en.md)

여러 대의 Synology NAS와 내 컴퓨터를 한 창에서 탐색기나 Finder처럼 쓰는 Windows·Mac 프로그램입니다.

![집 NAS와 사무실 NAS를 함께 연 화면](docs/images/main-ko.png)

## 할 수 있는 일

- **여러 NAS를 한 창에서:** NAS마다 아이콘 색과 탭이 다릅니다. 한 대가 끊겨도 다른 NAS의 작업은 계속됩니다.
- **파일 작업:** 업로드, 다운로드, 복사, 이동, 이름 변경, 삭제. 내 컴퓨터의 드라이브도 열어 NAS와 서로 옮깁니다.
- **바로 보기:** 영상, 음악, 사진, PDF, 텍스트를 내려받지 않고 엽니다. 그대로 재생할 수 없는 영상은 바꿔 가며 재생합니다.
- **미리보기:** 파일을 고르면 오른쪽에 사진과 영상의 장면, 코덱, 음악 태그, 문서의 앞부분이 나옵니다. 한글(hwp) 문서도 됩니다. 압축 파일은 풀지 않고 안의 목록을 봅니다.
- **두 칸으로 보기:** Total Commander처럼 목록을 둘로 나눠 두 NAS를 나란히 보고, F5와 F6으로 반대쪽에 복사하고 옮깁니다.
- **빠른 찾기:** NAS의 파일 이름을 미리 모아 두고, 모든 NAS에서 한 번에 찾습니다.
- **중복 파일 찾기:** 색인에서 이름과 크기가 같은 파일을 모든 드라이브에 걸쳐 찾아 정리합니다. 찾은 결과는 저장돼 나중에 불러와 이어서 정리할 수 있습니다.
- **즐겨찾기:** 자주 쓰는 폴더를 모아 두고 위쪽의 별 단추로 바로 엽니다.
- **연결 방법:** IP 주소, 도메인, DDNS, QuickConnect. 2단계 인증(OTP)도 됩니다.
- **클라우드:** OneDrive, Google Drive, Dropbox 개인 계정과 Box 개발자 계정을 브라우저로 로그인해 NAS처럼 추가하고, NAS나 내 컴퓨터와 서로 복사합니다.
- **화면:** Windows 11과 Mac 스타일, 라이트와 다크, 한국어와 영어.

| 모든 NAS에서 찾기 | 사진 보기 |
|---|---|
| ![검색 결과](docs/images/search-ko.png) | ![사진 보기](docs/images/viewer-ko.png) |
| **Mac 스타일, 다크** | **설정** |
| ![타일 보기](docs/images/mac-dark-ko.png) | ![설정](docs/images/settings-ko.png) |

## 필요한 것

- Windows 10/11 (x64) 또는 macOS (Apple Silicon, Intel)
- DSM 7 이상인 Synology NAS와 File Station을 쓸 수 있는 계정

## 설치

[릴리스 페이지](https://github.com/zardkim/nas-drive/releases/latest)에서 받습니다.

| 컴퓨터 | 파일 |
|---|---|
| Windows | `x64.exe` (설치 없이 쓰려면 `x64.zip`) |
| Mac, Apple Silicon | `mac-arm64.dmg` |
| Mac, Intel | `mac-x64.dmg` |

유료 인증서로 서명하지 않아 처음 실행할 때 경고가 나옵니다.

- **Windows:** "추가 정보"를 누르고 "실행"을 누릅니다.
- **Mac:** 앱을 응용 프로그램 폴더로 옮긴 뒤 터미널에서 한 번 실행합니다.

```bash
xattr -cr "/Applications/NAS Drive.app"
```

새 버전이 나오면 앱 안에서 알려 주고, 누르면 업데이트합니다.

## 개인정보

- 비밀번호는 운영체제의 보안 저장소로 암호화해 이 컴퓨터에만 저장합니다. 다음에 켤 때 바로 연결하려고 남겨 두는 NAS 세션도 같은 방법으로 암호화하며, 한 번 쓰면 지웁니다.
- 클라우드는 비밀번호를 앱이 보지 않고, 로그인 뒤 받은 토큰과 클라이언트 비밀키만 같은 방법으로 암호화해 저장합니다.
- 앱이 연결하는 곳은 등록한 NAS, 업데이트를 확인하는 GitHub, QuickConnect를 쓸 때의 Synology 서버, 클라우드를 추가했을 때의 그 서비스(Microsoft, Google, Dropbox, Box) 서버입니다. **네트워크에서 NAS 찾기**를 누르면 같은 네트워크 안에만 mDNS 질문을 한 번 보냅니다.
- 사용 기록을 모으지 않습니다.

## 문서

- 앱 안의 도움말: F1 또는 주소 줄의 물음표 단추
- 사용 설명서와 개발 문서: [위키](https://github.com/zardkim/nas-drive/wiki)
- [바뀐 점](CHANGELOG.md)
- [문제 알리기](https://github.com/zardkim/nas-drive/issues)

앱에 포함한 오픈 소스의 라이선스는 앱의 **설정 > 정보**에서 볼 수 있습니다. 영상 재생에는 별도 프로그램인 [FFmpeg](https://ffmpeg.org)(GPL)를 함께 넣었습니다.

NAS Drive는 Synology Inc., Microsoft, Google, Dropbox, Box와 관계없는 개인 프로젝트입니다. 각 이름과 로고는 그 회사의 상표이며, 어느 서비스인지 알리는 데만 씁니다.
