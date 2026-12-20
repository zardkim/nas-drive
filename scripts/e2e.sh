#!/usr/bin/env bash
# 빌드한 앱을 가상 화면에서 실행해 시험한다. 네트워크가 없는 컨테이너라 밖으로 나가는 통신이 없다.
#   npm run build && scripts/e2e.sh [화면을 저장할 폴더]
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
OUT="${1:-}"
ARGS=()
node scripts/ffmpeg.ts
if [ -n "$OUT" ]; then mkdir -p "$OUT"; ARGS=(-v "$(realpath "$OUT")":/shots -e SHOTS=/shots); fi
exec docker run --rm --init --network none --ipc host -v "$PWD":/app:ro "${ARGS[@]}" -e SIZE="${SIZE:-1280x800}" -w /app \
  mcr.microsoft.com/playwright:v1.64.0-noble xvfb-run -a -s '-screen 0 1400x900x24' node "${SCRIPT:-tests/e2e/app.ts}"
