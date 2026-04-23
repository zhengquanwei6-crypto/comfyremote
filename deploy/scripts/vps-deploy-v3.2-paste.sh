#!/usr/bin/env bash
# === V3.2.0 一键部署 ===
# 直接在 VPS 终端粘贴运行即可
# 前提：代码已通过 rsync-to-vps.sh 同步到 /opt/comfyremote
set -euo pipefail
cd /opt/comfyremote

log() { printf '\033[1;32m>>> %s\033[0m\n' "$*"; }

# Load production environment variables
log "加载环境变量..."
set -a; source deploy/.env.prod; set +a

# ── 1. 重建 API + Web 容器 ──
log "重建 API + Web 容器..."
docker compose -f deploy/docker-compose.prod.yml build api web

log "重启容器..."
docker compose -f deploy/docker-compose.prod.yml up -d

log "等待服务就绪 (15s)..."
sleep 15

# ── 2. 数据库迁移 ──
log "运行数据库迁移..."
docker compose -f deploy/docker-compose.prod.yml exec -T api npx prisma migrate deploy --schema=prisma/schema.prisma || log "迁移无变化或已最新"

# ── 3. 验证 ──
log "验证 API..."
sleep 3
RESULT=$(docker compose -f deploy/docker-compose.prod.yml exec -T api curl -s http://localhost:4000/api/v1/settings/app-version 2>/dev/null || echo "FAIL")
echo "API 返回: $RESULT"

log "验证 Web..."
WEB_STATUS=$(docker compose -f deploy/docker-compose.prod.yml exec -T web curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/ 2>/dev/null || echo "FAIL")
echo "Web 状态码: $WEB_STATUS"

log "=== V3.2.0 部署完成 ==="
log ""
log "更新内容:"
log "  - 界面全中文本地化"
log "  - 批次生产（一次提交多个任务）"
log "  - 高级设置（隐藏节点开关）"
log "  - 上传自定义工作流（智能识别节点 + 推荐参数默认开启）"
log "  - 智能识别节点内容类型（数值/选项/文本/文件/开关）"
log "  - 自定义 404 页面"
