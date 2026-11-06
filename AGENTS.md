# 这个仓库

RetainPDF 的笔记软件 Studio：一个在本机写 Markdown 笔记的工具（编辑器、AI 面板、计算块、小程序……）。2026-11-02 搬进
RetainPDF 仓库的 `frontend/studio`，2026-11-06 带着那边的历史拿回这里（之前这个仓库的最后一版是标签 `before-retainpdf`）。
笔记不在这里，在 `.studio-local.json` 指向的笔记文件夹里（见 [README](README.md)）。

- **改代码**：先读 [`docs/development.md`](docs/development.md)：目录、怎么接、测试怎么跑。
- **分支**：一件事一个分支，放在单独的 worktree 里改；作者说「合」才合进 main（`git merge --no-ff`），说「推送」才推送。
- **RetainPDF**：上传、翻译、书库、阅读器是 RetainPDF 的（retain-pdf 仓库，一般检出在这个仓库旁边）；Studio 经自己的服务器
  去调它的服务（地址在 Studio 的设置里，密钥不进浏览器）。阅读器、书库以后做成组件，从旁边的 retain-pdf 检出按路径装。
- **测试用独立的测试服务器**（`E2E_ISOLATED=1`，端口 4400 起），不要用开着的那个。
- **不要动作者开着的 Studio 服务器**（一般是 4321，`.studio-cache/server.json`；RetainPDF.app 起的）：不要再开一个、停它、重启它或 `kill` 它，作者的 Studio 和 AI 对话都靠它。
- **不要碰作者的笔记**（`.studio-local.json` 指向的文件夹）：测试有自己的测试文章（`tests/e2e/fixtures/`、`tests/fixtures/`）。
- 仓库可能会公开：不要写进本机路径、用户名、主机名、密钥。
- 编辑器是 `third_party/milkdown`（Milkdown 的 fork，git submodule）：改它要在它自己的仓库里提交，再在这里提交 submodule 的新位置。
