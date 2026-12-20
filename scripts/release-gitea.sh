#!/usr/bin/env bash
# package.json의 버전으로 Gitea 릴리스를 만들고 release/ 의 설치 파일을 붙인다.
#   1) scripts/dist.sh 로 Windows용을 만든다
#   2) GitHub에서 "Mac 빌드"를 실행하고 결과(mac)를 release/ 에 받는다
#   3) scripts/release-gitea.sh "바뀐 점"
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
API=http://localhost:8419/api/v1/repos/nuricom/nas-drive # 큰 파일은 프록시를 거치지 않고 바로 올린다
VERSION="$(node -p 'require("./package.json").version')"
TAG="v$VERSION"
FILES=()
for n in x64.exe x64.zip mac-arm64.dmg mac-x64.dmg mac-arm64.zip mac-x64.zip; do
  f="release/nas-drive-$VERSION-$n"
  [ -f "$f" ] || { echo "없는 파일: $f" >&2; exit 1; }
  FILES+=("$f")
done
[ -z "$(git status --porcelain)" ] || { echo "커밋하지 않은 변경이 있습니다" >&2; exit 1; }
git fetch -q origin
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] || { echo "Gitea의 main과 다릅니다. 먼저 push 하세요" >&2; exit 1; }

# 토큰이 프로세스 목록에 보이지 않도록 파일로 넘긴다
api() { curl -sS --fail-with-body -H @<(echo "Authorization: token $(cat ~/.gitea-token)") "$@"; }
BODY="$(VERSION="$VERSION" NOTES="${1:-}" node -p '
  const v = process.env.VERSION
  JSON.stringify({ tag_name: "v" + v, target_commitish: process.argv[1], name: "NAS Drive " + v, draft: true, body: process.env.NOTES })' "$(git rev-parse HEAD)")"
ID="$(api -X POST "$API/releases" -H 'Content-Type: application/json' -d "$BODY" | node -p 'JSON.parse(require("fs").readFileSync(0)).id')"
# 다 올린 뒤에 공개한다. 중간에 실패하면 초안으로 남는다
for f in "${FILES[@]}"; do
  echo "올리는 중: ${f##*/}"
  api -X POST "$API/releases/$ID/assets?name=${f##*/}" -F "attachment=@$f" >/dev/null
done
api -X PATCH "$API/releases/$ID" -H 'Content-Type: application/json' -d '{"draft":false}' >/dev/null
echo "https://gitea.nurilab.pe.kr/nuricom/nas-drive/releases/tag/$TAG"
