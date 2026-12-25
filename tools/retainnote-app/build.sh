#!/bin/sh
# Builds RetainNote.app and installs it in /Applications or $RETAINNOTE_APP_DIR.
#
#   tools/retainnote-app/build.sh [--bundled] [RetainNote folder]
#
# The packaging itself (Electron shell via @electron/packager, and with --bundled the staged server:
# production bundle, pruned dependencies, built pages, a node beside them) is tools/desktop-build/build.mjs
# — the same script CI runs for macOS, Windows and Linux (.github/workflows/desktop.yml). This wrapper
# installs the result where the Dock expects it.
#
# Without --bundled the app runs the RetainNote folder it was built for (this repository, with your node). With it
# the app opens on a machine with neither (notes in ~/Documents/RetainNote or RETAINNOTE_NOTES_DIR).
#
# The app runs the RetainNote it was built for: the given folder, or the RetainNote this script is in (two folders up; the
# notes it opens are the ones that folder's .retainnote-local.json names).
set -eu

here=$(cd "$(dirname "$0")" && pwd)
bundled=0
blog_input=""
for arg in "$@"; do
  case "$arg" in
    --bundled) bundled=1 ;;
    *) blog_input="$arg" ;;
  esac
done
[ "${RETAINNOTE_BUNDLED:-}" = "1" ] && bundled=1
blog=$(cd "${blog_input:-$here/../..}" && pwd)
into=${RETAINNOTE_APP_DIR:-/Applications}
[ -f "$blog/src/retainnote/serve.mjs" ] || { echo "$blog 不是 RetainNote 的文件夹（没有 src/retainnote/serve.mjs）" >&2; exit 1; }

command -v node >/dev/null || { echo "找不到 node，无法打包" >&2; exit 1; }
built="$here/target/built"
rm -rf "$built"
if [ "$bundled" = "1" ]; then
  node "$here/../desktop-build/build.mjs" --target mac --repo "$blog" --out "$built"
else
  node "$here/../desktop-build/build.mjs" --target mac --repo "$blog" --out "$built" --no-bundled
fi
app="$built/RetainNote.app"
[ -d "$app" ] || { echo "构建没有产出 $app" >&2; exit 1; }

# The common build has already installed the icon and signed the app.
mkdir -p "$into"
previous="$into/RetainNote.app"
if [ -e "$previous" ]; then
  mv "$previous" "$HOME/.Trash/RetainNote $(date +%Y%m%d-%H%M%S).app"
fi
mv "$app" "$into/"
echo "已生成 $into/RetainNote.app（运行的 RetainNote：${blog}）"
