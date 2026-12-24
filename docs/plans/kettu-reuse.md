# Kettu 功能对照与移植记录

2026-12-24 已把下列 12 项接入 RetainNote。使用说明见 [AI 面板](../features/ai-panel.md) 和 [工作区](../features/workspace.md)。各项沿用本地会话协议、编辑器和桌面工具，无需运行 Kettu。下表列出用于复查的入口。

| 使用场景 | 实现入口 | 回归测试 |
|---|---|---|
| 中文文本、表格预览，缩放与附件选区 | [解码](../../packages/office/preview-text.mjs)、[缩放](../../packages/office/sheet-zoom.ts)、[选区](../../src/retainnote/files/file-selection.ts) | [表格](../../tests/e2e/chat-file-office.spec.ts)、[编辑器](../../tests/e2e/file-editor.spec.ts) |
| 持续输出中查找、暂存多条草稿、跨宽度恢复段落 | [查找](../../src/retainnote/ai/panel/find-refresh.ts)、[草稿](../../src/retainnote/ai/panel/draft-stash.ts)、[阅读位置](../../src/retainnote/ai/panel/reading-place.ts) | [查找](../../tests/e2e/ai-panel-find.spec.ts)、[草稿与阅读](../../tests/e2e/chat-list-status.spec.ts) |
| 子任务改动提示、预约下轮模型、交叉复核 | [改动](../../src/retainnote/server/ai/delegation-steps.mjs)、[模型](../../packages/agents/agent-session.mjs)、[复核](../../src/retainnote/ai/team-review.ts) | [变更](../../src/retainnote/server/ai/delegation-steps.test.mjs)、[模型](../../packages/agents/test/agent-sessions.test.mjs)、[复核](../../src/retainnote/server/ai/team-review.test.mjs) |
| 终端查找、发送去重、缓存命中率提醒 | [终端](../../src/retainnote/panels/terminal-find.ts)、[回执](../../src/retainnote/server/ai/send-receipts.mjs)、[用量](../../src/retainnote/ai/panel/turn-words.ts) | [界面](../../tests/e2e/kettu-ports.spec.ts)、[回执](../../src/retainnote/server/ai/send-receipts.test.mjs)、[附带文件重发](../../tests/ai-panel-state.test.ts) |

## 移植前的调研

2026-12-24 对照 RetainNote `9ddef173` 和 [Kettu `712ca393`](https://github.com/KettuAI/Kettu/tree/712ca393160ecd07994de581984d8ad3b295f76a)。三个方向分别核对了会话界面、Agent 运行时和桌面工具。以下保留当时的实验、接入建议和验收依据。

## 先看四个做过独立实验的候选

| 优先顺序 | 用户能看到什么 | 可单独取出的部分 | 接入时还要解决什么 |
|---|---|---|---|
| 1 | Windows 中文日志能正常预览 | BOM 检测、严格 UTF-8、旧编码识别 | 截断、多字节边界、误判和手动选择 |
| 2 | AI 持续输出时，查找结果不会随每段文字重算 | 查找调度器、按消息定位的游标 | 复用现有高亮和折叠展开 |
| 3 | 表格缩放时鼠标仍指向同一个单元格 | 行列坐标换算与滚动补偿 | 接入虚拟表格和各工作表的阅读位置 |
| 4 | 网络断开后重发同一条消息，减少重复执行 | 按请求 ID 合并并发调用、复用成功回执 | 前后端协议及回执持久化需要一起设计 |

实验在 Windows、Node 24 下单独调用候选函数。实验时未启动 Kettu，使用移植前的 RetainNote 作对照。以下数字只描述实验输入和结果。

### 1. 中文日志及 CSV 预览

RetainNote 的 [chat-file-view.mjs](../../src/retainnote/server/ai/chat-file-view.mjs) 在 `look` 里先查前 8,000 字节有没有 NUL，再按 UTF-8 解码。带字节序标记（BOM）的 UTF-16 英文部分常含 NUL。[sheet-parse.ts](../../packages/office/sheet-parse.ts) 中有分隔符的 CSV、TSV 也按 UTF-8 解码。

用相同的四份合成文件分别调用 RetainNote 的 `look` 和 Kettu 的 `decodeText`。后者使用默认自动识别，测试时仅为相对导入 `./detect` 补了 TypeScript 后缀。

| 输入 | RetainNote 移植前结果 | Kettu 样例结果 |
|---|---|---|
| 带 BOM 的 UTF-16LE，含英文键名和中文日志 | 当作二进制 | 正确显示中文 |
| 带中文句子的 Windows CP936 日志 | 出现替换字符 | 识别为 GB18030，中文正确 |
| UTF-8 中文日志 | 正常 | 正常 |
| 含 NUL 且没有 BOM 的二进制样本 | 二进制 | 二进制 |

**接入建议**　先在 AI 文件只读预览中使用 [decode.ts](../../third_party/kettu/src/agent-host/text-encoding/decode.ts) 的 `decodeMarked`、`decodeAutomatic` 和 [detect.ts](../../third_party/kettu/src/agent-host/text-encoding/detect.ts) 的 `detectLegacyEncoding`。先认 BOM，再判二进制和 UTF-8。保留路径检查、512 KiB 读取上限和截断提示。短文本可能猜错，标明识别结果并允许切换。不要据此改写原文件。若扩展到表格 Worker，需先替换 Node 的 `Buffer` 操作。

**验收**　补测截断处半个汉字、UTF-16BE、短文本、坏 UTF-8 和含 NUL 的非文本，确认磁盘原始字节未变。上游有 [decode.test.ts](../../third_party/kettu/src/agent-host/text-encoding/decode.test.ts) 可参考。

### 2. 流式回答中的查找

[FindBar.tsx](../../src/retainnote/ai/panel/FindBar.tsx) 已支持跳到虚拟列表外和折叠内容中的命中。当前 `useMemo` 随消息数组或查询变化执行 `chatMatches`，查询变化后又在定位首个结果时调用一次。[chat-find.ts](../../src/retainnote/ai/panel/chat-find.ts) 已有消息 ID 和消息内序号。

**可拆出**　[find-schedule.ts](../../third_party/kettu/src/renderer/src/features/session/find/find-schedule.ts) 的 `scheduleFind` 无导入。输入停顿 120 ms 后首次查找，结果完成后如内容有变化，间隔 1 秒刷新。新变化不会无限推迟查找。借用 [find-occurrences.ts](../../third_party/kettu/src/renderer/src/features/session/find/find-occurrences.ts) 的 `resolveCursor` 思路，保留现有扁平命中数组。

**实测**　首次查询前及查询未完成时各发 100 次变化通知，合计执行两轮，无重叠。安排下一轮后调用 `stop`，没有再执行。列表头部插入 5 个匹配项后，原命中的全局序号从 3 变为 8，消息和消息内序号未变。

**验收**　先消除同一次查询的重复扫描，再测持续生成、快速换词、切换会话、关闭搜索和折叠展开。清空查询要立即撤销高亮。滚动时只更新可见标记，不能把可见行数当成总命中数。

### 3. Excel 与 CSV 缩放

[sheet-layout.ts](../../packages/office/sheet-layout.ts) 已能按行高列宽找到可见范围，[SheetView.tsx](../../src/retainnote/ai/panel/SheetView.tsx) 会按工作表保存像素位置。适合补充的是 [sheet-zoom.ts](../../third_party/kettu/src/shared/sheet-zoom.ts) 的 `buildScaledAxis`、`placeAt`、`positionOf`、`anchoredSheetScroll`。这一文件无运行时导入。

**实测**　构造 5,000 行、500 列、行高列宽不等且有隐藏列的表格。缩放依次经过 100%、110%、160%、70%、125%、100%，指针一直落在同一单元格的同一相对位置。回到 100% 时滚动位置误差小于 0.001 像素。

**验收**　在新布局绘制前修正滚动位置。测深滚动、隐藏行列、切工作表和输入法组合键，确认只在表格获得焦点时处理缩放。可参考 [sheet-zoom.test.ts](../../third_party/kettu/src/shared/sheet-zoom.test.ts)。

### 4. 消息重试去重

[面板消息](../../src/retainnote/ai/panel/panel-types.ts) 有 `Said.id`，但 [tellConversation](../../src/retainnote/api/conversations.ts) 没把该 ID 传给 [prompt 路由](../../src/retainnote/server/routes/conversations.mjs)。如果服务器已经接收消息而客户端没拿到回执，重试时服务端缺少识别同一次提交的依据。

**实测**　给 [sends.ts](../../third_party/kettu/src/agent-host/sends.ts) 的 `Sends.once` 接内存存储替身。同会话、同 ID 并发 20 次，工作函数执行 1 次。换会话同 ID 可独立执行。重新加载模拟存储后能复用回执，失败可重试，推进 8 天后旧记录失效。未模拟进程崩溃或真实磁盘写入失败。

**接入建议**　借用并发合并的部分，评估沿用 [IdempotencyLedger](../../src/retainnote/ops/idempotency-ledger.mjs) 的请求摘要和回执记录。普通发送、插话、委派要分开。重试沿用原 ID，用户主动再次发送相同文字要生成新 ID。同 ID 不同内容应报冲突。把接收消息和记回执之间的崩溃窗口列入测试，不能承诺所有故障下只执行一次。

## 另外八项先按源码评估

下面八项只做了静态对照。每行都列出已具备的能力和可以单独做的增量。

| 候选 | Kettu 可参考的代码 | RetainNote 接入点和验收边界 |
|---|---|---|
| 附件脚本选几行问 AI | [file-quote.ts](../../third_party/kettu/src/renderer/src/features/files/file-quote.ts) 的 `selectedPassage`、`lineRef`、`summarizePassage` | [文件编辑器](../../src/retainnote/files/file-editor.ts) 已用 CodeMirror。把选区、相对路径和行号交给 [attachText](../../src/retainnote/wiring/ai-chat.ts)，用户确认再发。处理未保存文本、末尾换行与长选区。 |
| 一次对话暂存多条未发草稿 | [prompt-stash.ts](../../third_party/kettu/src/shared/prompt-stash.ts) 的 `applySwapStashedPrompt`、`applyRestoreRemovedStashedPrompts` | [panel-drafts.ts](../../src/retainnote/ai/panel/panel-drafts.ts) 现有每个会话的当前草稿。增加按会话隔离的暂存项，不放进自动发送队列。先存好再换稿，容量满或有不支持的附件时保留原输入。 |
| 重开对话时跨宽度找回原段落 | [reading-block.ts](../../third_party/kettu/src/renderer/src/features/session/reading-block.ts) 的 `placeOf`、`findBlock` 和 [reading-position.ts](../../third_party/kettu/src/renderer/src/features/session/reading-position.ts) | [reading-place.ts](../../src/retainnote/ai/panel/reading-place.ts) 已记行键和像素。只对离底阅读后重开生效，按块序号及上下文区分重复段落，失配退回旧方法。避免落盘正文，不能影响贴底和用户主动上滚。 |
| 终端查找中文和自动折行 | [terminal-search.ts](../../third_party/kettu/src/renderer/src/features/terminal/terminal-search.ts) 的 `appendPhysicalRow`、`findMatchesInTerminal` | 两边都用 xterm 6。[终端](../../src/retainnote/panels/terminal.ts) 已有回滚和选区。先做字面查找，测双宽字符、折行、连续输出。只有终端聚焦时才接管与[全局搜索](../../src/retainnote/wiring/keys.ts)冲突的快捷键。 |
| 子任务目录外改动提示 | [workflow.ts](../../third_party/kettu/src/shared/workflow.ts) 的 `normalizeStepAllowedPath`、`matchesStepAllowedPath` | 用 [delegation-manager.mjs](../../packages/agents/delegation-manager.mjs) 的任务目录和 [agent-session.mjs](../../packages/agents/agent-session.mjs) 的变更记录提示人工核对。注意 Windows 大小写和同名前缀。并发编辑不能直接归因或自动回滚，路径匹配也不能充当权限控制。 |
| 本轮进行时选择下一轮模型 | [sessions.ts](../../third_party/kettu/src/agent-host/sessions.ts) 的 `applyPendingSwitchAfterTurn` 和 [队列测试](../../third_party/kettu/src/agent-host/sessions/queued-model-switch.test.ts) | [model-choice.ts](../../src/retainnote/ai/panel/model-choice.ts) 目前拒绝运行中切换。先限同一 Agent 和服务商，面板和服务端出队前统一应用最后一次选择。改回原模型即取消，切换失败暂停发送。 |
| 多 Agent 结论交叉复核 | [engine.ts](../../third_party/kettu/src/agent-host/workflow/engine.ts) 的 `joinReady`、[picks.ts](../../third_party/kettu/src/agent-host/workflow/picks.ts) 的 `reviewed` | 已有并行委派、完成通知及[手动汇总](../../src/retainnote/ai/panel/panel-state.ts)。只增加用户手动选择另一模型复核的入口。失败、重试和同时完成不能重复触发，不自动增加模型调用。 |
| 缓存命中率突降提示 | [prompt-cache.ts](../../third_party/kettu/src/shared/prompt-cache.ts) 的 `detectCacheDrop` | [TurnChrome.tsx](../../src/retainnote/ai/panel/TurnChrome.tsx) 已显示命中率。[usage-meter.mjs](../../packages/agents/usage-meter.mjs) 对缺报计数填 0，先区分缺报与实际为零。排除长输入稀释命中率的情况，没有可靠单价时不估算额外费用。 |

## 取源码与复用边界

在仓库根目录运行 `git submodule update --init --depth 1 -- third_party/kettu` 即可查看本次对照的版本。用 `git -C third_party/kettu rev-parse HEAD` 核对提交。子模块只供阅读，RetainNote 的构建和运行不依赖它。

- [已有功能](../features/README.md)和[第三方说明](../../THIRD_PARTY_NOTICES.md#kettu)已记录队列撤销、用量图表、消息时间、快捷键、输入框和对话列宽等。这些不再列为新增功能。
- RetainNote 使用 [MIT](../../LICENSE)。Kettu 声明 [AGPL-3.0-only](../../third_party/kettu/package.json)，另有 [LICENSE-EXCEPTION](../../third_party/kettu/LICENSE-EXCEPTION)。RetainNote 已记录作者允许引入 Kettu 代码，并记有当时的版本 `c60518f7`。实际引入新版文件前核对授权覆盖范围，按现有做法标注文件来源和版本。排除单独授权的 affectUI 组件。
- 初次调研增加了参考子模块和本文。后续移植按上表适配本地数据模型，使用合成文件和测试对话验收。
