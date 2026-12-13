#!/usr/bin/env bash
# 在部署目录执行。只有已明确支持 digest 契约的入口才允许切换容器。
set -euo pipefail

[[ ${RELEASE_SHA:-} =~ ^[a-f0-9]{40}$ && ${RELEASE_DIGEST:-} =~ ^sha256:[a-f0-9]{64}$ ]] ||
  { echo '缺少有效的发布提交或镜像 digest' >&2; exit 1; }
[[ "$(git rev-parse HEAD)" == "$RELEASE_SHA" ]] && git diff --quiet HEAD -- ||
  { echo '部署目录与待发布的 Git 提交不一致' >&2; exit 1; }
[[ -f "${DEPLOY_SCRIPT:-}" ]] || { echo '部署入口必须是可读取的脚本文件' >&2; exit 1; }
if ! cmp -s "$DEPLOY_SCRIPT" scripts/deploy/deploy.sh &&
   ! grep -Fqx '# blog-release-contract: digest-v1' "$DEPLOY_SCRIPT"; then
  echo '旧部署入口没有声明 digest-v1；核对服务器脚本后再继续，不回退到 latest' >&2
  exit 1
fi

export RELEASE_IMAGE="nnnnzs/react-nnnnzs-cn@${RELEASE_DIGEST}"
case "${1:-}" in
  preflight)
    command -v docker-compose >/dev/null
    test -f .env
    docker pull "$RELEASE_IMAGE"
    ;;
  deploy)
    expected=$(docker image inspect --format '{{.Id}}' "$RELEASE_IMAGE")
    bash "$DEPLOY_SCRIPT"
    actual=$(docker inspect --format '{{.Image}}' react-nnnnzs-cn-prod)
    health=$(docker inspect --format '{{.State.Health.Status}}' react-nnnnzs-cn-prod)
    [[ "$expected" == "$actual" && "$health" == healthy ]] ||
      { echo '运行镜像与本次构建不符或尚未健康' >&2; exit 1; }
    ;;
  *) exit 2 ;;
esac
