#!/usr/bin/env bash
# Windows 설치 파일과 Mac zip(서명 없음)을 release/ 에 만든다. 이 서버(Linux)에서 실행한다.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
# 버전이 바뀌지 않도록 다이제스트로 고정한다
IMAGE=electronuserland/builder@sha256:f3a8d451994c881d0972e7b1846ee4d4fdc15eb41fc6b1f350b38cbf99ca90fe
npm run typecheck
npm run build
docker run --rm -v "$PWD":/project -w /project -v nas-drive-build-cache:/root/.cache -e OWNER="$(id -u):$(id -g)" "$IMAGE" bash -c '
  trap "chown -R $OWNER release" EXIT
  npx electron-builder --win --x64 --publish never &&
  npx electron-builder --mac zip --x64 --arm64 --publish never -c.mac.identity=null'
