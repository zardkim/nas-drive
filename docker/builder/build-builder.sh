#!/usr/bin/env bash
# 빌드 이미지를 만들어 Harbor에 올린다. 앱 버전과는 별개다.
#   docker/builder/build-builder.sh [태그]
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
TAG="${1:-1.0.0}"
source ../.harbor-env.sh
HARBOR_PROJECT_DIR="$PWD" harbor_use

IMAGE="harbor.nurilab.pe.kr/$HARBOR_PROJECT/builder"
# 이미지가 6GB라 공개 도메인(외부 프록시) 대신 같은 서버의 Harbor로 바로 올린다.
LOCAL="localhost:8992/$HARBOR_PROJECT/builder"

docker build -t "$IMAGE:$TAG" -t "$IMAGE:latest" -t "$LOCAL:$TAG" -t "$LOCAL:latest" docker/builder

# 저장된 로그인은 공개 도메인용이라 로컬 주소용 임시 설정을 만들고 끝나면 지운다.
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"; docker rmi "$LOCAL:$TAG" "$LOCAL:latest" >/dev/null 2>&1 || true' EXIT
python3 - "$DOCKER_CONFIG/config.json" "$TMP/config.json" <<'PY'
import json, os, sys
auth = json.load(open(sys.argv[1]))["auths"]["harbor.nurilab.pe.kr"]
with open(os.open(sys.argv[2], os.O_WRONLY | os.O_CREAT, 0o600), "w") as f:
    json.dump({"auths": {"localhost:8992": auth}}, f)
PY
for t in "$TAG" latest; do DOCKER_CONFIG="$TMP" docker push -q "$LOCAL:$t"; done
echo "완료: $IMAGE:$TAG"
