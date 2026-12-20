#!/usr/bin/env bash
# docs/wiki 의 문서를 위키에 올린다. WIKI로 다른 위키 저장소를 지정할 수 있다. 웹에서 따로 만든 페이지는 지우지 않는다.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
SRC="$PWD/docs/wiki"
DIR="$(mktemp -d)"
trap 'rm -rf "$DIR"' EXIT
url="${WIKI:-https://github.com/zardkim/nas-drive.wiki.git}"
git clone -q "$url" "$DIR/w"
cp "$SRC"/*.md "$DIR/w/"
git -C "$DIR/w" add -A
if git -C "$DIR/w" diff --cached --quiet; then echo "그대로: $url"; exit; fi
git -C "$DIR/w" commit -qm "${1:-문서 갱신}"
git -C "$DIR/w" push -q origin HEAD
echo "올림: $url"
