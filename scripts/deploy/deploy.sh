#!/bin/bash
# Docker 快速部署脚本
# 用于在服务器上快速部署和更新应用

set -e

# 颜色输出
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# 配置
COMPOSE_FILE="docker-compose.prod.yml"
IMAGE_NAME="nnnnzs/react-nnnnzs-cn"
CONTAINER_NAME="react-nnnnzs-cn-prod"

# 打印带颜色的消息
print_info() {
    echo -e "${GREEN}[INFO]${NC} $1"
}

print_warn() {
    echo -e "${YELLOW}[WARN]${NC} $1"
}

print_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

# 检查 Docker 是否安装
check_docker() {
    if ! command -v docker &> /dev/null; then
        print_error "Docker 未安装，请先安装 Docker"
        exit 1
    fi
    
    if ! command -v docker-compose &> /dev/null; then
        print_error "Docker Compose 未安装，请先安装 Docker Compose"
        exit 1
    fi
}

# 检查 .env 文件
check_env() {
    if [ ! -f .env ]; then
        print_error ".env 文件不存在，请先创建环境变量文件"
        exit 1
    fi
}

# 登录 Docker Hub（如果需要）
login_registry() {
    # 如果提供了 Docker Hub 用户名和密码，则登录
    if [ -n "$DOCKERHUB_USERNAME" ] && [ -n "$DOCKERHUB_TOKEN" ]; then
        print_info "登录 Docker Hub..."
        echo "$DOCKERHUB_TOKEN" | docker login --username="$DOCKERHUB_USERNAME" --password-stdin docker.io || true
    fi
}

# 带重试的 docker pull
docker_pull_with_retry() {
    local image="$1"
    local max_retries="${2:-3}"
    local retry_delay="${3:-10}"
    local attempt=1

    while [ $attempt -le $max_retries ]; do
        print_info "拉取镜像 (尝试 ${attempt}/${max_retries})..."
        if docker pull "$image"; then
            print_info "✅ 镜像拉取成功"
            return 0
        fi

        if [ $attempt -lt $max_retries ]; then
            print_warn "⚠️  拉取失败，${retry_delay}秒后重试..."
            sleep $retry_delay
            # 每次重试增加延迟（指数退避）
            retry_delay=$((retry_delay * 2))
        fi
        attempt=$((attempt + 1))
    done

    print_error "❌ 镜像拉取失败，已重试 ${max_retries} 次"
    return 1
}

# 拉取最新镜像
pull_image() {
    print_info "正在拉取最新镜像..."
    login_registry
    # 使用 docker pull 而非 docker-compose pull，确保拿到真正的 latest
    # docker-compose pull 有时因为缓存认为镜像已是最新，不会实际拉取
    # 有 digest 时按 digest 拉：镜像代理会缓存 tag 的 manifest，
    # 按 latest 拉可能拿到上一版镜像且不报错
    if [ -n "${IMAGE_DIGEST:-}" ]; then
        docker_pull_with_retry "${IMAGE_NAME}@${IMAGE_DIGEST}" 3 10
        docker tag "${IMAGE_NAME}@${IMAGE_DIGEST}" "${IMAGE_NAME}:latest"
    else
        docker_pull_with_retry "${IMAGE_NAME}:latest" 3 10
    fi
}

# 在切换前给当前镜像保留专用标签，避免清理镜像时丢失回滚目标。
retain_previous_image() {
    local current next
    current=$(docker inspect --format '{{.Image}}' "$CONTAINER_NAME" 2>/dev/null || true)
    next=$(docker image inspect --format '{{.Id}}' "${IMAGE_NAME}:latest")
    if [ -n "$current" ] && [ "$current" != "$next" ]; then
        docker tag "$current" "${IMAGE_NAME}:previous"
    fi
}

# 停止旧容器
stop_old() {
    print_info "停止旧容器..."
    docker-compose -f $COMPOSE_FILE down || true
}

# 启动新容器
start_new() {
    print_info "启动新容器..."
    # 添加 --pull always 确保即使 compose 缓存也会尝试拉取（虽然 pull_image 已经做了，双重保险）
    # 注意：旧版 docker-compose 可能不支持 --pull 参数，这里依赖 pull_image 函数
    docker-compose -f $COMPOSE_FILE up -d
}

# 生成部署 CDN 刷新清单，在新容器健康后由应用统一消费
prepare_cdn_manifest() {
    local SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
    local PURGE_SCRIPT="${SCRIPT_DIR}/../purge-cdn.mjs"
    local MANIFEST_DIR=".cdn-purge"
    local MANIFEST_FILE="${MANIFEST_DIR}/pending.json"
    local NEW_COMMIT
    local OLD_COMMIT
    local VERSION
    local DIFF_FILE

    if [ ! -f "$PURGE_SCRIPT" ]; then
        print_warn "⚠️  未找到 purge-cdn.mjs，跳过部署 CDN 清单生成"
        return
    fi

    if ! mkdir -p "$MANIFEST_DIR"; then
        print_warn "⚠️  无法创建 CDN 清单目录，跳过本次 CDN 清单生成"
        return 1
    fi

    # 清单目录同时被 SSH 部署用户和容器内 nextjs 用户读写。
    # 目录可能曾由 Docker daemon 创建并归 root 所有，先尝试宿主机 chmod；
    # 失败时借助刚拉取的镜像以 root 身份修复宿主机挂载目录权限。
    if ! chmod 0777 "$MANIFEST_DIR" 2>/dev/null; then
        print_warn "⚠️  宿主机无法直接调整 ${MANIFEST_DIR} 权限，尝试通过 Docker 修复"
        if ! docker run --rm --user 0:0 \
            --entrypoint /bin/sh \
            -v "$(pwd)/${MANIFEST_DIR}:/app/.cdn-purge" \
            "${IMAGE_NAME}:latest" \
            -c 'chmod 0777 /app/.cdn-purge'; then
            print_warn "⚠️  无法修复 ${MANIFEST_DIR} 权限，跳过本次 CDN 清单生成"
            return 1
        fi
    fi
    NEW_COMMIT=$(docker image inspect --format='{{ index .Config.Labels "commit" }}' "${IMAGE_NAME}:latest" 2>/dev/null || echo "")
    if [ -z "$NEW_COMMIT" ]; then
        NEW_COMMIT=$(git rev-parse HEAD 2>/dev/null || echo "unknown")
    fi
    OLD_COMMIT=$(docker inspect --format='{{ index .Config.Labels "commit" }}' "$CONTAINER_NAME" 2>/dev/null || echo "")
    VERSION=$(docker image inspect --format='{{ index .Config.Labels "version" }}' "${IMAGE_NAME}:latest" 2>/dev/null || echo "")
    if [ -z "$VERSION" ]; then
        VERSION=$(git describe --tags --exact-match 2>/dev/null || git rev-parse --short HEAD 2>/dev/null || echo "unknown")
    fi
    DIFF_FILE=$(mktemp)

    if [ -n "$OLD_COMMIT" ] &&
       git cat-file -e "${OLD_COMMIT}^{commit}" 2>/dev/null &&
       git cat-file -e "${NEW_COMMIT}^{commit}" 2>/dev/null; then
        git diff --name-only "$OLD_COMMIT" "$NEW_COMMIT" > "$DIFF_FILE"
        print_info "📋 使用已部署版本差异生成 CDN 清单: ${OLD_COMMIT}..${NEW_COMMIT}"
    elif [ -f "/tmp/.deploy_changed_files" ] && [ -s "/tmp/.deploy_changed_files" ]; then
        cp "/tmp/.deploy_changed_files" "$DIFF_FILE"
        print_warn "⚠️  无法解析已部署 commit，使用 CI 变更文件列表"
    else
        print_warn "⚠️  无法确定部署差异，生成全站刷新清单"
        if command -v node >/dev/null 2>&1; then
            if ! node "$PURGE_SCRIPT" \
                --full-site \
                --output "$MANIFEST_FILE" \
                --commit "$NEW_COMMIT" \
                --version "$VERSION"; then
                rm -f "$DIFF_FILE"
                return 1
            fi
        else
            if ! docker run --rm --entrypoint node \
                -v "$(pwd)/${MANIFEST_DIR}:/app/.cdn-purge" \
                "${IMAGE_NAME}:latest" \
                /app/scripts/purge-cdn.mjs \
                --full-site \
                --output /app/.cdn-purge/pending.json \
                --commit "$NEW_COMMIT" \
                --version "$VERSION"; then
                rm -f "$DIFF_FILE"
                return 1
            fi
        fi
        rm -f "$DIFF_FILE"
        return
    fi

    if command -v node >/dev/null 2>&1; then
        if ! node "$PURGE_SCRIPT" \
            --changed-file "$DIFF_FILE" \
            --output "$MANIFEST_FILE" \
            --commit "$NEW_COMMIT" \
            --version "$VERSION"; then
            rm -f "$DIFF_FILE"
            return 1
        fi
    else
        if ! docker run --rm --entrypoint node \
            -v "$(pwd)/${MANIFEST_DIR}:/app/.cdn-purge" \
            -v "${DIFF_FILE}:/tmp/cdn-changed-files:ro" \
            "${IMAGE_NAME}:latest" \
            /app/scripts/purge-cdn.mjs \
            --changed-file /tmp/cdn-changed-files \
            --output /app/.cdn-purge/pending.json \
            --commit "$NEW_COMMIT" \
            --version "$VERSION"; then
            rm -f "$DIFF_FILE"
            return 1
        fi
    fi
    rm -f "$DIFF_FILE"
}

# 通过标准输入传递脚本，也能调用不带预热入口的旧镜像的 CDN 清单接口。
run_cache_after_deploy() {
    local script_dir
    script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
    docker exec -i "$CONTAINER_NAME" node --input-type=commonjs - "$@" \
        < "${script_dir}/../cache-after-deploy.cjs" || print_warn "部署缓存任务未执行"
}

# 清理旧镜像
cleanup() {
    print_info "清理未使用的镜像..."
    docker image prune -f || true
}

# 查看日志
show_logs() {
    print_info "查看容器日志（按 Ctrl+C 退出）..."
    sleep 2
    docker-compose -f $COMPOSE_FILE logs -f
}

# 检查容器状态
check_status() {
    print_info "检查容器状态..."
    local attempt=1
    local max_attempts=30

    while [ $attempt -le $max_attempts ]; do
        if ! docker ps | grep -q "$CONTAINER_NAME"; then
            print_error "❌ 容器未运行"
            return 1
        fi
        HEALTH_STATUS=$(docker inspect --format='{{.State.Health.Status}}' "$CONTAINER_NAME" 2>/dev/null || echo "unknown")
        if [ "$HEALTH_STATUS" = "healthy" ]; then
            print_info "✅ 容器运行中且健康检查通过"
            return 0
        fi
        sleep 2
        attempt=$((attempt + 1))
    done

    print_warn "⚠️  健康检查未在等待时间内通过: $HEALTH_STATUS"
    return 1
}

# 回滚到上一个版本
rollback() {
    print_warn "开始回滚..."
    
    if ! docker image inspect "${IMAGE_NAME}:previous" >/dev/null 2>&1; then
        print_error "没有找到可以回滚的版本"
        exit 1
    fi
    
    local target current
    target=$(docker image inspect --format '{{.Id}}' "${IMAGE_NAME}:previous")
    current=$(docker inspect --format '{{.Image}}' "$CONTAINER_NAME" 2>/dev/null || true)
    if [ "$target" = "$current" ]; then
        print_info "正在运行回滚镜像"
        return
    fi
    stop_old
    IMAGE_TAG=previous docker-compose -f "$COMPOSE_FILE" run --rm --no-deps -T \
        --entrypoint sh react-nnnnzs-cn -c \
        'if [ -f ./next-cache-handler.cjs ]; then node ./next-cache-handler.cjs --reset-build; fi'
    IMAGE_TAG=previous start_new
    check_status
    if docker exec "$CONTAINER_NAME" node /app/scripts/purge-cdn.mjs --full-site \
        --output /app/.cdn-purge/pending.json; then
        run_cache_after_deploy --purge
    else
        print_warn "无法生成回滚 CDN 清单"
        run_cache_after_deploy
    fi
    print_info "回滚完成"
}

# 显示帮助信息
show_help() {
    cat << EOF
Docker 快速部署脚本

用法: $0 [命令]

命令:
  deploy    部署最新版本（默认）
  update    更新到最新版本（同 deploy）
  restart   重启容器
  stop      停止容器
  start     启动容器
  logs      查看日志
  status    查看状态
  rollback  回滚到上一个版本
  clean     清理旧镜像
  help      显示帮助信息

示例:
  $0 deploy          # 部署最新版本
  $0 logs            # 查看日志
  $0 rollback        # 回滚到上一个版本

环境变量:
  DOCKERHUB_USERNAME   Docker Hub 用户名（可选，用于登录拉取镜像）
  DOCKERHUB_TOKEN      Docker Hub Token（可选，用于登录拉取镜像）

注意:
  如果镜像仓库需要认证，请设置 DOCKERHUB_USERNAME 和 DOCKERHUB_TOKEN 环境变量
  或在执行部署前手动登录: docker login --username=<用户名> docker.io

EOF
}

# 主函数
main() {
    local command=${1:-deploy}
    
    case $command in
        deploy|update)
            local cdn_manifest_ready=0
            print_info "🚀 开始部署应用..."
            check_docker
            check_env
            pull_image
            retain_previous_image
            if prepare_cdn_manifest; then
                cdn_manifest_ready=1
            else
                print_warn "⚠️  CDN 清单准备失败，继续部署应用但跳过本次 CDN 刷新"
            fi
            stop_old
            IMAGE_TAG=latest start_new
            check_status
            if [ "$cdn_manifest_ready" -eq 1 ]; then
                run_cache_after_deploy --purge
            else
                print_warn "⚠️  本次没有可消费的 CDN 清单"
                run_cache_after_deploy
            fi
            cleanup
            print_info "🎉 部署完成！"
            print_info "运行 '$0 logs' 查看日志"
            ;;
        restart)
            print_info "🔄 重启容器..."
            docker-compose -f $COMPOSE_FILE restart
            check_status
            ;;
        stop)
            print_info "⏹️  停止容器..."
            docker-compose -f $COMPOSE_FILE down
            ;;
        start)
            print_info "▶️  启动容器..."
            check_docker
            check_env
            start_new
            check_status
            ;;
        logs)
            show_logs
            ;;
        status)
            check_status
            docker-compose -f $COMPOSE_FILE ps
            ;;
        rollback)
            rollback
            ;;
        clean|cleanup)
            cleanup
            ;;
        help|-h|--help)
            show_help
            ;;
        *)
            print_error "未知命令: $command"
            show_help
            exit 1
            ;;
    esac
}

# 执行主函数
main "$@"
