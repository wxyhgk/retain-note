#!/bin/sh
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
repo=$(CDPATH= cd -- "\${1:-$here/../..}" && pwd)
[ -f "$repo/src/retainnote/serve.mjs" ] || { echo "RetainNote 仓库无效" >&2; exit 1; }

cd "$here"
npm ci
RETAINNOTE_REPO="$repo" npm run package
echo "Electron 构建完成，产物在 $here/target/"
