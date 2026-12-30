#!/bin/sh
# 一键启动本地开发环境（H5 dev server + 本地后端）
#
#   sh scripts/start-dev.sh          # 启动（已在跑就跳过）
#   sh scripts/start-dev.sh --stop   # 停止
#
# 访问：http://192.168.31.233:5173/#/   （同局域网手机也能开）
#
# 说明：
#   - 5173 = vite dev server（`uni --mode h5`），前端页面本体
#   - 3100 = 本地后端（deploy-h5/server.js），带 MINI_APP_SECRET，
#     vite.config.js 把 /haitun-* 代理到这里；缺了它「完整历史」相关功能会 502
#   - 日志：/tmp/lol-dev-5173.log、/tmp/lol-dev-3100.log

set -e

# 确保从任务计划程序等精简 PATH 环境调用时也能找到 nohup/netstat/taskkill
export PATH="/usr/bin:/bin:$PATH"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 1

# --stable：手机调试防打断模式（关闭 HMR，页面不会被并行会话保存文件刷掉）
DEV_SCRIPT="dev:h5"
if [ "$1" = "--stable" ]; then
  DEV_SCRIPT="dev:h5:stable"
fi

VITE_PORT=5173
API_PORT=3100
LOG_DIR="${TMPDIR:-/tmp}"

is_listening() {
  # Windows 下 netstat 输出含 CRLF，用 grep -q 判定
  netstat -ano 2>/dev/null | grep -q ":$1 .*LISTENING"
}

stop_port() {
  pids=$(netstat -ano 2>/dev/null \
    | tr -d '\r' \
    | awk -v p=":$1" '$2 ~ p"$" && $4 == "LISTENING" { print $5 }' \
    | sort -u)
  [ -z "$pids" ] && return 0
  for pid in $pids; do
    echo "  停止 PID $pid (端口 $1)"
    taskkill //F //PID "$pid" >/dev/null 2>&1 || true
  done
}

if [ "$1" = "--stop" ]; then
  echo "停止本地开发环境..."
  stop_port "$VITE_PORT"
  stop_port "$API_PORT"
  echo "已停止。"
  exit 0
fi

# ---- 后端 3100 ----
if is_listening "$API_PORT"; then
  echo "[1/2] 本地后端已在运行 (端口 $API_PORT)，跳过。"
else
  echo "[1/2] 启动本地后端 (端口 $API_PORT)..."
  if [ -f .env.haitun.local ]; then
    MINI_APP_SECRET=$(sed -n 's/^MINI_APP_SECRET=//p' .env.haitun.local | head -n 1)
    export MINI_APP_SECRET
  fi
  PORT="$API_PORT" nohup node deploy-h5/server.js > "$LOG_DIR/lol-dev-$API_PORT.log" 2>&1 &
  sleep 2
  if is_listening "$API_PORT"; then
    echo "      后端已就绪，日志：$LOG_DIR/lol-dev-$API_PORT.log"
  else
    echo "      后端启动失败，查看日志：$LOG_DIR/lol-dev-$API_PORT.log"
    exit 1
  fi
fi

# ---- 前端 5173 ----
if is_listening "$VITE_PORT"; then
  echo "[2/2] Vite dev server 已在运行 (端口 $VITE_PORT)，跳过。"
else
  echo "[2/2] 启动 Vite dev server (端口 $VITE_PORT, script=$DEV_SCRIPT)..."
  nohup npm run "$DEV_SCRIPT" > "$LOG_DIR/lol-dev-$VITE_PORT.log" 2>&1 &
  sleep 4
  if is_listening "$VITE_PORT"; then
    echo "      前端已就绪，日志：$LOG_DIR/lol-dev-$VITE_PORT.log"
  else
    echo "      前端启动失败，查看日志：$LOG_DIR/lol-dev-$VITE_PORT.log"
    exit 1
  fi
fi

IP=$(ipconfig 2>/dev/null | tr -d '\000' | grep -i "IPv4" -A2 | grep -o '192\.168\.[0-9]*\.[0-9]*' | head -n 1)
[ -z "$IP" ] && IP="192.168.31.233"

echo ""
echo "启动完成："
echo "  本机： http://localhost:$VITE_PORT/#/"
echo "  局域网： http://$IP:$VITE_PORT/#/"
[ "$DEV_SCRIPT" = "dev:h5:stable" ] && echo "  （稳定模式：HMR 已关闭，改代码后需手动刷新页面）"
echo ""
echo "停止： sh scripts/start-dev.sh --stop"
