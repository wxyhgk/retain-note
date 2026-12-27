# 这个仓库

RetainPDF 的笔记软件 RetainNote：一个在本机写 Markdown 笔记的工具（编辑器、AI 面板、计算块、小程序……）。2026-11-02 搬进
RetainPDF 仓库的前端目录，2026-11-06 带着那边的历史拿回这里（之前这个仓库的最后一版是标签 `before-retainpdf`）。
笔记不在这里，在 `.retainnote-local.json` 指向的笔记文件夹里（见 [README](README.md)）。

- **改代码**：先读 [`docs/development.md`](docs/development.md)：目录、怎么接、测试怎么跑。
- **改前端**：读 [`DESIGN.md`](DESIGN.md)，复用设计变量和基础组件。检查明暗主题、键盘焦点、窄屏、减少动态效果和加载、空、失败状态。运行 `npm run lint:ui`，不要为新组件添加旧颜色例外。
- **提新功能、借鉴别的项目之前**：先查 [`docs/features/`](docs/features/README.md)，已经有的别当成缺的；加了或删了功能顺手改它。
- **做完一件事**：在 [`docs/devlog/`](docs/devlog/README.md) 当月 CSV 补一行（`npm run devlog -- add …`）：为什么、验了什么、留了什么；现状别在那儿重复写。
- **解决问题后**，按 [`docs/dev/`](docs/dev/README.md) 的格式写 `YYYY-MM-DD-问题.md`，记下复现步骤、原因、修复和验证。同一问题后续有新证据就更新原文。
- **自动合并、打包**。一件事一个分支，在单独的 worktree 里改。完成并验证通过后，自动将本次分支合入 `main`（`git merge --no-ff`），无需再等作者说「合」或「打包」。开了 PR 的，整套测试没有新增失败、也没有冲突后，直接在 GitHub 上合入 `main`（用合并提交，不 squash），无需另问。产品改动从合并后的 `main` 自动构建桌面包，保留原发布公钥和分发配置，输出到新目录，保留旧包供回退。只改文档或测试时无需打包发布。作者另有要求时按要求执行。
- **推送到 GitHub**。`main` 通过上面的 PR 自动合并更新。不经 PR 直接推 `main`、推标签，只有作者明确要求时才做。分支和标签都直接推到本项目的 GitHub 仓库（`origin`），无需检查或同步 GitLab。推送后核对 GitHub 上的提交和本次要求的标签。
- **运行中的桌面版优先热更新**。按[模块发布指南](tools/hot-update/README.md)在本机只更新受影响的模块。能全部热更新时同步生成桌面包，运行中的应用无需重启。
  1. 用 `npm run hot -- list` 对照全部改动，确认当前宿主兼容且已配置匹配的发布公钥。涉及 Electron、应用图标、预加载桥、Milkdown 内核、共享协议、原生依赖等无法独立更新的部分时，说明原因并自动走整包升级流程。
  2. 先在隔离环境验证改动。用仓库外的现有[发布密钥](tools/hot-update/SECURITY.md)执行 `npm run hot -- publish <模块名> --key <private.pem>`。更新 `agent-host` 时等 AI 空闲交接，不强杀进程。
  3. 用 `npm run hot -- status <模块名> --key <public.pem>` 逐项确认 `active` 是本次发布号且 `pending` 为 0，再报告生效。异常时先查是否已自动回退，必要时用 `rollback` 回到上一版或 `restore` 恢复内置版，再次核对状态。
- **RetainPDF**：2026-11-06 起这里不再放 RetainPDF 的书库、阅读页（作者：书库很影响 RetainNote）；读书、翻译在 RetainPDF 里做。
  以前摘进笔记的段落还认得（`editor/retainpdf-source.ts`：右上角的出处标志，点了不开书）。
- **整套测试在 GitHub 上跑，不占本机**。推分支、开 PR，`.github/workflows/test.yml` 会跑浏览器、单元和服务器测试，运行页的 Summary 列出新增失败；为测试推分支、开 PR 无需另问。已知的老失败记在 `tests/known-failures.txt`，修好就删掉那一行。本机只跑类型检查、`npm run lint:ui` 和正在改的那几条。没有新增失败再合并。
- **测试用独立的测试服务器**（`E2E_ISOLATED=1`，端口 4400 起），不要用开着的那个。
- **整包升级自动换版**。新包隔离验收通过后，核对旧桌面实例和它托管的服务（一般是 4321，`.retainnote-cache/server.json`）。等 AI 空闲、没有待审批请求或进行中的写入后，正常退出旧版，等它释放服务再启动新版，无需逐次请示。Windows 下用应用菜单的「退出」，关闭主窗口只会隐藏它。核对新版窗口、服务和 AI 是否就绪，启动失败时恢复旧版。不要强杀 AI 或服务，不要停独立运行的服务。除上述换版外，不要干预作者正在使用的服务或为它另起一个实例。
- **不要碰作者的笔记**（`.retainnote-local.json` 指向的文件夹）：测试有自己的测试文章（`tests/e2e/fixtures/`、`tests/fixtures/`）。
- 仓库可能会公开：不要写进本机路径、用户名、主机名、密钥。
- 编辑器是 `third_party/milkdown`（Milkdown 的 fork，git submodule）：改它要在它自己的仓库里提交，再在这里提交 submodule 的新位置。
