# Desktop builds（macOS / Windows / Ubuntu）

这个文件夹是 RetainNote 桌面应用的跨平台构建：把 Electron 壳（`tools/retainnote-electron`）打包成三个系统都能双击打开的应用，并把服务器（主服务和 AI 进程的生产构建 + 精简后的依赖闭包 + 内置 node + 终端二进制）暂存进应用内，机器上不需要装仓库、也不需要 node。

## 文件

| 文件 | 作用 |
|---|---|
| `build.mjs` | 编排：装依赖（根目录 + Electron 壳）→ electron-builder 打包（目标平台的 `dir`）→ 拷到输出目录 → 暂存 bundled 服务器 → macOS 浅签名 |
| `stage-bundled.mjs` | 把服务器打包进应用：拷贝 `src/packages/plugins/bin/apps/public`、精简的 `node_modules` 闭包（剪测试/源码图/未用包，agent 平台二进制不进包）、按语言预渲染的页面、esbuild 构建的主服务和 AI 进程、终端二进制、内置 node。拷贝保留相对软链原样（框架与工作区包的链接不能被改成构建机绝对路径） |
| `../../.github/workflows/desktop.yml` | GitHub Actions：三系统矩阵构建并上传 zip；推 `v*` tag 时自动发 Release |

## 本地构建

```sh
# 本机平台，bundled（默认）
node tools/desktop-build/build.mjs
# 指定目标与输出
node tools/desktop-build/build.mjs --target mac --out /tmp/RetainNote-build
# 只打包壳、不暂存服务器（运行时用构建时的仓库与系统 node）
node tools/desktop-build/build.mjs --no-bundled
# 依赖已装好时跳过 npm ci
node tools/desktop-build/build.mjs --skip-install
```

产物在 `tools/desktop-build/out/<target>/`：macOS 是 `RetainNote.app`，Windows/Linux 是 `RetainNote/` 文件夹（里面是可执行文件与 `resources/`）。macOS 日常用法仍是 `tools/retainnote-app/build.sh [--bundled]`——它现在只是调本脚本再把产物装到 `/Applications`（旧应用移入废纸篓）。

生产构建的 `server.mjs`、`agent-host.mjs` 和 `server-parts/` 由同一次构建生成。更新时要一起替换。主窗口和独立窗口按语言预渲染，启动时按当前设置选用。内置模板和配色文件跟着共享模块放在 `server-parts/` 里。

移动 Windows 目录包时请保留整个目录和目录链接。`node_modules/@blog` 下的工作区链接应通过相对路径指向包内的 `packages`。打包脚本会把 npm 在开发机创建的绝对目录链接转成相对路径。用 `node --test tools/desktop-build/stage-bundled.test.mjs` 检查移动后的解析结果。

## 应用在三个系统上的差异

- **macOS**：隐藏标题栏、红绿灯并入页面顶栏；应用在暂存后浅签名（ad-hoc；深签会对 Electron Framework 报 "unsealed contents" 失败，嵌套签名保留打包器原来的）。
- **Windows / Linux**：原生窗口边框与系统标题栏按钮；下载落到系统下载文件夹。
- **bundled 时的笔记位置**：`RETAINNOTE_NOTES_DIR` 未设时用系统「文档」目录下的 `RetainNote`（`app.getPath('documents')`），不存在则建。非 bundled 时用构建时烤进包的仓库路径（`RETAINNOTE_REPO` 环境变量优先），笔记是仓库 `.retainnote-local.json` 指的那份。

## 未做的事

Windows/Linux 的代码签名与公证没有配（CI 里是未签名包，首次打开会被系统拦一下，属预期）；Linux 只出了 unpacked 目录（`dir` 目标），要 AppImage/deb 再加 electron-builder 的 target 配置即可。构建机上需要 Rust（`retainnote-terminal` 的 cargo 构建，CI 里用 `dtolnay/rust-toolchain`）。
