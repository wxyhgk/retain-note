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

# The Electron shell (../retainnote-electron, packaged with electron-builder; the Tauri shell it replaced
# is gone). Its package.json bakes in the folder it was built for (scripts/package.mjs's retainnoteRepo).
shell_dir="$here/../retainnote-electron"
[ -f "$shell_dir/package.json" ] || { echo "找不到 Electron 壳（$shell_dir）" >&2; exit 1; }
(cd "$shell_dir" && npm ci --no-audit --no-fund)
[ -d "$shell_dir/node_modules/electron/dist" ] || (cd "$shell_dir/node_modules/electron" && node install.js)
(cd "$shell_dir" && CSC_IDENTITY_AUTO_DISCOVERY=false RETAINNOTE_REPO="$blog" npm run package)
built_app=$(find "$shell_dir/target" -maxdepth 3 -name RetainNote.app -type d | head -1)
[ -n "$built_app" ] || { echo "Electron 打包没有产物（$shell_dir/target）" >&2; exit 1; }

app="$here/target/RetainNote.app"
rm -rf "$app"
mkdir -p "$here/target"
cp -R "$built_app" "$app"

icons="$here/target/icon.iconset"
rm -rf "$icons" && mkdir -p "$icons"
for size in 16 32 128 256 512; do
  sips -z $size $size "$here/icons/icon.png" --out "$icons/icon_${size}x${size}.png" >/dev/null
  sips -z $((size * 2)) $((size * 2)) "$here/icons/icon.png" --out "$icons/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$icons" -o "$app/Contents/Resources/electron.icns"
cp "$app/Contents/Resources/electron.icns" "$app/Contents/Resources/icon.icns"
# electron-builder's plist already names its bundle; point it at the RetainNote icon either way.
/usr/libexec/PlistBuddy -c "Set :CFBundleIconFile electron" "$app/Contents/Info.plist" 2>/dev/null \
  || /usr/libexec/PlistBuddy -c "Add :CFBundleIconFile string electron" "$app/Contents/Info.plist" 2>/dev/null \
  || true

# --bundled (or RETAINNOTE_BUNDLED=1): the server, its dependencies and its built pages go into the app
# (Contents/Resources/retainnote, node beside it), so the app runs with neither the repository nor a system node:
# double-click and it opens, keeping the reader's notes in ~/Documents/RetainNote (or RETAINNOTE_NOTES_DIR).
sign_opts="--deep"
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
  (cd "$blog" && node src/retainnote/client-build.mjs --ssr --out "$stage/client")
  # The server itself, bundled to one file (production-serve.mjs: the API assembly on a plain HTTP server, the
  # built pages drawn from client/ssr): no Vite, no source serving at runtime. What stays external is what the
  # bundle cannot carry: native modules, asset-carrying packages, and the agent adapters that spawn binaries
  # found by their own package location. The closure prune below then keeps only those and their deps.
  "$blog/node_modules/.bin/esbuild" "$blog/src/retainnote/production-serve.mjs" --bundle --platform=node --format=esm --target=node22 \
    --banner:js="import { createRequire as __bundleCreateRequire } from 'node:module'; const require = __bundleCreateRequire(import.meta.url);" \
    --external:sharp --external:@img/* --external:@earendil-works/* --external:@agentclientprotocol/* \
    --external:@anthropic-ai/* --external:@google/* --external:mermaid --external:jsdom --external:cytoscape \
    --external:cytoscape-fcose --external:elkjs --external:@rdkit/* --external:katex --external:fsevents \
    --external:astro --external:astro/* --external:@astrojs/* --external:vite --external:@vitejs/* \
    --external:tailwindcss --external:@tailwindcss/* --external:lightningcss --external:lightningcss-darwin-arm64 \
    --external:rolldown --external:@rolldown/* --external:framer-motion \
    --external:playwright --external:playwright-core --external:chromium-bidi --external:puppeteer-core \
    --outfile="$stage/server.mjs"
  cp "$blog/packages/ui/global.css" "$stage/global.css"
  python3 - "$stage/node_modules" <<'PYEOF'
import json, os, shutil, sys
root = sys.argv[1]
ROOTS = ['sharp', '@earendil-works', '@agentclientprotocol', '@anthropic-ai/sdk', '@anthropic-ai/claude-agent-sdk',
         '@anthropic-ai/sandbox-runtime', '@google/genai', 'mermaid', 'jsdom', 'cytoscape', 'cytoscape-fcose',
         'elkjs', '@rdkit/rdkit', 'katex', 'fsevents', 'astro', 'zod', '@astrojs/markdown-remark', '@astrojs/compiler',
         '@astrojs/compiler-binding', '@astrojs/compiler-binding-darwin-arm64', 'framer-motion', 'playwright-core',
         'react', 'react-dom']
# Modules the bundled server loads from disk at runtime (the plugin kernel, the workspace packages' own
# server files, plugins' server.mjs) import bare specifiers too: their packages, and the plugin framework
# (@deepseek-ai/cordis) they build on, are roots for the same reason.
import glob
for pj in glob.glob(os.path.join(os.path.dirname(root), 'packages', '*', 'package.json')):
    ROOTS.append(json.load(open(pj))['name'])
ROOTS.append('@deepseek-ai/cordis')
# And every bare package the from-disk modules import (the agent host runs src files directly, outside the
# bundle: its imports, like answer-html's hast-util-sanitize, are roots too).
import re
stage_root = os.path.dirname(root)
for folder in ('src', 'packages', 'plugins'):
    for f in glob.glob(os.path.join(stage_root, folder, '**', '*.mjs'), recursive=True) + glob.glob(os.path.join(stage_root, folder, '**', '*.js'), recursive=True):
        text = open(f, errors='ignore').read()
        for spec in re.findall(r"(?:from\s+|import\s*\(?\s*|require\()\s*['\"]([^'\"./\s][^'\"]*)['\"]", text):
            if spec.startswith('node:'):
                continue
            ROOTS.append('/'.join(spec.split('/')[:2]) if spec.startswith('@') else spec.split('/')[0])
EXCLUDE = {'@anthropic-ai/claude-agent-sdk-darwin-arm64', '@openai/codex-darwin-arm64'}
SKIP_DEPS = {'astro'}  # only astro/zod is loaded (via @astrojs/markdown-remark); astro's own tree (vite...) is not
def pdir(name):
    return os.path.join(root, *name.split('/'))
def deps_of(name):
    try:
        data = json.load(open(os.path.join(pdir(name), 'package.json')))
    except Exception:
        return []
    out = []
    for field in ('dependencies', 'peerDependencies', 'optionalDependencies'):
        out += list((data.get(field) or {}).keys())
    return out
seen, queue = set(), list(ROOTS)
while queue:
    name = queue.pop(0)
    if name in seen or name in EXCLUDE or not os.path.isdir(pdir(name)):
        continue
    if not os.path.exists(os.path.join(pdir(name), 'package.json')):
        for sub in os.listdir(pdir(name)):
            queue.append(f'{name}/{sub}')
        continue
    seen.add(name)
    if name not in SKIP_DEPS:
        queue += deps_of(name)
for entry in os.listdir(root):
    path = os.path.join(root, entry)
    if entry.startswith('@'):
        if not os.path.isdir(path):
            continue
        for sub in os.listdir(path):
            full = f'{entry}/{sub}'
            if full not in seen:
                shutil.rmtree(os.path.join(path, sub), ignore_errors=True)
        if not os.listdir(path):
            os.rmdir(path)
    elif entry not in seen:
        if os.path.isdir(path) and not os.path.islink(path):
            shutil.rmtree(path, ignore_errors=True)
        elif os.path.lexists(path):
            os.remove(path)
print(f'closure: {len(seen)} packages kept')
PYEOF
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
