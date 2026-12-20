#!/usr/bin/env bash
# package.json의 버전을 릴리스한다. 중간에 멈추면 다시 실행하면 이어서 한다.
#   1. package.json의 버전을 올리고 CHANGELOG.md에 바뀐 점을 적어 커밋한다
#   2. scripts/release.sh
# 시험, 빌드, 릴리스는 모두 GitHub Actions(.github/workflows/release.yml)가 한다.
# 이 컴퓨터는 공개된 파일을 내려받아 해시를 확인하고 Gitea 릴리스에 그대로 올리기만 한다.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
REPO=zardkim/nas-drive
API=http://localhost:8419/api/v1/repos/nuricom/nas-drive # 큰 파일은 프록시를 거치지 않고 바로 올린다
VERSION="$(node -p 'require("./package.json").version')"
TAG="v$VERSION"
NAMES=()
for n in x64.exe x64.zip mac-arm64.dmg mac-x64.dmg mac-arm64.zip mac-x64.zip; do NAMES+=("nas-drive-$VERSION-$n"); done
# 토큰이 프로세스 목록에 보이지 않도록 파일로 넘긴다
api() { curl -sS --fail-with-body -H @<(echo "Authorization: token $(cat ~/.gitea-token)") "$@"; }

# ---- GitHub: 시험, 빌드, 릴리스 ----
if [ "$(gh release view "$TAG" -R "$REPO" --json isDraft --jq .isDraft 2>/dev/null || true)" != false ]; then
  [ -z "$(git status --porcelain)" ] || { echo "커밋하지 않은 변경이 있습니다" >&2; exit 1; }
  grep -q "^## $VERSION\b" CHANGELOG.md || { echo "CHANGELOG.md에 $VERSION 이 없습니다" >&2; exit 1; }
  HEAD="$(git rev-parse HEAD)"
  git push -q origin main
  git push -q "https://github.com/$REPO.git" main
  last() { gh run list -R "$REPO" --workflow release.yml --event workflow_dispatch --limit 1 --json databaseId --jq '.[0].databaseId // 0'; }
  OLD_RUN="$(last)"
  gh workflow run release.yml -R "$REPO" --ref main -f publish=true
  for ((i = 0; i < 60; i++)); do
    RUN="$(gh run list -R "$REPO" --workflow release.yml --event workflow_dispatch --commit "$HEAD" --json databaseId --jq "[.[]|select(.databaseId > $OLD_RUN)][0].databaseId // empty")"
    [ -z "$RUN" ] || break
    sleep 2
  done
  [ -n "$RUN" ] || { echo "GitHub에서 빌드가 시작되지 않았습니다" >&2; exit 1; }
  echo "GitHub에서 시험하고 만드는 중: https://github.com/$REPO/actions/runs/$RUN"
  gh run watch "$RUN" -R "$REPO" --exit-status --interval 15 >/dev/null || { gh run view "$RUN" -R "$REPO" --log-failed | tail -60 >&2; exit 1; }
fi

# ---- Gitea: GitHub에 공개된 파일을 그대로 올린다 ----
DIR="$(mktemp -d)"
trap 'rm -rf "$DIR"' EXIT
gh release download "$TAG" -R "$REPO" -D "$DIR"
gh api "repos/$REPO/releases/tags/$TAG" --jq '.assets[]|(.digest|ltrimstr("sha256:"))+"  "+.name' | (cd "$DIR" && sha256sum -c --quiet)
for n in "${NAMES[@]}"; do [ -s "$DIR/$n" ] || { echo "GitHub 릴리스에 없는 파일입니다: $n" >&2; exit 1; }; done
NOTES="$(mktemp -p "$DIR")"
gh release view "$TAG" -R "$REPO" --json body --jq .body > "$NOTES"
HEAD="$(gh api "repos/$REPO/commits/$TAG" --jq .sha)"
git fetch -q origin
git merge-base --is-ancestor "$HEAD" origin/main || { echo "Gitea에 없는 커밋입니다: $HEAD" >&2; exit 1; }
OLD="$(api "$API/releases?limit=50" | TAG="$TAG" node -p 'const r = JSON.parse(require("fs").readFileSync(0)).find((r) => r.tag_name === process.env.TAG); r ? r.id + " " + r.draft : ""')"
if [[ "$OLD" == *" false" ]]; then
  echo "Gitea에는 이미 있습니다"
else
  [ -z "$OLD" ] || api -X DELETE "$API/releases/${OLD% *}" # 올리다 만 초안
  BODY="$(TAG="$TAG" VERSION="$VERSION" COMMIT="$HEAD" node -p '
    const e = process.env
    JSON.stringify({ tag_name: e.TAG, target_commitish: e.COMMIT, name: "NAS Drive " + e.VERSION, draft: true, body: require("fs").readFileSync(process.argv[1], "utf8") })' "$NOTES")"
  ID="$(api -X POST "$API/releases" -H 'Content-Type: application/json' -d "$BODY" | node -p 'JSON.parse(require("fs").readFileSync(0)).id')"
  for n in "${NAMES[@]}"; do api -X POST "$API/releases/$ID/assets?name=$n" -F "attachment=@$DIR/$n" >/dev/null; done
  api -X PATCH "$API/releases/$ID" -H 'Content-Type: application/json' -d '{"draft":false}' >/dev/null
fi
echo "https://github.com/$REPO/releases/tag/$TAG"
echo "https://gitea.nurilab.pe.kr/nuricom/nas-drive/releases/tag/$TAG"
