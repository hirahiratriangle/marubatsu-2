#!/bin/sh
# アプリのテスト。画面の要らない条件だけを流す（枠の画面は tests/screens.mjs を手で流す）
set -eu
cd "$(dirname "$0")"
command -v node >/dev/null || { echo 'node がないので、アプリのテストを流せない' >&2; exit 1; }
echo "node $(node -v)"
node --test tests/*.test.js
echo '枠の画面（tests/screens.mjs）は、ここでは流していない'
