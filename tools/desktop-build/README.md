# Desktop builds（macOS / Windows / Ubuntu）

这个文件夹是 RetainNote 桌面应用的跨平台构建：把 Electron 壳（`tools/retainnote-electron`）打包成三个系统都能双击打开的应用，并把服务器（主服务和 AI 进程的生产构建 + 精简后的依赖闭包 + 内置 node + 终端二进制）暂存进应用内，机器上不需要装仓库、也不需要 node。

## 文件

| 文件 | 作用 |
|---|---|
| `build.mjs` | 安装依赖（根目录 + Electron 壳）→ `@electron/packager` 生成当前架构的应用目录→ 拷到输出目录 → 暂存 bundled 服务器 → macOS 浅签名 |
| `stage-bundled.mjs` | 把服务器打包进应用：拷贝 `src/packages/plugins/bin/apps/public`、精简的 `node_modules` 闭包（剪测试/源码图/未用包，agent 平台二进制不进包）、按语言预渲染的页面、esbuild 构建的主服务和 AI 进程、终端二进制、内置 node。拷贝保留相对软链原样（框架与工作区包的链接不能被改成构建机绝对路径） |
| `installer.mjs`、`windows.nsi` | 把完整应用制成 EXE、PKG 或 DEB，由当前平台生成对应安装包 |
| `../../.github/workflows/desktop.yml` | GitHub Actions 在三个系统上构建并验证安装包，推送版本标签后只发布这三个安装文件 |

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

生产构建的 `server.mjs`、`agent-host.mjs`、`bin/retainnote*.mjs` 中的 CLI 和 MCP 两个入口、内置插件的 `build.mjs` 和 `server.mjs` 以及 `server-parts/` 由同一次构建生成。更新时要一起替换。主窗口和独立窗口按语言预渲染，启动时按当前设置选用。内置模板和配色文件跟着共享模块放在 `server-parts/` 里。

移动 Windows 目录包时请保留整个目录和目录链接。`node_modules/@blog` 下的工作区链接应通过相对路径指向包内的 `packages`。打包脚本会把 npm 在开发机创建的绝对目录链接转成相对路径。用 `node --test tools/desktop-build/stage-bundled.test.mjs` 检查移动后的解析结果。

## 生成安装包

用全新的输出目录构建。版本采用 `v年.月.日.修订号`，推送标签时自动读取，普通分支构建默认为 `0.1.0.0`。每个平台需要 Rust 和上面的 Node 环境。

Windows 在 PowerShell 里运行以下命令。脚本会下载指定版本的 NSIS，核对 SHA-512 后解包到临时目录，也可以直接指定已有的 `MAKENSIS`。

```powershell
$env:MAKENSIS = & ./tools/desktop-build/nsis.ps1 -Destination (Join-Path $env:TEMP ([guid]::NewGuid().ToString()))
node tools/desktop-build/build.mjs --target win --installer --version v2026.12.26.2
./tools/desktop-build/verify-windows.ps1 -Installer tools/desktop-build/out/win/RetainNote-Setup.exe
```

安装到当前用户的 `%LOCALAPPDATA%\Programs\RetainNote`。点关闭按钮会隐藏主窗口。交互式升级找到同一安装目录、同一 Windows 会话的桌面窗口后，通过本机命名管道请求保存笔记，复核 AI 空闲后再请应用正常退出。若保存失败或有独立窗口，先处理再重试。旧版不支持此请求或进程没有响应时，向导询问是否强制退出，默认选「否」。请先保存工作，也可按 Alt，选择 RetainNote → 退出（Exit）。

安装前先看目标磁盘的空间，不够就说明需要多少、还剩多少，可腾出空间后重试。安装包不用 `/SOLID`：那样会先在临时目录解一整份，要两倍空间。`verify-windows-space.ps1` 用小的虚拟磁盘验这两点，需要管理员权限。

强退只针对刚刚确认的桌面进程，不结束进程树。静默安装和卸载需要先退出桌面版。安装器等待文件占用释放，核对后台进程和所属服务，只请求已失去服务的空闲 AI 自行退出。仍被占用时可原地重试。卸载仅按清单删除程序文件。

构建 Windows 安装包需要系统的 .NET Framework 4.x 64 位编译器，用来生成安装和卸载共用的检查程序。验收使用临时目录及 `/NOINTEGRATION`，跳过创建快捷方式和登记卸载信息。运行 `node --test tools/desktop-build/windows-upgrade.test.mjs` 覆盖后台占用检查。安装后验收还会在独立空库中模拟桌面退出。

macOS 在本机用 `pkgbuild`，Ubuntu 用 `dpkg-deb`，均执行 `node tools/desktop-build/build.mjs --installer --version v2026.12.26.2`。前者生成 `out/mac/RetainNote-mac.pkg`，装到 `/Applications`。后者在 x64 上生成 `out/linux/RetainNote-linux-amd64.deb`，装到 `/opt/retainnote`，并登记应用菜单。两个平台的内置服务状态和日志都在 Electron 当前用户数据目录下的 `.retainnote-cache`，笔记缓存仍随笔记库保存。

在仓库根目录运行 `node --test tools/desktop-build/*.test.mjs`。标签发布等待三端验证完成，GitHub 自带的源码下载链接由平台管理。

用安装目录的 `resources/node`（Windows 为 `resources/node.exe`）运行 `tools/desktop-build/verify-tools.mjs`。它在临时笔记库中用 CLI 创建、修改和预览，再从面板只读 MCP 回读。可用 Chrome 或 Playwright 浏览器时加 `--browser` 实测交互模块。Windows 必须在执行安装程序后再验一次，才能覆盖工作区链接展开的情况。

## 应用在三个系统上的差异

- **macOS**：隐藏标题栏、红绿灯并入页面顶栏；应用在暂存后浅签名（ad-hoc；深签会对 Electron Framework 报 "unsealed contents" 失败，嵌套签名保留打包器原来的）。
- **Windows / Linux**：原生窗口边框与系统标题栏按钮；下载落到系统下载文件夹。
- **bundled 时的笔记位置**：依次看 `RETAINNOTE_NOTES_DIR`、用户数据目录（macOS 为 `~/Library/Application Support/blog.retainnote.app`）里 `.retainnote-local.json` 的 `notes`（`{"notes": "笔记文件夹的路径"}`，重装不丢，文件夹不在时报错；Windows 暂不读它），都没有就用系统「文档」目录下的 `RetainNote`（`app.getPath('documents')`），不存在则建。非 bundled 时用构建时烤进包的仓库路径（`RETAINNOTE_REPO` 环境变量优先），笔记是仓库 `.retainnote-local.json` 指的那份。

## 签名

Windows 和 Linux 安装包未签名。macOS 应用保留临时签名，PKG 未签名，尚未办理 Apple 公证。系统可能提示或阻止安装。模块热更新的发布公钥仅用于验证模块，与安装包代码签名无关。
