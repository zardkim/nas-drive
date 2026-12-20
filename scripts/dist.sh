#!/usr/bin/env bash
# Windows 설치 파일을 release/ 에 만든다. 이 서버(Linux)에서 실행한다. Mac용은 GitHub Actions가 만든다.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
# 버전이 바뀌지 않도록 다이제스트로 고정한다
IMAGE=electronuserland/builder@sha256:f3a8d451994c881d0972e7b1846ee4d4fdc15eb41fc6b1f350b38cbf99ca90fe
npm run typecheck
node scripts/ffmpeg.ts win32-x64
npm run build
docker run --rm -v "$PWD":/project -w /project -v nas-drive-build-cache:/root/.cache -e OWNER="$(id -u):$(id -g)" "$IMAGE" bash -c '
  trap "chown -R $OWNER release" EXIT
  npx electron-builder --win --x64 --publish never'
# 다른 OS의 FFmpeg가 들어가면 설치본에서만 재생이 안 되므로 꼭 확인한다
cmp vendor/ffmpeg/win32-x64/ffmpeg.exe release/win-unpacked/resources/ffmpeg/ffmpeg.exe
