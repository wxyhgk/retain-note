---
name: retainnote-package-size
description: 减小 RetainNote 安装包、改桌面打包脚本（tools/desktop-build、tools/retainnote-electron）、加新的 npm 依赖、加快安装或桌面版启动时用。讲体积花在哪、先减什么、每样怎么验证没减坏。
---

# 安装包怎么变小

> 做法来自读 [acpira](https://github.com/hotic/acpira) 的源码（提交 `6d64d94`，MIT）：这里只写思路，没有搬它的代码；真要搬，先保留它的版权声明。没有运行过它。标「acpira：」的路径在它的仓库里。
> RetainNote 的现状是 2026-12-28 看的，动手前先核对那个函数还是不是这样；做完一条，就把它改到「已经有的」。

## 体积花在哪（v2026.12.28.8，Linux，实测）

| | 装好后 | 安装包里（压缩后，约） |
|---|---|---|
| 服务器、依赖、界面 | 584 MB（其中 `node_modules` 377 MB） | 126 MB |
| Electron 主程序 | 191 MB | 68 MB |
| 单独的一份 Node | 119 MB | 35 MB |
| Electron 语言包 | 44 MB | 没单独量 |
| 全部 | 约 990 MB，32,419 个文件 | 238 MB |

acpira 同样条件是 59 MB 和 28 MB：用系统的浏览器内核（Tauri），后端是一个 Rust 程序，没有 `node_modules`。**我们不换框架**：换内核要在三个系统上重新适配编辑器，后端等于重写。

## 按价值从高到低（「估计」都没有真打包验证）

### 1. 只带运行时真正用到的依赖（估计装好后少约 190 MB）
- **现状**：`tools/desktop-build/stage-bundled.mjs` 的 `pruneClosure` 有一张手写的根包表，又把所有工作区包当作根，还用正则扫源码，界面和构建用的依赖都跟了进来。
- **做法**：以 esbuild 打包后**留在外面的 import** 为根，再加一张写明理由的动态加载白名单。
- **不能删**：vite、plugin-react（带 React 的小程序）、esbuild（改装）。
- **最容易漏**：按名字拼出来的 import、热更新的模块、直接从磁盘读的 `packages/`。

### 2. 不再单独带 Node（最多装好后少 119 MB，安装包少约 35 MB）
- **做法**：Electron 设 `ELECTRON_RUN_AS_NODE=1` 就能当 Node 用，服务器和 AI 进程用它跑。先做原型。
- **要验证**：`node:sqlite`、sharp、编译缓存；所有用 `process.execPath` 起的子进程；这个环境变量**不能漏进用户的终端和 AI 的命令**；macOS 程序坞不多出图标；Windows 升级时的占用检查。

### 3. 语言包只留要用的（估计装好后少约 42 MB）
- **做法**：打包后只留 `en-US`、`zh-CN`、`zh-TW`。macOS 是 `.lproj`，要另写，而且必须在签名之前删。
- **代价**：别的系统语言下，Chromium 自带的文字变成英文。

### 4. 清掉确实没用的文件
- **已知 bug**：`stage-bundled.mjs` 想删依赖里的 `test`、`fixtures` 目录，但 `walk` 遇到目录只往里走、不回调，这段从来没执行。量不大（Linux 约 1.4 MB，Windows 约 3.3 MB）。
- KaTeX 只留 woff2（约 0.8 MB），分享页已经这样做了（`server/sharing/guest-build.mjs`）。

### 5. 首屏少加载一些
- 主页面首屏 JS 约 6.2 MB。先出构建分析，再把首屏用不到的面板拆成单独的块。编辑器就是首屏，不拆。
- 拆出去的块在空闲时提前加载，否则第一次打开会闪。

### 6. 只减下载大小的，放最后
- Windows 换 LZMA：**不要加 `/SOLID`**，它会先往临时目录解约 1 GB，见 `docs/dev/2026-12-28-Windows安装到一半说无法写入文件.md`。装得会变慢，要量。
- 静态文件预先压缩：安装包本来就压缩，下载未必变小；每次都变的文件压了反而让增量更新变大。

## 加新依赖之前

1. 看它装好后多大、带进来几个别的包。
2. 只在构建时用的写进 `devDependencies`；界面用的让 Vite 打进去，不要留在运行时的 `node_modules`。
3. 用得少的功能用时再加载。

## 每次减完怎么验证

1. **按目录列大小**，和上一版比，贴进 PR。只看总大小发现不了「想删却没删」。
2. 跑 `tools/desktop-build/verify-tools.mjs`。
3. **三个系统的包各装一次再开**。必须试到：带 React 的小程序、改装、分享、导出 PDF、图片处理、搜索、终端、三种 AI、热更新。没试到的写明。
4. 量安装用时和「启动到能打字」，体积变小但启动变慢不算赢。

## 启动：已经有的

单实例、服务器和窗口同时启动、编译缓存、按语言预先画好页面、登录 PATH 在后台读。Windows 上「先藏窗口、好了再显示」会白屏，已改成先显示启动页，不要改回去（`docs/dev/2026-12-24-Windows桌面启动慢.md`）。
