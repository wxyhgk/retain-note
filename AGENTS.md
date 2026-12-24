# 这个仓库

RetainPDF 的笔记软件 RetainNote：一个在本机写 Markdown 笔记的工具（编辑器、AI 面板、计算块、小程序……）。2026-11-02 搬进
RetainPDF 仓库的前端目录，2026-11-06 带着那边的历史拿回这里（之前这个仓库的最后一版是标签 `before-retainpdf`）。
笔记不在这里，在 `.retainnote-local.json` 指向的笔记文件夹里（见 [README](README.md)）。

- **改代码**：先读 [`docs/development.md`](docs/development.md)：目录、怎么接、测试怎么跑。
- **提新功能、借鉴别的项目之前**：先查 [`docs/features/`](docs/features/README.md)，已经有的别当成缺的；加了或删了功能顺手改它。
- **做完一件事**：在 [`docs/devlog/`](docs/devlog/README.md) 当月 CSV 补一行（`npm run devlog -- add …`）：为什么、验了什么、留了什么；现状别在那儿重复写。
- **解决问题后**，按 [`docs/dev/`](docs/dev/README.md) 的格式写 `YYYY-MM-DD-问题.md`，记下复现步骤、原因、修复和验证。同一问题后续有新证据就更新原文。
- **分支**：一件事一个分支，放在单独的 worktree 里改；作者说「合」才合进 main（`git merge --no-ff`），说「推送」才推送。
- **桌面版优先热更新**。向运行中的 RetainNote 交付改动时，按[模块发布指南](tools/hot-update/README.md)在本机只更新受影响的模块，默认不打整包、不重启。只改文档或测试无需发布。作者明确要求打包或重启时按要求执行。
  1. 用 `npm run hot -- list` 对照全部改动，确认当前宿主兼容且已配置匹配的发布公钥。若改动涉及 Electron、预加载桥、Milkdown 内核、共享协议、原生依赖等无法独立更新的部分，说明原因再走整包流程，打包时保留发布公钥。
  2. 先在隔离环境验证改动。用仓库外的现有[发布密钥](tools/hot-update/SECURITY.md)执行 `npm run hot -- publish <模块名> --key <private.pem>`。更新 `agent-host` 时等 AI 空闲交接，不强杀进程。
  3. 用 `npm run hot -- status <模块名> --key <public.pem>` 逐项确认 `active` 是本次发布号且 `pending` 为 0，再报告生效。异常时先查是否已自动回退，必要时用 `rollback` 回到上一版或 `restore` 恢复内置版，再次核对状态。
- **RetainPDF**：2026-11-06 起这里不再放 RetainPDF 的书库、阅读页（作者：书库很影响 RetainNote）；读书、翻译在 RetainPDF 里做。
  以前摘进笔记的段落还认得（`editor/retainpdf-source.ts`：右上角的出处标志，点了不开书）。
- **测试用独立的测试服务器**（`E2E_ISOLATED=1`，端口 4400 起），不要用开着的那个。
- **不要动作者开着的 RetainNote 服务器**（一般是 4321，`.retainnote-cache/server.json`；RetainNote.app 起的）：不要再开一个、停它、重启它或 `kill` 它，作者的 RetainNote 和 AI 对话都靠它。
- **不要碰作者的笔记**（`.retainnote-local.json` 指向的文件夹）：测试有自己的测试文章（`tests/e2e/fixtures/`、`tests/fixtures/`）。
- 仓库可能会公开：不要写进本机路径、用户名、主机名、密钥。
- 编辑器是 `third_party/milkdown`（Milkdown 的 fork，git submodule）：改它要在它自己的仓库里提交，再在这里提交 submodule 的新位置。
