# Desktop builds（macOS / Windows / Ubuntu）

这个文件夹是 RetainNote 桌面应用的跨平台构建：把 Electron 壳（`tools/retainnote-electron`）打包成三个系统都能双击打开的应用，并把服务器（主服务和 AI 进程的生产构建 + 精简后的依赖闭包 + 内置 node + 终端二进制）暂存进应用内，机器上不需要装仓库、也不需要 node。

## 文件

| 文件 | 作用 |
|---|---|
| `build.mjs` | 安装依赖（根目录 + Electron 壳）→ `@electron/packager` 生成当前架构的应用目录→ 拷到输出目录 → 暂存 bundled 服务器 → macOS 浅签名 |
| `stage-bundled.mjs` | 把服务器打包进应用：拷贝 `src/packages/plugins/bin/apps/public`、精简的 `node_modules` 闭包（剪测试/源码图/未用包，agent 平台二进制不进包）、按语言预渲染的页面、esbuild 构建的主服务和 AI 进程、终端二进制、内置 node。拷贝保留相对软链原样（框架与工作区包的链接不能被改成构建机绝对路径） |
| `../../.github/workflows/desktop.yml` | GitHub Actions：三系统矩阵构建并上传 zip；推 `v*` tag 时自动发 Release |

## 本地构建

使用 Node 22.12 或更高版本。根目录只使用 Electron 类型，桌面目录负责下载运行时。两边的锁文件都需要用 `npm ci` 验证。根目录 `.npmrc` 中的 `install-links=true` 让 npm 将本地 `DOMException` 适配器安装为普通文件，打包后无需访问源码目录。

外壳只需 Electron 和 Node 内置模块。打包时从独立目录收集编译结果、静态资源和运行元数据，生成 ASAR。macOS 图标和临时签名由同一打包流程处理。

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

Windows/Linux 的代码签名与公证没有配（CI 里是未签名包，首次打开会被系统拦一下，属预期）；Linux 生成可直接运行的应用目录。构建机上需要 Rust（`retainnote-terminal` 的 cargo 构建，CI 里用 `dtolnay/rust-toolchain`）。
