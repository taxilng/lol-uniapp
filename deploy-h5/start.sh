#!/bin/sh
# 只向服务端进程注入 MINI_APP_SECRET，不覆盖沙箱注入的 PORT。
if [ -f ./.env.haitun.local ]; then
  MINI_APP_SECRET=$(sed -n 's/^MINI_APP_SECRET=//p' ./.env.haitun.local | head -n 1)
  export MINI_APP_SECRET
fi
exec node server.js
