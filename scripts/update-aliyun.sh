#!/usr/bin/env bash
set -euo pipefail

# One-click safe upgrade script for Aliyun Linux server
# Preserves .env and data/ (auto-backs up board-db.json before updating)

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${APP_DIR}"

echo "============================================================"
echo "  Goose Supply Chain Board v2.0 — 阿里云一键安全更新"
echo "============================================================"
echo "[1/4] 备份当前数据 (data/board-db.json)..."
if [ -f "data/board-db.json" ]; then
  TS="$(date +%Y%m%d_%H%M%S)"
  cp "data/board-db.json" "data/board-db.pre-v2.${TS}.bak.json"
  echo "      已备份 -> data/board-db.pre-v2.${TS}.bak.json"
else
  echo "      未发现旧数据文件，跳过备份"
fi

echo "[2/4] 拉取 GitHub 最新代码 (严格保留 .env 与 data/)..."
node server/updater.mjs

echo "[3/4] 检查 .env 新角色口令配置..."
if [ -f ".env" ]; then
  for KEY in OPS_TOKENS WAREHOUSE_TOKENS ADMIN_TOKENS; do
    if ! grep -q "^${KEY}=" .env; then
      echo "      提示: .env 中尚未配置 ${KEY}（可参考 .env.example 补充运营/仓管/管理员口令）"
    fi
  done
else
  echo "      警告: 未找到 .env 文件，请先执行 cp .env.example .env 并填写配置！"
fi

echo "[4/4] 自动检测进程管理器并重启服务..."
RESTARTED=0

if command -v pm2 >/dev/null 2>&1; then
  PM2_NAME="$(pm2 jlist 2>/dev/null | node -e "
    const d = JSON.parse(require('fs').readFileSync(0,'utf8') || '[]');
    const hit = d.find(p => String(p.pm2_env?.pm_exec_path || '').includes('server/index.mjs') || /goose|procurement|board/i.test(p.name || ''));
    if (hit) console.log(hit.name);
  " 2>/dev/null || true)"
  if [ -n "${PM2_NAME}" ]; then
    echo "      检测到 PM2 进程: ${PM2_NAME} -> 正在重启..."
    pm2 restart "${PM2_NAME}" --update-env
    RESTARTED=1
  fi
fi

if [ "${RESTARTED}" -eq 0 ] && command -v systemctl >/dev/null 2>&1; then
  for SVC in goose-procurement-board procurement-board goose-board; do
    if systemctl list-unit-files 2>/dev/null | grep -q "^${SVC}\.service"; then
      echo "      检测到 systemd 服务: ${SVC} -> 正在重启..."
      sudo systemctl restart "${SVC}"
      RESTARTED=1
      break
    fi
  done
fi

if [ "${RESTARTED}" -eq 0 ]; then
  OLD_PIDS="$(pgrep -f "node .*server/index\.mjs" || true)"
  if [ -n "${OLD_PIDS}" ]; then
    echo "      检测到后台 node 进程 (${OLD_PIDS}) -> 正在平滑重启..."
    kill ${OLD_PIDS} || true
    sleep 1
    mkdir -p data
    nohup node server/index.mjs > data/server.log 2>&1 &
    RESTARTED=1
  fi
fi

if [ "${RESTARTED}" -eq 1 ]; then
  sleep 2
  PORT_NUM="$(grep -E '^PORT=' .env 2>/dev/null | cut -d= -f2 | tr -d '[:space:]' || true)"
  PORT_NUM="${PORT_NUM:-3500}"
  echo ""
  echo "[验证] 健康检查 http://127.0.0.1:${PORT_NUM}/api/health :"
  curl -fsS "http://127.0.0.1:${PORT_NUM}/api/health" || echo "（请稍等 2 秒后手动检查日志）"
  echo ""
  echo "[OK] 阿里云看板已更新至 v2.0 并重启成功！"
else
  echo ""
  echo "[提示] 代码已更新完成，但未自动识别到正在运行的服务守护方式。"
  echo "       请按你原先的方式手动重启（例如 pm2 restart all 或 nohup node server/index.mjs > data/server.log 2>&1 &）"
fi
