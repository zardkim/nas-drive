# 빌드와 릴리스

[English](Release-en)

시험, 빌드, 릴리스는 모두 GitHub Actions가 합니다.

```text
scripts/release.sh
  1. 커밋을 GitHub에 올린다
  2. GitHub Actions: Windows, Apple 실리콘 Mac, Intel Mac에서 각각 시험하고 빌드한다. Mac 파일은 그 CPU의 Mac에서 만든다
  3. 둘 다 통과하면 파일 6개를 한 번에 GitHub 릴리스로 공개한다
```

하나라도 실패하면 아무것도 공개되지 않습니다.

## 새 버전 내기

1. `package.json`의 버전을 올리고 `npm install --package-lock-only`를 실행합니다.
2. `CHANGELOG.md`에 `## 버전` 제목으로 바뀐 점을 적습니다. 릴리스 설명으로 쓰입니다.
3. 커밋하고 `scripts/release.sh`를 실행합니다. 중간에 멈추면 다시 실행하면 이어서 합니다.

GitHub의 Actions > 릴리스 > Run workflow에서 `publish`를 켜도 릴리스가 나옵니다.

## 시험 빌드

`ci/`로 시작하는 브랜치를 GitHub에 올리거나, Run workflow에서 `publish`를 끄고 실행합니다. 설치 파일과 시험 화면이 실행 기록에 14일 남습니다.

## 파일

| 파일 | 용도 |
|---|---|
| `x64.exe` | Windows 설치 파일. 앱 내 업데이트에도 쓴다 |
| `x64.zip` | 설치 없이 쓰는 Windows용 |
| `mac-arm64.dmg`, `mac-x64.dmg` | Mac 설치 이미지 |
| `mac-arm64.zip`, `mac-x64.zip` | Mac의 앱 내 업데이트용 |

앱은 GitHub의 최신 릴리스를 확인합니다. 파일 이름을 바꾸면 이미 설치된 앱이 업데이트를 찾지 못합니다.

## 서명

유료 인증서가 없습니다. Windows 파일은 서명하지 않고, Mac은 임시(ad-hoc) 서명만 합니다. 그래서 처음 실행할 때 경고가 나옵니다.

## 포함한 프로그램

- npm 패키지의 라이선스는 빌드할 때 모아 `dist/licenses.json`에 넣습니다. 라이선스 파일이 없는 패키지가 들어가면 빌드가 멈춥니다.
- FFmpeg는 공식 소스에서 직접 빌드합니다(`scripts/build-ffmpeg.sh`, Actions의 **FFmpeg 빌드**). 서명을 확인한 소스의 해시를 고정하고, 각 OS의 실제 컴퓨터에서 확인한 뒤 사전 릴리스 `ffmpeg-<버전>-<번호>`에 빌드에 쓴 소스와 함께 올립니다. 앱을 빌드할 때는 `scripts/ffmpeg.ts`가 그 파일을 해시를 확인해 받습니다.
- FFmpeg를 올릴 때: `build-ffmpeg.sh`의 버전과 해시를 바꾸고 워크플로를 publish로 실행한 뒤, `src/shared/ffmpeg.ts`의 버전과 `scripts/ffmpeg.ts`의 번호, 해시를 바꿉니다.
