#!/usr/bin/env bash
# package.json의 버전으로 GitHub와 Gitea에 릴리스한다. 중간에 멈추면 다시 실행하면 이어서 한다.
#   scripts/release.sh <바뀐 점을 적은 파일>
# 순서: Windows 빌드 → GitHub 릴리스 → GitHub가 Mac 파일을 만들어 첨부 → 같은 파일을 Gitea 릴리스에 첨부
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
NOTES="$(realpath "${1:?바뀐 점을 적은 파일을 지정하세요}")"
REPO=zardkim/nas-drive
API=http://localhost:8419/api/v1/repos/nuricom/nas-drive # 큰 파일은 프록시를 거치지 않고 바로 올린다
VERSION="$(node -p 'require("./package.json").version')"
TAG="v$VERSION"
NAMES=()
for n in x64.exe x64.zip mac-arm64.dmg mac-x64.dmg mac-arm64.zip mac-x64.zip; do NAMES+=("nas-drive-$VERSION-$n"); done
# 토큰이 프로세스 목록에 보이지 않도록 파일로 넘긴다
api() { curl -sS --fail-with-body -H @<(echo "Authorization: token $(cat ~/.gitea-token)") "$@"; }
attached() { gh release view "$TAG" -R "$REPO" --json assets --jq '.assets[].name'; }

# ---- GitHub ----
STATE="$(gh release view "$TAG" -R "$REPO" --json isDraft --jq .isDraft 2>/dev/null || echo none)"
if [ "$STATE" != false ]; then
  [ -z "$(git status --porcelain)" ] || { echo "커밋하지 않은 변경이 있습니다" >&2; exit 1; }
  HEAD="$(git rev-parse HEAD)"
  git push -q origin main
  git push -q "https://github.com/$REPO.git" main
  scripts/dist.sh
  [ "$STATE" = none ] || gh release delete "$TAG" -R "$REPO" --yes # 올리다 만 초안
  # 파일을 다 올린 뒤에 공개한다. 공개하면 Mac 빌드가 시작된다
  gh release create "$TAG" "release/${NAMES[0]}" "release/${NAMES[1]}" -R "$REPO" --draft --target "$HEAD" --title "NAS Drive $VERSION" --notes-file "$NOTES"
  gh release edit "$TAG" -R "$REPO" --draft=false --latest
fi
echo "Mac 빌드를 기다리는 중"
for ((i = 0; ; i++)); do
  MISSING="$(comm -23 <(printf '%s\n' "${NAMES[@]}" | sort) <(attached | sort))"
  [ -n "$MISSING" ] || break
  [ "$i" -lt 120 ] || { echo "30분이 지나도 올라오지 않은 파일: $MISSING" >&2; exit 1; }
  LAST="$(gh run list -R "$REPO" --event release --limit 5 --json headBranch,conclusion --jq "[.[]|select(.headBranch==\"$TAG\")][0].conclusion // empty")"
  case "$LAST" in failure | cancelled | timed_out) echo "Mac 빌드가 실패했습니다: gh run list -R $REPO" >&2; exit 1 ;; esac
  sleep 15
done

# ---- Gitea: GitHub에 올라간 것과 같은 파일을 올린다 ----
DIR="$(mktemp -d)"
trap 'rm -rf "$DIR"' EXIT
gh release download "$TAG" -R "$REPO" -D "$DIR"
gh api "repos/$REPO/releases/tags/$TAG" --jq '.assets[]|(.digest|ltrimstr("sha256:"))+"  "+.name' | (cd "$DIR" && sha256sum -c --quiet)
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
