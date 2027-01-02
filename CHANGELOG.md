# 바뀐 점 / Changelog

0.0.7까지의 내용은 [릴리스 페이지](https://github.com/zardkim/nas-drive/releases)에 있습니다. Earlier versions are on the release page.

## 0.0.22

**바뀐 점**
- 이 NAS와 모든 NAS에서 찾을 때 글자를 칠 때마다 찾지 않고, **Enter**를 누르거나 검색 칸의 돋보기 단추를 눌러야 찾습니다. 파일이 많은 색인에서 `pdf`처럼 칠 때마다 p, pd, pdf를 차례로 찾느라 오래 걸리던 것을 고쳤습니다. 이 폴더에서 찾을 때는 전처럼 치는 대로 거릅니다. Esc로 검색 칸을 지웁니다
- 색인을 만드는 동안 색인이 늘어날 때마다 검색을 다시 하던 것을, 다 만들었을 때만 다시 하도록 바꿨습니다
- 찾는 동안 **찾는 중입니다**가 보입니다
- 검색이 빨라졌습니다. 파일 이름의 글자 색인을 더해, 세 글자 이상인 말은 색인 전체를 훑지 않고 바로 찾습니다. 파일 100만 개에서 없는 이름을 찾는 데 85ms 걸리던 것이 1ms 안쪽, `계약서_09999`는 74ms에서 1ms, `draft pdf`는 117ms에서 7ms가 됐습니다. 두 글자 이하인 말만 넣으면 전처럼 훑습니다
- 검색을 작업 스레드에서 해서, 찾는 동안에도 목록과 전송 표시가 멈추지 않습니다. 드라이브가 여러 대면 동시에 찾습니다
- 색인을 만드는 동안 1초마다 전체 항목 수를 세던 것을 없앴습니다. 만드는 중에 보이는 수는 이번에 읽은 항목 수입니다
- 색인 형식이 바뀌어, 업데이트한 뒤 처음 켤 때 색인을 한 번 새로 만듭니다. 색인 파일은 조금(약 15%) 커집니다

**Changed**
- Searching This NAS or All NAS no longer runs on every keystroke. Press **Enter** or click the magnifier in the search box. With a large index, typing `pdf` used to search for p, pd and pdf in turn and take a long time. This folder still filters as you type. Press Esc to clear the search box
- While an index is being built, search results are refreshed only when it's finished, instead of every time the index grows
- **Searching** is shown while a search runs
- Search is faster. A new index of the characters in file names finds terms of three or more characters without scanning the whole index. With a million files, a name that doesn't exist took 85 ms and now takes under 1 ms; `계약서_09999` went from 74 ms to 1 ms and `draft pdf` from 117 ms to 7 ms. Terms of two characters or fewer are still scanned as before
- Searches run in worker threads, so the lists and transfer progress don't freeze while searching. Multiple drives are searched at the same time
- While an index is being built, the app no longer counts every item each second. The number shown during a build is the number of items read so far
- The index format changed, so the index is rebuilt once the first time you start after updating. Index files are slightly (about 15%) larger

**설치 / Install**
- Windows: `x64.exe` (`x64.zip`: 설치 없이 / no installation)
- Mac: Apple Silicon `mac-arm64.dmg`, Intel `mac-x64.dmg`

## 0.0.21

**새 기능**
- 중복 파일 찾기의 결과를 자동으로 저장합니다. 도구를 다시 열면 가장 최근 결과가 나오고, 저장한 결과에서 지난 결과를 고를 수 있습니다. 지운 파일은 저장한 결과에서도 빠지므로, 너무 많아 한 번에 정리하지 못했으면 나중에 이어서 하면 됩니다. 최근 20개까지 남깁니다
- 두 칸으로 볼 때 칸 위쪽 줄의 드라이브 이름을 누르면 그 칸에서 볼 드라이브나 즐겨찾기를 고릅니다. 경로의 폴더 이름을 누르면 그 폴더로, 끝의 화살표를 누르면 안에 있는 폴더로 갑니다
- 사이드바 접기: 주소 줄 맨 왼쪽 단추나 Ctrl+B(⌘B)로 왼쪽 드라이브 목록을 아이콘만 남기고 접습니다. 접힌 상태는 다음에 켤 때도 그대로입니다

**바뀐 점**
- 앱을 켤 때 창을 먼저 띄우고, 화면을 다 그린 뒤에 드라이브에 연결합니다. 연결이 창을 그리는 일과 겹쳐 창이 늦게 뜨던 것을 고쳤습니다
- 설정 > 일반의 앱을 열 때에 **내 컴퓨터 보기**를 추가하고 기본값으로 정했습니다. 예전 기본값(첫 번째 NAS 보기)을 쓰던 경우에도 내 컴퓨터로 바뀝니다. 첫 번째 NAS를 보려면 다시 고르세요
- 중복 파일 찾기에서 한 번에 보여 주는 묶음을 1,000개에서 10,000개로 늘렸습니다

**New**
- Find duplicates now saves its results automatically. Reopening the tool shows the latest result, and you can pick earlier ones under Saved results. Deleted files are removed from the saved result too, so if there are too many to clean up at once, continue later. The 20 most recent results are kept
- In two-pane view, click the drive name in a pane's header to choose a drive or favorite for that pane. Click a folder name in the path to go there, or the arrow at the end to go into a folder inside
- Collapse the sidebar: the leftmost button in the address bar or Ctrl+B (⌘B) collapses the drive list on the left to icons only. It stays that way the next time you start the app

**Changed**
- At startup the window now appears first, and drives connect after it has been drawn. Connecting used to compete with drawing the window and delay it
- Settings > General > On startup has a new **Show This computer** option, now the default. If you were using the old default (Show the first NAS), it changes to This computer too; choose it again to keep the first NAS
- Find duplicates now shows up to 10,000 groups instead of 1,000

**설치 / Install**
- Windows: `x64.exe` (`x64.zip`: 설치 없이 / no installation)
- Mac: Apple Silicon `mac-arm64.dmg`, Intel `mac-x64.dmg`

## 0.0.20

**새 기능**
- 도구 단추를 추가했습니다. 첫 도구는 **중복 파일 찾기**입니다. 검색 색인에서 찾으므로 NAS에 다시 묻지 않아 빠르고, 여러 드라이브에 걸친 것도 찾습니다. 이름과 크기, 또는 크기만으로 찾고, 가장 오래된 것만 남기고 골라 지울 수 있습니다
- **두 칸으로 보기**: 작업 도구의 두 칸 단추를 누르면 Total Commander처럼 목록이 왼쪽과 오른쪽으로 나뉘어 두 NAS를 나란히 봅니다. 칸마다 다른 드라이브와 폴더를 오가고, Tab으로 칸을 바꾸고, F5와 F6(또는 단추)으로 고른 항목을 반대쪽 칸에 복사하고 옮깁니다. 끌어 놓아도 됩니다. 다시 누르면 한 칸으로 돌아오고, 다음에 켤 때도 그대로입니다
- 압축 파일 미리보기: zip, tar, tar.gz, gz를 고르면 풀지 않고 안에 든 파일의 목록과 크기를 보여 줍니다. 두 번 누르면 폴더를 오가며 모두 봅니다. 한국어 Windows에서 만든 zip의 이름도 깨지지 않습니다

**바뀐 점**
- 앱을 켤 때 NAS 연결이 빨라졌습니다. 끌 때 로그아웃하지 않고 세션을 암호화해 남겨 두었다가, 다시 켜면 로그인 없이 그 세션으로 바로 연결합니다. 세션이 끝났으면 다시 로그인합니다. DSM이 알려 준 API 목록도 기억해 켤 때 묻지 않습니다
- 설정 > NAS의 진단에 연결에 걸린 시간과 지난 세션을 다시 썼는지가 나옵니다

**New**
- A new Tools button. The first tool is **Find duplicates**. It uses the search index, so it's fast and doesn't ask the NAS again, and it finds copies across drives. Match by name and size or by size only, then select all but the oldest and delete them
- **Two panes**: click the two-pane button in the toolbar to split the list into left and right panes, like Total Commander, and see two NAS units side by side. Each pane browses its own drive and folder; press Tab to switch panes, and F5 and F6 (or the buttons) to copy or move the selected items to the other pane. Dragging works too. Click again to go back to one pane. The layout is kept for next time
- Archive previews: select a zip, tar, tar.gz or gz file to see the files inside and their sizes without extracting it. Double-click it to browse all its folders. Names in zip files made on Korean Windows display correctly

**Changed**
- NAS drives connect faster at startup. When the app quits, it keeps each session (encrypted) instead of signing out, and uses it to connect without signing in the next time it starts. If the session has ended, it signs in again. The list of DSM APIs is also remembered, so it isn't requested at startup
- Diagnostics in Settings > NAS now show how long the connection took and whether the last session was reused

**설치 / Install**
- Windows: `x64.exe` (`x64.zip`: 설치 없이 / no installation)
- Mac: Apple Silicon `mac-arm64.dmg`, Intel `mac-x64.dmg`

## 0.0.19

**바뀐 점**
- 드라이브가 많아도 켤 때 목록이 빨리 나옵니다. 한 번 본 폴더는 기억해 두었다가 연결되기 전이나 NAS가 답하기 전에 먼저 보여 주고, 새 목록이 오면 바꿉니다. 왼쪽 목록의 폴더도 같습니다
- 하루가 지난 색인을 켜자마자 모든 드라이브에서 한꺼번에 다시 만들던 것을, 1분쯤 뒤부터 한 번에 한 드라이브씩 만듭니다. 색인을 만드는 요청이 화면의 목록 요청을 늦추지 않습니다

**Changed**
- Lists appear quickly at startup even with many drives. Folders you've opened are remembered and shown first, before the drive connects or answers, then replaced by the new list. Folders in the left pane work the same way
- Indexes older than a day used to be rebuilt for every drive at once right at startup. They're now rebuilt one drive at a time, starting about a minute later, so indexing no longer slows down the lists you're looking at

**설치 / Install**
- Windows: `x64.exe` (`x64.zip`: 설치 없이 / no installation)
- Mac: Apple Silicon `mac-arm64.dmg`, Intel `mac-x64.dmg`

## 0.0.18

**바뀐 점**
- 앱을 켤 때 등록한 드라이브에 모두 저절로 연결하고, 끊긴 것은 2초부터 2분까지 점점 긴 간격으로 다시 시도합니다. 켤 때 네트워크가 아직 준비되지 않아 여러 드라이브가 끊김으로 남던 문제를 고쳤습니다
- 잠에서 깨거나, 화면 잠금을 풀거나, 네트워크가 돌아오면 끊긴 드라이브를 바로 다시 연결합니다
- 다시 연결이 빨라졌습니다. DSM의 API 목록을 다시 묻지 않고, QuickConnect는 지난번에 닿은 주소를 먼저 시험해 안내 서버를 거치지 않습니다
- QuickConnect와 포트를 적지 않은 https 연결에서, 닿지 않는 주소나 막힌 포트의 답을 오래 기다리지 않습니다
- OneDrive 연결 때의 두 요청을 동시에 보냅니다

**Changed**
- When the app starts, it connects to every drive you added and retries offline ones at growing intervals from 2 seconds to 2 minutes. Fixes several drives staying offline when the network wasn't ready at startup
- Offline drives reconnect right away after waking from sleep, unlocking the screen, or when the network comes back
- Reconnecting is faster. The DSM API list isn't fetched again, and QuickConnect first tries the address that worked last time without going through Synology's servers
- QuickConnect and https without a port no longer wait long for unreachable addresses or blocked ports
- OneDrive sends its two connection requests at the same time

**설치 / Install**
- Windows: `x64.exe` (`x64.zip`: 설치 없이 / no installation)
- Mac: Apple Silicon `mac-arm64.dmg`, Intel `mac-x64.dmg`

## 0.0.17

**바뀐 점**
- 드라이브 추가에서 **네트워크에서 NAS 찾기**를 누르면 같은 네트워크의 Synology NAS를 찾아 주소를 채웁니다 (DSM의 Bonjour 서비스 검색이 켜져 있어야 합니다)
- Google Drive는 Google에서 받은 `client_secret_*.json` 파일로 클라이언트 ID와 비밀키를 한 번에 넣을 수 있습니다
- 정보 창에서 아무것도 고르지 않으면 남은 공간과 전체 공간을 보여 줍니다 (NAS, 내 컴퓨터, 클라우드)
- OneDrive에서 공유받아 내 파일에 추가한 바로 가기와 개인 중요 보관소를 목록에서 뺐습니다. 경로로 열 수 없어 오류가 났습니다

**Changed**
- In Add drive, **Find NAS on the network** finds Synology NAS on the same network and fills in the address (requires Bonjour service discovery in DSM)
- For Google Drive, you can fill in the client ID and secret at once from the `client_secret_*.json` file downloaded from Google
- With nothing selected, the info pane shows free and total space (NAS, this computer and clouds)
- OneDrive shortcuts to shared items and the Personal Vault are no longer listed. They couldn't be opened by path and caused errors

**설치 / Install**
- Windows: `x64.exe` (`x64.zip`: 설치 없이 / no installation)
- Mac: Apple Silicon `mac-arm64.dmg`, Intel `mac-x64.dmg`

## 0.0.16

**바뀐 점**
- 왼쪽 목록과 탭에서 클라우드를 각 서비스의 공식 로고로 보여 줍니다
- 도움말과 드라이브 추가 창에서 돌아올 주소(리디렉션 URI)를 누르면 클립보드에 복사됩니다
- NAS 설정을 내보낼 때 클라우드도 함께 넣습니다. 파일을 암호로 잠그면 로그인 정보도 넣어 다른 컴퓨터에서 다시 로그인하지 않아도 됩니다
- Box는 개인 계정이 아닌 개발자 계정을 만들어 로그인해야 한다고 도움말에 적었습니다

**Changed**
- Clouds show each service's official logo in the list on the left and in tabs
- Click the redirect URI in Help or the Add drive window to copy it to the clipboard
- Exporting NAS settings includes clouds too. If you lock the file with a password, sign-in information is included so you don't have to sign in again on another computer
- Help now explains that Box needs a developer account, not a personal account

**설치 / Install**
- Windows: `x64.exe` (`x64.zip`: 설치 없이 / no installation)
- Mac: Apple Silicon `mac-arm64.dmg`, Intel `mac-x64.dmg`

## 0.0.15

**바뀐 점**
- 도움말에 OneDrive, Google Drive, Dropbox, Box 장을 따로 두고, 앱을 등록하는 방법을 단계별로 적었습니다. 단계마다 등록 화면을 바로 여는 단추가 있습니다
- 드라이브 추가에서 서비스를 고르면 옆에 물음표가 나옵니다. 누르면 그 서비스의 등록 방법이 열립니다

**Changed**
- Help now has separate OneDrive, Google Drive, Dropbox and Box pages with step-by-step app registration. Each step has a button that opens the registration page
- In Add drive, a question mark appears next to the chosen service. Click it to see how to register that service

**설치 / Install**
- Windows: `x64.exe` (`x64.zip`: 설치 없이 / no installation)
- Mac: Apple Silicon `mac-arm64.dmg`, Intel `mac-x64.dmg`

## 0.0.14

**바뀐 점**
- OneDrive, Google Drive, Dropbox, Box 개인 계정을 연결할 수 있습니다. 드라이브 추가에서 클라우드와 서비스를 고르고 브라우저로 로그인하세요. 처음 한 번은 그 서비스에 앱을 등록해야 하며, 방법은 도움말의 '클라우드 연결'에 있습니다
- 클라우드도 NAS처럼 탐색하고, 올리고 받고, 끌어 놓고, NAS나 내 컴퓨터와 서로 복사합니다. 영상과 사진도 바로 열립니다
- Google 문서, 시트, 슬라이드는 Word, Excel, PowerPoint 파일로 받습니다
- 'NAS 추가'를 '드라이브 추가'로 바꿨습니다

**Changed**
- Connect personal OneDrive, Google Drive, Dropbox and Box accounts. In Add drive, choose Cloud and the service, then sign in with your browser. You need to register an app with the service once; see Cloud storage in Help
- Browse, upload, download, drag and drop, and copy between a cloud and your NAS or computer, just like a NAS. Videos and photos open directly
- Google Docs, Sheets and Slides are downloaded as Word, Excel and PowerPoint files
- Add NAS is now Add drive

**설치 / Install**
- Windows: `x64.exe` (`x64.zip`: 설치 없이 / no installation)
- Mac: Apple Silicon `mac-arm64.dmg`, Intel `mac-x64.dmg`

## 0.0.13

**바뀐 점**
- 파일과 폴더를 끌어 놓아 복사하고 옮길 수 있습니다. 목록의 폴더, 사이드바의 폴더, 탭에 놓으세요. 같은 NAS 안에서는 옮기고, 다른 NAS나 내 컴퓨터로는 복사합니다. Shift를 누르면 옮기고, Ctrl(Mac은 Option)을 누르면 복사합니다
- 컴퓨터의 파일을 목록의 폴더나 사이드바의 폴더에 바로 놓아 그 폴더에 올릴 수 있습니다
- 다른 탭 위에서 잠시 머물면 그 탭이 열립니다

**Changed**
- Drag and drop to copy and move files and folders. Drop them on a folder in the list, a folder in the sidebar or a tab. Within the same NAS items are moved; to another NAS or this computer they're copied. Hold Shift to move or Ctrl (Option on Mac) to copy
- Drop files from your computer straight onto a folder in the list or the sidebar to upload them there
- Hover over another tab for a moment while dragging to open it

**설치 / Install**
- Windows: `x64.exe` (`x64.zip`: 설치 없이 / no installation)
- Mac: Apple Silicon `mac-arm64.dmg`, Intel `mac-x64.dmg`

## 0.0.12

**바뀐 점**
- NAS에서 다른 NAS로 복사하고 옮길 수 있습니다. 한 NAS에서 복사하거나 잘라낸 뒤 다른 NAS에 붙여넣으세요. 파일은 이 컴퓨터를 거쳐 바로 넘어가며 디스크에 저장하지 않습니다
- 같은 이름이 있을 때 건너뛰기를 고르면 그 파일은 받지도 않습니다

**Changed**
- Copy and move between NAS. Copy or cut on one NAS and paste on another. Files pass through this computer without being saved to its disk
- When you choose Skip for existing names, those files aren't downloaded at all

**설치 / Install**
- Windows: `x64.exe` (`x64.zip`: 설치 없이 / no installation)
- Mac: Apple Silicon `mac-arm64.dmg`, Intel `mac-x64.dmg`

## 0.0.11

**바뀐 점**
- 도움말이 생겼습니다. F1이나 주소 줄의 물음표 단추로 엽니다. 화면 사진과 모든 단추의 설명이 있습니다
- 설정 파일이 깨져도 사본에서 되살립니다. 깨진 검색 색인은 버리고 다시 만들 수 있습니다
- NAS의 주소나 계정을 바꾸면 전에 모은 검색 색인을 지웁니다
- 앱을 시작하면 왼쪽 목록의 NAS가 접힌 채로 나옵니다. 이름을 누르면 펼쳐집니다
- Windows에서 기본 앱으로 여는 문서는 Office가 제한된 보기로 열고 매크로를 막습니다
- 영상 재생에 쓰는 FFmpeg를 6.1.1에서 8.1.4로 올렸습니다. 알려진 보안 문제가 고쳐진 버전을 공식 소스에서 직접 빌드했고, 설치 파일도 작아졌습니다
- 보안 강화: 설치한 앱의 변조와 디버깅 차단, 영상 변환 프로그램이 읽는 주소와 형식 제한, 맞춤법 사전을 인터넷에서 받지 않음

**Changed**
- New help page with screenshots and an explanation of every button. Press F1 or the question mark in the address bar
- If the settings file is damaged, it is restored from a copy. A damaged search index is discarded so it can be rebuilt
- Changing the address or account of a NAS deletes its old search index
- When the app starts, each NAS in the sidebar is collapsed. Click its name to expand it
- On Windows, Office opens documents from the app in Protected View and blocks their macros
- FFmpeg, used for video playback, updated from 6.1.1 to 8.1.4. It is now built from official sources with known security issues fixed, and the installers are smaller
- Security: the installed app resists tampering and debugging, the video converter can read only the file being played, and no spelling dictionary is downloaded

**설치 / Install**
- Windows: `x64.exe` (`x64.zip`: 설치 없이 / no installation)
- Mac: Apple Silicon `mac-arm64.dmg`, Intel `mac-x64.dmg`

## 0.0.10

**바뀐 점**
- 새로 고침을 누르면 아이콘이 돌고, 끝나면 체크 표시와 항목 수가 나옵니다. 파일과 NAS의 우클릭 메뉴에도 새로 고침이 있습니다
- 즐겨찾기를 왼쪽 목록에서 새로 고침 오른쪽의 별 단추로 옮겼습니다. 누르면 목록이 펼쳐집니다
- 미리보기 패널을 켜고 끄는 단추가 생겼습니다. 좁은 창에서도 켤 수 있습니다
- 숨김 항목과 파일 확장명 단추를 삭제 단추가 있는 가운데 도구 줄로 옮겼습니다
- 알림의 색과 아이콘이 성공, 안내, 주의, 오류에 따라 다릅니다
- 단추와 입력 칸에 마우스를 올리면 설명이 나옵니다. 쓸 수 없는 단추는 이유도 알려 줍니다

**Changed**
- Refresh now spins, then shows a check mark and the number of items. It is also in the right-click menus of files and NAS
- Favorites moved from the sidebar to a star button next to Refresh that opens a drop-down list
- New button to show or hide the preview pane, also in narrow windows
- The hidden items and file extensions buttons moved to the toolbar above the file list
- Notifications have colors and icons for success, information, warnings and errors
- Buttons and fields have tooltips. Unavailable buttons explain why

**설치 / Install**
- Windows: `x64.exe` (`x64.zip`: 설치 없이 / no installation)
- Mac: Apple Silicon `mac-arm64.dmg`, Intel `mac-x64.dmg`

## 0.0.9

**바뀐 점**
- 왼쪽 목록의 NAS 연결 상태에 온라인, 오프라인 아이콘이 함께 보입니다
- 탭의 배경색이 NAS마다 다릅니다. 색은 NAS 수정에서 고른 색을 씁니다
- 숨김 항목 표시와 파일 확장명 표시를 설정에서 위쪽 도구 줄로 옮겼습니다
- 다운로드 폴더를 정하지 않으면 묻지 않고 컴퓨터의 기본 다운로드 폴더에 받습니다. 설정 > 파일 작업에서 "매번 묻기"로 바꿀 수 있습니다
- 설정 > 모양의 미리보기가 실제 화면과 같은 모양으로 나옵니다
- 설정 > 언어의 "컴퓨터와 같게"를 "자동"으로 바꿨습니다

**Changed**
- NAS status in the sidebar now has online and offline icons
- Each NAS has its own tab background color, taken from the color you chose for it
- "Show hidden items" and "Show file extensions" moved from Settings to the top toolbar
- Downloads go to the computer's default download folder without asking. Choose "Always ask" in Settings > Files to be asked each time
- Previews in Settings > Appearance now look like the real window
- The language option "Same as this computer" is now "Automatic"

**설치 / Install**
- Windows: `x64.exe` (`x64.zip`: 설치 없이 / no installation)
- Mac: Apple Silicon `mac-arm64.dmg`, Intel `mac-x64.dmg`

## 0.0.8

**새 기능**
- 즐겨찾기: 폴더를 우클릭하거나 주소 줄의 별을 눌러 추가합니다. 왼쪽 맨 위에 모입니다
- 설정 > 정보: 프로그램 소개, 버전, 포함한 오픈 소스의 라이선스
- 정보 창 미리보기: 영상은 장면과 코덱, 음악은 앨범 그림과 태그, 이미지는 축소 그림, 문서(PDF, Word, Excel, PowerPoint, 한글, 텍스트)는 앞부분을 보여 줍니다

**고친 점**
- Windows에서 백신 등이 파일을 잠깐 열어 두면 덮어쓰기 다운로드와 설정 저장이 실패할 수 있던 문제
- Windows 자동 시작을 켜면 오류가 나오고 꺼진 것으로 보이던 문제
- 탭의 이름을 줄이지 않고 모두 보여 줍니다. 탭이 많으면 옆으로 넘깁니다

**New**
- Favorites: right-click a folder or click the star in the address bar. Favorites appear at the top left
- Settings > About: introduction, version and open source licenses
- Details pane previews: a frame and codecs for videos, cover art and tags for music, thumbnails for images, and the beginning of documents (PDF, Word, Excel, PowerPoint, Hangul, text)

**Fixed**
- On Windows, overwriting a download or saving settings could fail while another program, such as antivirus, briefly had the file open
- Turning on "Start with Windows" showed an error and appeared off
- Tab names are shown in full. When there are many tabs, the tab bar scrolls

**설치 / Install**
- Windows: `x64.exe` (`x64.zip`: 설치 없이 / no installation)
- Mac: Apple Silicon `mac-arm64.dmg`, Intel `mac-x64.dmg`
