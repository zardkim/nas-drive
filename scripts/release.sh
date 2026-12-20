#!/usr/bin/env bash
# package.json의 버전을 릴리스한다. 중간에 멈추면 다시 실행하면 이어서 한다.
#   1. package.json의 버전을 올리고 CHANGELOG.md에 바뀐 점을 적어 커밋한다
#   2. scripts/release.sh
# 시험, 빌드, 릴리스는 모두 GitHub Actions(.github/workflows/release.yml)가 한다.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
REPO=zardkim/nas-drive
VERSION="$(node -p 'require("./package.json").version')"
TAG="v$VERSION"

# ---- GitHub: 시험, 빌드, 릴리스 ----
if [ "$(gh release view "$TAG" -R "$REPO" --json isDraft --jq .isDraft 2>/dev/null || true)" != false ]; then
  [ -z "$(git status --porcelain)" ] || { echo "커밋하지 않은 변경이 있습니다" >&2; exit 1; }
  grep -q "^## $VERSION\b" CHANGELOG.md || { echo "CHANGELOG.md에 $VERSION 이 없습니다" >&2; exit 1; }
  HEAD="$(git rev-parse HEAD)"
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
echo "https://github.com/$REPO/releases/tag/$TAG"
