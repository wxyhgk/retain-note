# 测试与运行验证地图

## 自动测试入口

| 范围 | 命令 | 覆盖说明 |
|---|---|---|
| 本机单元与服务端 | `npm test` | 依次运行 `npm run test:unit` 和 `npm run test:server`。前者覆盖仓库通用、包与插件的 TypeScript 单测，后者覆盖服务端、文章、包与插件的 JavaScript 单测。 |
| AI 能力分阶段验收 | `npm run test:ai-capabilities -- <阶段>` | [验收脚本](../../scripts/check-ai-capabilities.mjs) 提供 `baseline`（默认）、`phase1`、`phase2`。每档跑 Node 与隔离 Chromium、WebKit，并核对要求的用例。基线含能力、通知、Pi 和 UI 基础；第一阶段加控制树与权限治理；第二阶段加文件权限验收。输出在 `test-results-ai-capabilities/`。 |
| 浏览器 E2E | `E2E_ISOLATED=1 npm run test:e2e` | 等同于在隔离模式运行对应的 [Playwright 配置](../../tests/e2e/playwright.config.ts)。[测试服务器](../../tests/e2e/server.mjs) 使用独立服务地址、临时代码根与测试文章，可指定用例路径或浏览器。 |
| Rust 终端 | `npm run test:terminal` | 运行 Rust 终端 crate 测试。服务端另有[宿主包装与终端票据测试](../../src/retainnote/server/system/terminal-host.test.mjs)，其中需实际终端二进制的用例在未构建时会跳过。 |
| Electron 桥模块 | `node --test tools/retainnote-electron/src/{browser-tabs,browser-cdp,cdp-bridge}.test.ts` | 覆盖隔离会话分区、CDP 操作和本机桥协议。 |

## 记录验证结论

功能状态使用「已有／部分／未实现」。验证单独注明具体命令、结果和环境。只读过代码或测试文件时写明证据范围；需要真机、真实 Provider 或账号且未实测时标为「未验证」。

- Chromium 和 WebKit 用例覆盖其各自运行环境。Tauri 的原生窗口、WKWebView、系统权限与救援入口需在 [macOS 宿主](../../tools/retainnote-app/) 检查。
- Electron 桥模块的测试覆盖协议和操作边界。真实浏览器登录分区、原生窗口与控制流程需在 [Electron 宿主](../../tools/retainnote-electron/) 检查。
- 远程配对自动化测试覆盖代理服务。[iPad 客户端](../../tools/retainnote-ipad/) 的扫码、证书校验及断线重连需在设备上检查。
- 假 Agent、受控 OCR 或模拟外部服务验证各自接线。真实工具选择、计算环境和外部账号投递需单独验证。

端到端测试使用隔离服务、临时数据与 fixtures。仓库的完整约定见[开发指南](../development.md)。

## 本轮核实实际跑过的验证

2026-12 系统地图核实时，在与文档同一代码基线上按领域跑了定向单测。工作区未装依赖，临时把同一提交的依赖目录链接进来，跑完即删，不进 git；没有启动或使用作者在用的 RetainNote 服务，用临时笔记根和回环测试服务。

| 领域 | 命令形式 | 结果 |
|---|---|---|
| AI 与内容 | `node --test`（`packages/agents/`、`server/ai/`、`capabilities/`、`agent-process/`、`articles/`、`files/`、`drive/`、`semantic/`、`notion/`、`web/` 等各领域文档「验证入口」列出的 `*.test.mjs`）与 `node --experimental-strip-types --test`（`packages/document/test/*.test.ts` 及文中引用的 `tests/*.test.ts`） | 788 项通过，0 失败 |
| 扩展与运行时 | `RETAINNOTE_NOTES_DIR=<临时目录> node --test --test-reporter=tap`，覆盖 `server/apps/`、`remote/`、`collab/`、`notion/`、`notify/`、`packages/kernel/test/`、`packages/process/test/`、`packages/compute/test/`、`plugins/job/test/`、`system/`、`capabilities/`、`ops/` 与 `tools/retainnote-electron/src/*.test.ts` | 286 项中 285 项通过，0 失败，1 项跳过（`terminal-host.test.mjs` 中需要 Rust 终端二进制的用例，未构建） |
| 扩展与运行时补跑 | 同上，`server/mods/mods`、`ai/chat-filing`、`notify/automation-notices` 三个测试文件 | 24 项通过，0 失败 |
| 文档自身 | 相对链接与锚点解析、状态列用词、禁止内容（本机路径、用户名、主机名、端口、密钥）扫描 | 0 处失效，状态列只有「已有／部分／未实现」，禁止内容 0 处 |

复跑时注意：给整组服务端测试统一设 `RETAINNOTE_NOTES_DIR` 会盖掉 `pi-agent.test.mjs` 自己的笔记根，使其中一项假失败；单跑该文件、不设这个变量即可通过。

本轮**没有跑**：浏览器 E2E（`E2E_ISOLATED=1 npm run test:e2e`）、`npm run test:ai-capabilities`、`npm run test:terminal`（Rust 全套）、任何真机与真实账号。文中只靠这些才能证明的结论都写了「本次未跑」或「未验证」。

## 只有代码依据或只有 e2e 的条目

各领域文档「验证」一栏里，每个引用的测试文件都至少有一个用例测到该行所述行为；测不到的，在该格里写明「只有代码依据」或「只有 e2e（本次未跑）」。汇总如下。

只有代码依据，没有任何测试：

- 受管文件拦截（`server/ai/protected-files.mjs`）。`bash-sandbox.test.mjs` 测的是 OS 沙箱里的 shell 碰不到受保护文件，属于另一层。见 [上下文与安全](ai/context-and-safety.md)。
- 对话列表的拖动顺序（`chats/order.json`）。见 [Agent 接入与对话](ai/agents-and-conversations.md)。
- 排队超限返回 429、超字节返回 413；群聊收到非纯文字返回 400；休眠里「空闲 10 分钟」这个数值（唤醒 3 个、后台保留 4 小时由 `keep-work.test.mjs` 测了）。见 [Agent 接入与对话](ai/agents-and-conversations.md)。
- 语义搜索的路由层把空的 `kinds` 交给默认值（默认只搜 page 与 drive 本身由 `semantic-index.test.mjs` 测了）。见 [搜索、资料库、附件与网页](content/search-and-files.md)。
- 实时协同页面上 AI 改动与恢复历史版本「不逐处审阅」。见 [保存、历史与撤销](content/change-safety.md)。
- 导入小程序包的特权桥接在窗口里的接线：门禁函数有单测，窗口调用有缺口。见 [小程序运行时](extensions/mini-apps.md)。

只有 e2e（本次未跑）：

- AI 改了正开着的文章、这一轮做完逐处过目（`ai-panel.spec.ts`、`chat-page.spec.ts`）。
- 编辑器按篇保留撤销栈（`article-undo.spec.ts`、`switch-articles.spec.ts`）。
- 编辑器逐项块功能（见 [docs/features/editor.md](../features/editor.md)）。
- 页面右侧目录（`layout.spec.ts`、`outline-drag.spec.ts`）。
- 「全部页面」表格与看板（`database.spec.ts`）。
- 实时协同页面上 ⌘Z 只撤自己打的（`collab.spec.ts`）。

## 未验证清单

以下结论只核对了源码和替身测试，不得写成「已有」的已验证行为：

- WKWebView 真机（独立窗口、Tauri 侧栏）；Electron 原生窗口里的登录与 AI 动作。
- 真实 QQ、Telegram 投递；真实 Notion 账号与冷门块；真实 embedding 服务。
- 真实 ACP Agent 与模型的工具选择；真实 macOS 沙箱行为。
- iPad 实机扫码、配对、重连与撤销。
- 第三方小程序包的分发与跨设备打开；导入包在实际窗口里的特权调用。
- 两台机器之间的对话接力。
- 桌面宿主的救援与恢复模式实机流程。
- 长文章性能。
- 真实 OCR、外部计算环境，以及简报和对话整理所用的真实模型。
