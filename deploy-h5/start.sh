#!/bin/sh
# 先切到脚本所在目录，避免沙箱以其他 cwd 启动时找不到 server.js / 配置文件。
cd "$(dirname "$0")" || exit 1
# 只向服务端进程注入 MINI_APP_SECRET，不覆盖沙箱注入的 PORT。
if [ -f ./.env.haitun.local ]; then
  MINI_APP_SECRET=$(sed -n 's/^MINI_APP_SECRET=//p' ./.env.haitun.local | head -n 1)
  export MINI_APP_SECRET
fi
exec node server.js
