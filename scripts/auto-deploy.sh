#!/bin/sh
# LOL 战绩查询站点 —— GitHub push 自动部署轮询器
# 由 launchd 每 10 分钟调用；有新提交才执行完整部署流水线。
# 密钥不写入本文件：从 $STATE_DIR/env 读取（MINI_APP_SECRET=...）。

set -u

REPO="/Users/tangxiaodong/Desktop/mywork/lol-uniapp-gitlab"
STATE_DIR="$HOME/.lol-auto-deploy"
MARKER="$STATE_DIR/last-deployed.sha"
LOCK="$STATE_DIR/deploy.lock"
LOG="$STATE_DIR/deploy.log"
ENV_FILE="$STATE_DIR/env"
SITE_ID="37lgeq9cbqw7zfjc0n4"
BRANCH="main"

PATH="/Users/tangxiaodong/.nvm/versions/node/v22.16.0/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
export PATH

log() {
  printf '%s %s\n' "$(date '+%Y-%m-%dT%H:%M:%S')" "$*" >> "$LOG"
}

mkdir -p "$STATE_DIR"

# 防重入：锁文件超过 15 分钟视为残留（上次部署中途崩溃），清掉重拿
if [ -e "$LOCK" ]; then
  if [ -n "$(find "$LOCK" -maxdepth 0 -mmin +15 2>/dev/null)" ]; then
    log "检测到超时残留锁，清除后重试"
    rm -rf "$LOCK"
  else
    exit 0
  fi
fi
mkdir "$LOCK" 2>/dev/null || exit 0

cleanup() { rm -rf "$LOCK"; }
trap cleanup EXIT INT TERM

# Trae 未运行（deployment.sock 不存在）时静默跳过，下个周期重试
CLI=""
for dir in "$HOME"/.trae-cn/plugins/trae-remote-official/deployment/*/skills/deployment/scripts; do
  [ -x "$dir/trae-deploy" ] && CLI="$dir/trae-deploy"
done
if [ -z "$CLI" ] || [ ! -S "$HOME/.trae-cn/deployment.sock" ]; then
  log "跳过：Trae 未运行或 CLI 不可用"
  exit 0
fi

cd "$REPO" || { log "错误：无法进入仓库目录"; exit 1; }

# 拉取远端最新
if ! git fetch origin "$BRANCH" --quiet >> "$LOG" 2>&1; then
  log "警告：git fetch 失败（网络原因？），本轮跳过"
  exit 0
fi

REMOTE_SHA="$(git rev-parse "origin/$BRANCH" 2>/dev/null)"
if [ -z "$REMOTE_SHA" ]; then
  log "错误：无法解析 origin/$BRANCH"
  exit 1
fi

# 首次运行：只记录基线，不部署（当前线上状态视为已同步）
if [ ! -f "$MARKER" ]; then
  printf '%s' "$REMOTE_SHA" > "$MARKER"
  log "首次运行：记录基线 $REMOTE_SHA（不部署；如需立即部署可删除 $MARKER）"
  exit 0
fi

DEPLOYED_SHA="$(cat "$MARKER" 2>/dev/null)"
if [ "$REMOTE_SHA" = "$DEPLOYED_SHA" ]; then
  exit 0  # 无新提交，静默退出
fi

log "发现新提交：$DEPLOYED_SHA -> $REMOTE_SHA，开始自动部署"

# 强制本地代码对齐远端（有未提交改动导致冲突时放弃本轮，绝不部署脏混合状态）
if ! git pull --ff-only origin "$BRANCH" >> "$LOG" 2>&1; then
  log "错误：git pull --ff-only 失败（本地有未提交改动？），本轮放弃，请手动处理"
  exit 1
fi

# 构建
if ! pnpm build:h5 >> "$LOG" 2>&1; then
  log "错误：pnpm build:h5 失败，本轮放弃"
  exit 1
fi

# 读取本地密钥文件
if [ ! -f "$ENV_FILE" ]; then
  log "错误：缺少 $ENV_FILE（内含 MINI_APP_SECRET），本轮放弃"
  exit 1
fi
# shellcheck disable=SC1090
. "$ENV_FILE"
if [ -z "${MINI_APP_SECRET:-}" ]; then
  log "错误：$ENV_FILE 未定义 MINI_APP_SECRET，本轮放弃"
  exit 1
fi

# 组包（与 V25 验证过的布局一致：deploy-h5/server.js + dist 产物作 public，端口 3000）
SRC="$(mktemp -d "${TMPDIR%/:-/tmp}/trae-deploy.XXXXXX")"
trap 'rm -rf "$SRC"; cleanup' EXIT INT TERM
mkdir -p "$SRC/public"
cp -R "$REPO/dist/build/h5/." "$SRC/public/"
rm -f "$SRC/public/netlify.toml"
cp "$REPO/deploy-h5/server.js" "$SRC/server.js"
cp "$REPO/deploy-h5/package.json" "$SRC/package.json"

cat > "$SRC/build.sh" <<'EOF'
#!/bin/sh
set -eu
mkdir -p dist
cp -R public dist/public
cp server.js dist/server.js
cat > dist/run.sh <<'INNER'
#!/bin/sh
exec node "$(dirname "$0")/server.js"
INNER
chmod 755 dist/run.sh
EOF

cat > "$SRC/run.sh" <<'EOF'
#!/bin/sh
exec node "$(dirname "$0")/dist/server.js"
EOF

cat > "$SRC/execution-config.json" <<EOF
{
  "schema_version": 1,
  "build": {
    "runtime_key": "nodejs20",
    "build_script": "build.sh",
    "output_dir": "dist",
    "environment": {},
    "timeout_seconds": 300
  },
  "runtime": {
    "runtime_key": "nodejs20",
    "start_script": "run.sh",
    "port": 3000,
    "environment": {
      "PORT": "3000",
      "MINI_APP_SECRET": "$MINI_APP_SECRET"
    }
  }
}
EOF

chmod 755 "$SRC/build.sh" "$SRC/run.sh"
if ! node --check "$SRC/server.js" >> "$LOG" 2>&1; then
  log "错误：server.js 语法校验失败，本轮放弃"
  exit 1
fi

# 创建部署
SHORT_SHA="$(printf '%s' "$REMOTE_SHA" | cut -c1-7)"
SUBJECT="$(git log -1 --format=%s "origin/$BRANCH" | cut -c1-80)"
CREATE_RESP="$(sh "$CLI" deployments create \
  --site-id "$SITE_ID" \
  --type function-web \
  --source-dir "$SRC" \
  --execution-config "$SRC/execution-config.json" \
  --app-tags 123,189 \
  --title "自动部署 $SHORT_SHA" \
  --description "GitHub push 自动部署：commit $REMOTE_SHA（$SUBJECT）。流水线与 V25 一致：deploy-h5/server.js 运行时（端口 3000，MINI_APP_SECRET 已注入），/haitun-history、/haitun-detail 服务端处理器，/haitun-api 反代，/czj /wuwan-api origin/referer 注入，/bspapp 单上游，/leso /ape 直连。" 2>>"$LOG")"

DEPLOY_ID="$(printf '%s' "$CREATE_RESP" | sed -n 's/.*"deployment_id":"\(dep_[a-z0-9]*\)".*/\1/p')"
if [ -z "$DEPLOY_ID" ]; then
  log "错误：创建部署失败（平台故障或校验未过），本轮放弃。响应：$(printf '%s' "$CREATE_RESP" | head -c 200)"
  exit 1
fi
log "已创建部署 $DEPLOY_ID（$SHORT_SHA），等待终态"

# 等待终态（最多 10 分钟）
if ! sh "$CLI" deployments wait --deployment-id "$DEPLOY_ID" --timeout-seconds 600 >> "$LOG" 2>&1; then
  log "错误：部署 $DEPLOY_ID 未到达成功终态，标记不更新（下轮不会重复部署，需人工检查）"
  exit 1
fi

# 线上验证：首页 200 且与本地构建一致
sleep 5
ONLINE_CODE="$(curl -sS -L -o /tmp/auto-deploy-index.$$ -w '%{http_code}' "https://37lgeq9cbqw7zfjc0n4.traesite.cn/?_v=$SHORT_SHA" --max-time 60 2>/dev/null)"
DIFF_OK=0
if diff -u "$REPO/dist/build/h5/index.html" /tmp/auto-deploy-index.$$ > /dev/null 2>&1; then
  DIFF_OK=1
fi
rm -f /tmp/auto-deploy-index.$$
if [ "$ONLINE_CODE" != "200" ] || [ "$DIFF_OK" != "1" ]; then
  log "警告：部署 $DEPLOY_ID 已发布但首页验证未通过（HTTP=$ONLINE_CODE diff=$DIFF_OK），标记不更新，请人工检查"
  exit 1
fi

printf '%s' "$REMOTE_SHA" > "$MARKER"
log "部署完成：$DEPLOY_ID（$SHORT_SHA $SUBJECT），已更新基线"
