# AI 操作笔记验收

改过 AI 写作、工具、保存或审阅流程后，在仓库根目录运行 `npm run test:ai-notes -- full`。这套测试的核心检查是目标笔记实际写入了什么、修改是否能撤销，以及不该改的页面是否保持原样。

## 选择一轮测试

| 命令 | 检查范围 |
|---|---|
| `npm run test:ai-notes` | Node 测试和浏览器流程。无需安装 OpenCode 或登录模型 |
| `npm run test:ai-notes -- full` | 在标准流程中加入真实 OpenCode 命令行实测 |
| `npm run test:ai-notes -- node` | 仅跑笔记接口、保护机制和编辑器保存逻辑 |
| `npm run test:ai-notes -- browser` | 构建客户端，启动隔离服务，在 Chromium 中操作 AI 面板和编辑器 |
| `npm run test:ai-notes -- opencode` | 仅跑真实 OpenCode 和本地模拟模型 |

使用[开发环境](development.md)已有的 Node、依赖和 Milkdown 子模块。浏览器用 Playwright Chromium，Windows 上也可用已安装的 Chrome，或用 `E2E_CHROME_CHANNEL=chrome` 指定。完整流程需要本机有支持 `run --standalone` 的 OpenCode，包括 RetainNote 已自动下载的版本。缺少程序时完整流程会报错，不会静默跳过或自动下载。

[入口脚本](../scripts/check-ai-notes.mjs)清除继承的笔记路径和测试工作进程配置，强制 `E2E_ISOLATED=1`。浏览器测试用独立副本和端口，默认 4860，辅助服务使用该端口加 599。端口占用时设置其他 `E2E_PORT`，允许范围 4400 至 64936。无需退出桌面版。

## 逐项看结果

| 场景 | 通过条件 | 主要用例 |
|---|---|---|
| 查找和读取 | 页面树能区分同名页。搜标题、段落、反链，按大纲和章节读取。引用能定位到原文 | [笔记操作](../tests/retainnote-ops.test.ts)、[引用](../tests/e2e/ai-cite.spec.ts) |
| 当前页与附件 | 未附上时只提示当前页，明确附上时带入上下文，移除后下一轮不再携带 | [当前页](../tests/e2e/ai-open-page.spec.ts)、[附件](../tests/e2e/ai-attached-chip.spec.ts) |
| 新建和整理 | 新建子页、模板、改名、移动、拆分、合并、删除和恢复。重复创建只产生一篇 | [笔记操作](../tests/retainnote-ops.test.ts) |
| 查找后批量改写 | 面板代理经只读 MCP 搜索并读取同名目标，经 CLI 修改。第二处过期则两处都不写。成功后从待看列表打开，刷新后再次对照原始 Markdown | [NOTES-01](../tests/e2e/ai-notes-flow.spec.ts) |
| 选区与整篇 | 仅替换所选文字。取消、拒绝或参考页变化不写入。重做小结不重复插入 | [行内写作](../tests/e2e/inline-ai.spec.ts)、[写作流程](../tests/e2e/writing-workflow.spec.ts) |
| 回答转笔记 | 预览前后对照磁盘，新建、追加、撤销、回跳来源，整理整段对话。出现外部修改时禁止旧预览覆盖新内容 | [回答写入](../tests/answer-note.test.ts)、[写入与整理](../tests/e2e/ai-goal-organize.spec.ts) |
| 权限和冲突 | 面板 MCP 拒绝写入。文件工具不能破坏页面属性。重复请求、并发编辑和协同审阅按原有约定处理 | [文章保护](../src/retainnote/server/ai/article-guard.test.mjs)、[编辑器会话](../tests/retainnote-session.test.ts) |
| 数据库 | 查询、筛选、批量改属性和列。无效批次不能改动其他行 | [数据库工具](../src/retainnote/server/articles/database-tools.test.mjs) |
| 真实 OpenCode | 同一个临时工作区内连续执行新建、读取、两处替换、回读。每步都要有可解析的结果，最终文件须与预期逐字相符 | [NOTES-02](../tests/ai-notes/opencode.mjs) |

浏览器使用测试 ACP 代理，搜索、读取、写入和界面交互走真实实现。OpenCode 实测使用独立的临时用户目录和本地 Chat Completions 响应，工具选择和参数由测试指定。它能验证真实程序、系统 shell 和 RetainNote CLI 的配合。线上模型理解自然语言、独立选择工具和文章质量需要另行评估。

## 判定和排查

1. 看命令最后一行的 PASS 或 FAIL 和报告路径。每次运行单独写入 `.retainnote-cache/ai-notes/run-*/summary.json`，包含提交、运行模式、平台、文件、用例和阶段耗时。按 `stages[].tests[].status` 查看单项结果。
2. 任何阶段失败、缺少指定文件的通过记录、意外跳过或出现仅运行单项的浏览器测试，整轮失败。非 Windows 环境允许跳过专属 PowerShell 用例，并显示跳过数量。失败后仍继续独立阶段，浏览器不自动重试。
3. 浏览器错误详情在同目录的 `playwright.json` 和 `browser/` 截图。先对照实际请求、目标页、原始文件和操作后的文件，再检查待看与编辑器显示。不要只根据 AI 回复或工具的完成状态判断。
4. 修复后先单跑失败阶段，再跑完整流程。保留首次失败和复验结果，在[问题记录](dev/README.md)写明适用平台、触发条件和未测范围。
