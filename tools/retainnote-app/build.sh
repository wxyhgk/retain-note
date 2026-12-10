#!/bin/sh
# Builds RetainNote.app and installs it in /Applications or $RETAINNOTE_APP_DIR.
#
#   tools/retainnote-app/build.sh [--bundled] [RetainNote folder]
#
# Without --bundled the app runs the RetainNote folder it was built for (this repository, with your node). With it
# the server, its dependencies, its built pages and a node go into the app: double-click and it opens, on a machine
# with neither (notes in ~/Documents/RetainNote or RETAINNOTE_NOTES_DIR).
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

RETAINNOTE_REPO="$blog" cargo build --release --manifest-path "$here/Cargo.toml"

app="$here/target/RetainNote.app"
rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp "$here/target/release/retainnote-app" "$app/Contents/MacOS/RetainNote"

icons="$here/target/icon.iconset"
rm -rf "$icons" && mkdir -p "$icons"
for size in 16 32 128 256 512; do
	sips -z $size $size "$here/icons/icon.png" --out "$icons/icon_${size}x${size}.png" >/dev/null
	sips -z $((size * 2)) $((size * 2)) "$here/icons/icon.png" --out "$icons/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$icons" -o "$app/Contents/Resources/icon.icns"

cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>CFBundleName</key><string>RetainNote</string>
	<key>CFBundleDisplayName</key><string>RetainNote</string>
	<key>CFBundleIdentifier</key><string>blog.retainnote.app</string>
	<key>CFBundleExecutable</key><string>RetainNote</string>
	<key>CFBundleIconFile</key><string>icon</string>
	<key>CFBundlePackageType</key><string>APPL</string>
	<key>CFBundleShortVersionString</key><string>0.1.0</string>
	<key>CFBundleVersion</key><string>1</string>
	<key>LSMinimumSystemVersion</key><string>11.0</string>
	<key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
	<key>NSHighResolutionCapable</key><true/>
	<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict>
</plist>
PLIST

# --bundled (or RETAINNOTE_BUNDLED=1): the server, its dependencies and its built pages go into the app
# (Contents/Resources/retainnote, node beside it), so the app runs with neither the repository nor a system node:
# double-click and it opens, keeping the reader's notes in ~/Documents/RetainNote (or RETAINNOTE_NOTES_DIR).
sign_opts=""
if [ "$bundled" = "1" ]; then
  stage="$app/Contents/Resources/retainnote"
  mkdir -p "$stage/tools/retainnote-terminal/target/release"
  cp -R "$blog/src" "$blog/packages" "$blog/plugins" "$blog/bin" "$stage/"
  [ -d "$blog/apps" ] && cp -R "$blog/apps" "$stage/"
  [ -d "$blog/public" ] && cp -R "$blog/public" "$stage/"
  cp "$blog/package.json" "$blog/package-lock.json" "$blog/tsconfig.json" "$stage/"
  mkdir -p "$stage/node_modules"
  cp -cR "$blog/node_modules/." "$stage/node_modules/" 2>/dev/null || cp -R "$blog/node_modules/." "$stage/node_modules/"
  rm -rf "$stage/node_modules/@playwright" "$stage/node_modules/playwright" "$stage/node_modules/playwright-core" "$stage/node_modules/typescript" "$stage/node_modules/@typescript"
  # What the running server never reads: sourcemaps, type declarations, and packages' own tests and fixtures
  # (together about half of node_modules: measured 4.3G -> 2.2G, boot verified). The dangling-link sweep before
  # signing below takes whatever these deletions (and the packages above) orphaned.
  find "$stage/node_modules" -name "*.map" -delete
  find "$stage/node_modules" -name "*.d.ts" -delete
  find "$stage/node_modules" -type d \( -name test -o -name tests -o -name __tests__ -o -name fixtures \) -prune -exec rm -rf {} +
  find "$stage/node_modules" -name "*.test.*" -delete
  # Agent platform binaries (Codex's and the Claude Agent SDK's, ~650M) and two client-only heavyweights already
  # inside the built pages (echarts, the emoji picker): the bundled server boots and serves without them
  # (measured, node_modules 2.2G -> 1.5G). Those agents then need the CLI on the reader's PATH, as Kettu has it
  # from its adapters: the user's own runs instead of a bundled one; an on-demand install is a later step.
  rm -rf "$stage/node_modules/@openai" "$stage/node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64" "$stage/node_modules/echarts" "$stage/node_modules/@emoji-mart"
  term="$blog/tools/retainnote-terminal/target/release/retainnote-terminal"
  [ -x "$term" ] || cargo build --release --manifest-path "$blog/tools/retainnote-terminal/Cargo.toml"
  cp "$term" "$stage/tools/retainnote-terminal/target/release/retainnote-terminal"
  mkdir -p "$stage/third_party/milkdown"
  cp -R "$blog/third_party/milkdown/packages" "$blog/third_party/milkdown/dev" "$blog/third_party/milkdown/docs" "$blog/third_party/milkdown/e2e" "$stage/third_party/milkdown/"
  cp "$blog/third_party/milkdown/tsconfig.json" "$blog/third_party/milkdown/tsconfig.base.json" "$stage/third_party/milkdown/"
  find "$stage/third_party/milkdown/packages" -name node_modules -type d -prune -exec rm -rf {} +
  (cd "$blog" && node src/retainnote/client-build.mjs --out "$stage/client")
  node_bin=$(command -v node)
  [ -n "$node_bin" ] || { echo "找不到 node，无法打包" >&2; exit 1; }
  cp "$(realpath "$node_bin")" "$app/Contents/Resources/node"
  chmod +x "$app/Contents/Resources/node" "$stage/tools/retainnote-terminal/target/release/retainnote-terminal"
  find "$stage" -type l -print0 | while IFS= read -r -d '' link; do [ -e "$link" ] || rm -f "$link"; done
  codesign --force --sign - "$app/Contents/Resources/node" "$stage/tools/retainnote-terminal/target/release/retainnote-terminal"
  sign_opts="--deep"
fi

# shellcheck disable=SC2086
codesign --force $sign_opts --sign - "$app"
mkdir -p "$into"
previous="$into/RetainNote.app"
if [ -e "$previous" ]; then
	mv "$previous" "$HOME/.Trash/RetainNote $(date +%Y%m%d-%H%M%S).app"
fi
mv "$app" "$into/"
echo "已生成 $into/RetainNote.app（运行的 RetainNote：${blog}）"
