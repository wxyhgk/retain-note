# RetainNote

RetainPDF 的笔记软件（2026-11-02 搬进 RetainPDF 仓库的前端目录，2026-11-06 拿回这个仓库）。一个在本机写 Markdown 笔记的工具，像 Notion：文章是普通的 Markdown 文件夹，RetainNote 用来写、整理、算、让 AI 帮忙。公式、分子结构、计算任务（xtb、CREST）、Gaussian/ORCA 输出、数据库、小程序都能放进笔记里。

> **项目目前仍处于初步阶段。** 功能和接口还在快速变化，可能会有不兼容的改动，也还没有为数据安全做完整保证。现在适合试用和围观，不建议直接用于重要的笔记。

代码在这个仓库，**笔记在另一个文件夹**（你自己的，比如一个 git 仓库）：RetainNote 打开那个文件夹，读写里面的 `blog/`。

## 安装桌面版

[Windows 安装向导](https://github.com/wxyhgk/retain-note/releases/latest/download/RetainNote-Setup.exe) · [macOS 安装包](https://github.com/wxyhgk/retain-note/releases/latest/download/RetainNote-mac.pkg) · [Ubuntu / Debian x64 安装包](https://github.com/wxyhgk/retain-note/releases/latest/download/RetainNote-linux-amd64.deb)

Windows 双击安装到当前用户。更新时，安装向导会请求正在运行的 RetainNote 保存笔记并退出。遇到不支持自动退出的旧版时，先保存工作，再确认是否强制退出。macOS 退出旧版后双击安装到「应用程序」。Linux 在下载目录执行 `sudo apt install ./RetainNote-linux-amd64.deb`。Windows 安装包尚未签名，macOS 安装包尚未签名或公证，系统可能会提示或阻止安装。

## 从源码运行前的准备

- Node.js 22.12 或更新（npm 自带）
- [pnpm](https://pnpm.io)：编辑器（Milkdown 的 fork）要用
- Rust（`cargo`）：RetainNote 的终端，以及 Mac 应用（`tools/retainnote-app`）
- 浏览器测试：`npx playwright install chromium webkit`
- 可选：Xcode（iPad 应用，`tools/retainnote-ipad`）；AI 功能要装 Claude Code、Codex 或 pi，或者在 RetainNote 里填 API key

## 第一次

```sh
git clone --recurse-submodules <RetainNote 的仓库> retainnote
cd retainnote
npm ci
npm run milkdown:setup        # 编辑器：拉取 submodule、安装、生成它的样式
npm run terminal:build        # 终端的后台程序（Rust）
```

告诉 RetainNote 笔记在哪里：在仓库根目录建 `.retainnote-local.json`（只在本机，不进 git）：

```json
{ "notes": "../my-notes" }
```

路径可以是相对这个文件夹的，也可以是完整路径；也可以用环境变量 `RETAINNOTE_NOTES_DIR`。笔记文件夹里放：

```text
my-notes/
├── blog/          文章，每篇一个文件夹（index.md、img/、assets/）
├── apps/          你自己的小程序（RetainNote 自带的在这个文件夹的 apps/）
├── templates/     页面模板
├── AGENTS.md …    给 AI 的写作约定、技能（.agents/skills/），AI 在这里干活时读
└── chats/ repos/ .retainnote-settings.json …   RetainNote 自己生成，别提交
```

没有配置时，RetainNote 使用当前文件夹（`blog/` 等已在 `.gitignore`）。

## 运行和测试

```sh
npm run retainnote:serve          # http://localhost:4321/retainnote
npm test                      # 单元测试和后端测试
E2E_ISOLATED=1 npx playwright test -c tests/e2e/playwright.config.ts   # 浏览器测试（自己起服务器，不碰你的笔记）
npx tsc --noEmit -p .         # 类型检查
```

## 文档

- [在服务器上部署多人共享](docs/public-sharing.md) · 公网 IP、HTTPS、端口映射和 Nginx 反向代理

- [RetainNote 怎么用](docs/retainnote.md)
- [开发和测试](docs/development.md)：目录结构、怎么跑测试、各部分怎么接起来
- [问题排查记录](docs/dev/README.md) 按日期和症状查找复现步骤、修复与回归测试。
- [给大模型用的接口](docs/ai-tools.md)：`retainnote` 命令和 MCP 服务
- [插件](plugins/README.md)
- [超长文章](docs/long-articles.md)：改编辑器时要守的性能规矩
