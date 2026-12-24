# Kettu 第二轮移植记录

2026-12-24 对照 RetainNote `5b5ffd64`（Windows out16）和 [Kettu `712ca393`](https://github.com/KettuAI/Kettu/tree/712ca393160ecd07994de581984d8ad3b295f76a)。先核对[功能目录](../features/README.md)和[第一轮 12 项](kettu-reuse.md)，再分别检查会话、Agent、工作区和终端。16 项均已接入。操作方法见 [AI 面板](../features/ai-panel.md)、[AI 设置](../features/ai-setup.md)和[工作区](../features/workspace.md)。这里保留下方的调研过程，便于以后查找上游对应逻辑。

## 已接入的范围

| 编号 | 功能和边界 | 主要实现 | 验证入口 |
|---|---|---|---|
| 1 | 附件保存、历史恢复复核磁盘内容。冲突可比较、重读、另存副本 | [文件管理](../../src/retainnote/server/files/file-manager.mjs)、[编辑器](../../src/retainnote/files/file-editor.ts) | [文件历史](../../src/retainnote/server/files/file-history.test.mjs)、[编辑弹窗](../../tests/e2e/file-editor.spec.ts) |
| 2 | AI 回答表格中的公式竖线，流式、分块和服务端共用 | [公式处理](../../packages/answer-text/table-math.ts) | [单测](../../tests/ai-table-math.test.ts) |
| 3 | 附件保留每行换行符和 UTF-8 BOM。不能可靠解码时保护原文件 | [换行记录](../../src/retainnote/files/file-line-breaks.ts) | [单测](../../tests/file-line-breaks.test.ts) |
| 4 | 主面板本机恢复排队文字，确认后复用原请求编号 | [本机队列](../../src/retainnote/ai/panel/panel-outbox.ts) | [队列恢复](../../tests/e2e/ai-waiting.spec.ts) |
| 5 | 多词筛选自己问过的问题，保留原位置 | [提问导航](../../src/retainnote/ai/panel/PromptNavigator.tsx) | [浏览器](../../tests/e2e/ai-annotations.spec.ts) |
| 6 | 按执行端时区预览未来三次时间，不创建任务 | [调度器](../../src/retainnote/server/ai/schedule.mjs) | [日期边界](../../src/retainnote/server/ai/schedule.test.mjs)、[表单](../../tests/e2e/automations.spec.ts) |
| 7 | 每个额外模型可有独立分工，继续只读 | [同时问](../../src/retainnote/ai/panel/AskAlso.tsx) | [分工](../../tests/e2e/ai-ask-several.spec.ts) |
| 8 | 回答、正文、文本附件多处批注并入草稿，发送后按快照清理 | [批注](../../src/retainnote/ai/panel/annotations.ts) | [选区与快照](../../tests/ai-annotations.test.ts)、[浏览器](../../tests/e2e/ai-annotations.spec.ts) |
| 9 | 回答表格展开、固定首列、多词筛选 | [表格弹窗](../../src/retainnote/ai/panel/TableExpand.tsx) | [浏览器](../../tests/e2e/ai-annotations.spec.ts) |
| 10 | 仅回退对话时可撤销改问，提交时复核版本。涉及文件仍需单独确认 | [会话](../../packages/agents/agent-session.mjs) | [面板](../../tests/e2e/ai-panel.spec.ts)、[并发](../../packages/agents/test/agent-sessions.test.mjs) |
| 11 | 上下文超限时保护原问题、暂停队列，手动取回或另开 | [错误分类](../../packages/agents/trouble-kinds.mjs) | [超限恢复](../../tests/e2e/ai-waiting.spec.ts) |
| 12 | 按当前对话文件夹统计历史用量，独立汇总不同币种 | [用量](../../src/retainnote/server/ai/ai-usage.mjs) | [移动、同名与未分类](../../src/retainnote/server/ai/ai-usage.test.mjs) |
| 13 | AI 面板工作表内的普通纵向柱形图、折线图、饼图。需要同表连续数据 | [图表读取](../../packages/office/sheet-charts.ts) | [正常、损坏与限制](../../tests/sheet-charts.test.ts) |
| 14 | 本机记住外部编辑器，服务端只接受检测到的编辑器 ID | [编辑器列表](../../src/retainnote/server/system/external-editors.mjs) | [启动与访问控制](../../src/retainnote/server/system/external-editors.test.mjs) |
| 15 | 主机按 xterm 已解析的字节数限流。达到 128 KiB 暂停，降至 32 KiB 恢复 | [主机](../../tools/retainnote-terminal/src/main.rs)、[客户端](../../src/retainnote/panels/terminal.ts) | [真实终端](../../src/retainnote/server/system/terminal-host.test.mjs) |
| 16 | 仅在 Shell 提供 OSC 133 标记后开放命令跳转，标出成功或失败 | [命令导航](../../src/retainnote/panels/terminal-commands.ts) | [标记、快捷键、缓冲区切换和裁剪](../../tests/e2e/kettu-ports.spec.ts) |

## 联合验证

2026-12-24 在 Windows 的独立工作树完成代码提交 `69339d96`。同一份 SSR 构建配合隔离 Chrome 跑通 18 个浏览器场景。Node 组合测试 204 项通过，依赖 Unix sh 的 1 项跳过。Rust 发布构建通过，3 项测试通过。Windows 实际终端另测 Git Bash 和系统命令解释器。全仓类型检查与基线逐条比对，仍有原来的 21 个错误。

跨时区复查发现[夏令时切换问题](../dev/2026-12-24-夏令时切换后定时任务间隔错误.md)，修复提交 `37c53bb0`。修复后调度、执行和用量专项 20 项通过。外部编辑器启动用了测试替身，尚未实际启动第三方应用。本轮没有构建或切换桌面安装包。

## 调研底稿

以下现状、行号、建议和小样对应移植前的 out16。上游版本和许可证说明见[第三方记录](../../THIRD_PARTY_NOTICES.md#kettu)。产品构建和运行无需检出参考仓库。

## 先处理保存、显示和恢复

### 1. 附件保存前检查外部改动

**复现。** 在临时笔记里用 [ArticleFileManager](../../src/retainnote/server/files/file-manager.mjs#L103) 写入 `assets/opt.py`，前两行是 `a = 1` 和 `b = 1`。编辑器把第一行改成 `a = 2`，模拟外部程序将磁盘第二行改成 `b = 2`。按当前编辑器调用 `upload(..., {replace: true})`，保存成功，磁盘第二行退回 `b = 1`。从历史可以读回 `b = 2`。

[编辑器](../../src/retainnote/files/file-editor.ts#L36)关闭时异步提交并销毁视图，[上传路由](../../src/retainnote/server/routes/article-files.mjs#L22)没带读取版本。Kettu 的 [saveOnce](../../third_party/kettu/src/renderer/src/stores/files.ts#L2383) 传版本，[write](../../third_party/kettu/src/agent-host/files.ts#L1740) 持锁复核，[预览界面](../../third_party/kettu/src/renderer/src/features/files/file-preview.tsx#L942)提供冲突处理。

**接入与验收。** 参照[正文保存](../../src/retainnote/server/articles/article-repository.mjs#L696)和[应用文件写入](../../src/retainnote/server/apps/app-data.mjs#L124)，以原始字节计算版本。替换与恢复历史按文件串行，冲突返回 409，保留草稿，允许比较、重读或另存。试双窗口、外部删除、弹窗被替换、同内容丢回执重发。进程内的锁管不到外部编辑器，写入前还要复核。

### 2. AI 回答表格保留公式中的竖线

**复现。** 用[服务端回答](../../src/retainnote/server/ai/answer-html.mjs#L75)相同的 `articleSyntax` 和 `answerLinkSyntax` 解析以下三列表格。

```markdown
| 名称 | 公式 | 说明 |
|---|---|---|
| A | $|x|$ | 绝对值 |
| B | $P(A|B)$ | 条件概率 |
```

前两行数据分别解析成 5 和 4 个单元格。解析前用 Kettu [maskTableMathPipes](../../third_party/kettu/src/shared/markdown-table-math.ts#L989)，分栏后用 [restoreTableMathPipes](../../third_party/kettu/src/renderer/src/features/session/markdown/maths.ts#L207)，两行均回到 3 格，中间节点为 `inlineMath`。普通公式 `$3x$` 和相邻两列金额 `$3`、`$5` 的解析结果保持不变。

**接入与验收。** 对照 Kettu 的[增量预处理](../../third_party/kettu/src/renderer/src/features/session/markdown/preprocess.ts#L52)，让 [display-blocks](../../packages/answer-text/display-blocks.ts#L33)、[客户端](../../src/retainnote/ai/ai-streamdown.tsx#L94)和服务端共用公式保护逻辑，仅处理展示用的副本。覆盖逐字输出、表头、代码围栏、转义竖线和换用预渲染结果。复制、拖进正文和存档必须得到原文。

### 3. 附件按行保留换行符

[文件编辑器](../../src/retainnote/files/file-editor.ts#L36)已能避免没改动就重写 CRLF，但编辑后使用归一化的 `doc.toString()`。同一份三行脚本，末尾分别是 CRLF、LF、CRLF，改首行一个数字后得到三个 LF。

在 CodeMirror 里试用 Kettu 的 [splitEditorText](../../third_party/kettu/src/shared/editor-text.ts#L91)、[createLineBreaksExtension 和 serializeEditorState](../../third_party/kettu/src/renderer/src/features/files/code-editor-line-breaks.ts#L200)，上述混排、CRLF 与 CR 混排且末行无换行、纯 CRLF 三份样本均只改变目标数字。

**接入与验收。** 读入时保存每行换行符，新增行用主导格式。测试粘贴多行、回车再删除、撤销重做、末尾空行和历史恢复。旧编码写回和 BOM 需另行处理，不能由换行测试推断。

### 4. 重启后找回主面板排队的消息

现有[面板队列](../../src/retainnote/ai/panel/panel-state.ts#L201)按会话存于内存。[服务端队列](../../packages/agents/agent-session.mjs#L461)已有持久化和恢复机制，但唤醒、停止时的行为与面板不同。已有的「重启后接着做」恢复被中断的当前轮，未发出的后续问题还有缺口。

Kettu 的 [queueOnce](../../third_party/kettu/src/agent-host/sessions.ts#L27828) 保存队列，[closedView](../../third_party/kettu/src/agent-host/sessions.ts#L10693) 恢复后暂停，[resumeQueue](../../third_party/kettu/src/agent-host/sessions.ts#L28895) 让用户继续。首版只接纯文字，保留顺序与请求编号，恢复时显示待确认。指定一端负责出队，另一端仅展示。测停止后重开、两窗口、下轮模型切换失败、回执丢失和结果未知，不能自动重复执行。

## 在现有界面增加入口

### 5. 只筛当前会话里我问过的问题

[提问导航](../../src/retainnote/ai/panel/PromptNavigator.tsx#L177)已能跳转，[Transcript](../../src/retainnote/ai/panel/Transcript.tsx#L569)有原位置和全文。可以在导航里加过滤框，按同一条提问内的多个词筛选，显示含命中词的片段。

试用 Kettu [queryWords 和 filterOutline](../../third_party/kettu/src/renderer/src/features/session/outline/filter.ts#L11) 时，仅替换未用到的日期格式依赖。查「配体 核磁」，三条提问中只有标题含「配体」、末段含「核磁」的那条命中，保留原索引 2。两词分别落在两条提问时不命中。验收还需覆盖加载更早消息、清空条件、折叠轮次跳转。

### 6. 先看定时任务接下来三次何时执行

Kettu [ScheduleField](../../third_party/kettu/src/renderer/src/features/routines/schedule-field.tsx#L195) 使用 [nextRuns](../../third_party/kettu/src/shared/schedule.ts#L531)。RetainNote [定时任务编辑器](../../src/retainnote/shell/dialogs/AutomationsDialog.tsx#L309)已有规则描述，保存后能看下一次执行时间。建议在保存前显示三次日期和服务器时区。

用本地 [ruleOf 和 nextRun](../../src/retainnote/server/ai/schedule.mjs#L40) 从 1 月 1 日起连续计算「每月 31 日 09:00」。2027 年得到 1 月 31 日、2 月 28 日、3 月 31 日，2028 年二月一项为 29 日。空星期列表返回 400。预览复用本地调度器即可，别引入另一套日历规则。验收跨午夜、夏令时、单次和文件监听任务，预览不能写入任务或触发模型。

### 7. 同时问多个 AI 时分别指定分工

例如主 AI 写结论，第二个只查数据和单位，第三个只查引用。现有 [AskAlso](../../src/retainnote/ai/panel/AskAlso.tsx#L156) 可分别选模型，但[发送时](../../src/retainnote/ai/panel/panel-state.ts#L709)给所有子 AI 同一个任务。Kettu [工作流启动](../../third_party/kettu/src/agent-host/workflow/engine.ts#L3104)将角色传给会话，[aheadText](../../third_party/kettu/src/agent-host/sessions.ts#L27269) 使用 [roleBlock](../../third_party/kettu/src/agent-host/roles/format.ts#L125) 加入分工。

在每个「也问」模型旁放可选分工，[委派路由](../../src/retainnote/server/routes/conversations.mjs#L78)按人构造任务。留空沿用原行为，分工不改变只读权限。测重试保留分工、重复请求改分工时报冲突、只把各自的额外要求发给对应子 AI。继续使用 out16 的手动交叉复核。

### 8. 多处批注合并为一次提问

普通引用可以有多条，当前[引用状态](../../src/retainnote/ai/panel/panel-state.ts#L1300)主要保存文本，[正文附加入口](../../src/retainnote/ai/panel/panel-state.ts#L1571)保留一个页面和选区。建议将「出处、原句、针对这句的问题」作为一条可编辑的批注。先从回答做起，再扩到附件和正文。

| 场景 | 上游入口 | 接入和验收 |
|---|---|---|
| 回答中选三处推导分别提问 | [findPassage](../../third_party/kettu/src/renderer/src/features/session/passage-range.ts#L133)、[commentsMessage](../../third_party/kettu/src/renderer/src/features/session/entries/reply-quote.ts#L26) | 保留消息 ID、偏移和上下文，复用 [goToItem](../../src/retainnote/ai/panel/Transcript.tsx#L792)。同一句出现两次时，批注第二句应跳回第二句。 |
| 对照两个附件批注不同的行 | [file-reviews](../../third_party/kettu/src/renderer/src/stores/file-reviews.ts#L107)、[file-review-actions](../../third_party/kettu/src/renderer/src/features/files/file-review-actions.ts#L9) | 接入[选中问 AI](../../src/retainnote/files/file-editor.ts#L152)和[行定位](../../src/retainnote/ai/panel/FileView.tsx#L541)。同名文件要区分页面与相对路径，重命名或行号漂移时提示复核。 |
| 正文通篇审稿 | [文档定位](../../third_party/kettu/src/shared/artifact-document-anchors.ts#L103)、[批注发送](../../third_party/kettu/src/renderer/src/features/artifacts/comment-send.ts#L17) | 先参照[编辑器装饰映射](../../src/retainnote/editor/code-wrap.ts#L68)随文档编辑移动选区。重开后用块及前后文复核，无法确认时保留原句，允许重新定位。 |

**两项实测。** 用 [snapshotSentComments](../../third_party/kettu/src/shared/artifact-comments.ts#L111) 对同一批注线程传两次，已发第 0 条被排除，待发第 1 条只入快照一次。随后追加第 2 条，原快照仍只有第 1 条。复用 out16 发送编号时，成功后只更新快照内的记录，失败保留本地意见。

用 `findDocumentAnchor` 测在旧段落前插一段，未改字时中英文都从偏移量 11 找到 26。中文句首「请检查」改为「请核对」后返回空，英文句首「Check」改为「Verify」仍命中。该函数的相似度按空白切词，中文长句可能只有一个词，直接移植会漏掉轻微修改。

### 9. 在窄侧栏里展开、筛选回答表格

现有[回答表格](../../src/retainnote/ai/ai-streamdown.tsx#L414)支持横滚和复制。out16 的缩放用于附件工作表。这里针对回答里的 Markdown 表格，在 [TableCopy 共用入口](../../src/retainnote/ai/panel/ServerAnswer.tsx#L254)增加展开按钮，复用 [tableRows 和 cellText](../../src/retainnote/ai/ai-markdown.ts#L385)。

参考 Kettu [TableExpandDialog](../../third_party/kettu/src/renderer/src/features/session/markdown/markdown-table.tsx#L455) 和 [tableRowSearchIndex](../../third_party/kettu/src/shared/markdown-table-columns.ts#L181)。多词可跨同一行的单元格匹配，列宽允许时固定首列。测跨行不误中，展开退出后保留滚动位置，复制全表不受筛选影响。建议先做第 2 项。

### 10. 改一改再问，发送前仍能撤销回退

现有[回退操作](../../src/retainnote/ai/panel/panel-state.ts#L745)确认后就调用服务端，[后续消息被截断](../../packages/agents/agent-session.mjs#L1019)。Kettu [恢复入口](../../third_party/kettu/src/renderer/src/features/session/composer/rewound-header.tsx#L14)允许在正式提交前 [putBackRewound](../../third_party/kettu/src/renderer/src/app/actions.ts#L1021)。

先支持仅回退对话的模式。保留原草稿，预览要编辑的位置，发送时核对会话版本再截断。测退出、关闭重开、两窗口并发、提交失败。涉及文件恢复时沿用现有确认流程。

### 11. 上下文溢出时保护原问题

本地 [pi](../../src/retainnote/server/ai/pi-agent.mjs#L235) 已有压缩逻辑，其他 Agent 的手动压缩入口也已存在。参考 Kettu [isContextOverflowError](../../third_party/kettu/src/agent-host/context-overflow.ts#L89) 和 [failTurn](../../third_party/kettu/src/agent-host/sessions.ts#L34880)，在[错误分类](../../packages/agents/trouble-kinds.mjs#L13)中识别上下文超限，保留原问题、暂停队列，根据模型能力给出压缩后继续或另开会话的入口。

首版由用户确认继续。已执行工具、改过文件或执行状态未知时不自动重放。测附件过大、限流、压缩失败、流式输出中途失败与真正的上下文溢出。

### 12. 按课题文件夹查看 AI 用量

Kettu [projectRows](../../third_party/kettu/src/renderer/src/features/usage/model.ts#L762) 按项目汇总。[本地用量记录](../../src/retainnote/server/ai/ai-usage.mjs#L38)已有会话 ID，查询时和[会话目录](../../src/retainnote/server/ai/chat-library.mjs#L119)关联，在[用量页面](../../src/retainnote/shell/dialogs/UsageSettings.tsx#L188)增加按文件夹查看。先按当前归属统计并明确标注，移动会话会改变历史分组。验证同名不同目录、删除、未分类、币种分列及总量守恒。

## 文件和终端

### 13. Excel 工作表内嵌图表

[表格解析](../../packages/office/sheet-parse.ts#L7)和[预览](../../src/retainnote/ai/panel/SheetView.tsx#L18)目前省略图表。Kettu 的 [Worker](../../third_party/kettu/src/renderer/src/features/files/sheet-worker.ts#L123) 调 [previewCharts](../../third_party/kettu/src/shared/xlsx-preview.ts#L36) 提取图表和已有单元格值，[查看器](../../third_party/kettu/src/renderer/src/features/files/sheet-viewer.tsx#L540)按锚点绘制。

建议先做单表连续区域的柱形、折线和饼图。限制解压量、图表数量与数据点数，按 out16 的缩放比例跟随单元格。测隐藏行列、没有缓存值的公式、损坏图表、切工作表和放大缩小。无法绘制时保留原表格并提示。独立图表工作表暂不纳入。

### 14. 记住打开脚本的外部编辑器

当前[打开方式](../../src/retainnote/files/file-open.ts#L10)已有内置、系统默认和文件管理器。Kettu [编辑器菜单](../../third_party/kettu/src/renderer/src/features/files/open-in-editor-menu.tsx#L21)连接 [桌面编辑器列表及打开逻辑](../../third_party/kettu/src/main/editors.ts#L525)。建议仅在桌面端显示检测到的编辑器，再次打开优先使用上一次选择。保留[已有路径校验](../../src/retainnote/server/routes/article-files.mjs#L84)，只接受受支持的编辑器 ID。测中文空格路径、卸载回退、未知 ID 和远程客户端。建议跟在第 1 项之后。

### 15. 终端长日志按显示速度限流

[Rust 端](../../tools/retainnote-terminal/src/main.rs#L237)已有 64 个缓冲块的有界通道，WebSocket 发送也会等待。[页面](../../src/retainnote/panels/terminal.ts#L251)把收到的字节交给 xterm，主机不知道有多少仍待解析。Kettu 在 [term.write 回调](../../third_party/kettu/src/renderer/src/features/terminal/xterm-registry.ts#L406)中确认已消费量，配合 [FlowControl](../../third_party/kettu/src/terminal-host/flow.ts#L11) 和[主机暂停与恢复](../../third_party/kettu/src/terminal-host/terminals.ts#L2018)。

**实测上游状态机。** 模拟单窗口，未确认量为 100,000 字符时继续，升到 100,001 时暂停，降到 5,000 时仍暂停，4,999 时恢复。RetainNote 传输原始字节，应按字节统一计量并重新测阈值。先用合成长日志测实际积压，再决定是否增加确认协议。暂停输出时仍须处理输入、关闭与尺寸变化。测慢渲染、跨包中文、断开重连和最后一批输出。尚无证据说明当前版本已有此类性能故障。

### 16. 终端按命令跳转，并标出失败

现有[终端查找](../../src/retainnote/panels/terminal-find.ts)按文字匹配。Kettu 的 [attachShellIntegration](../../third_party/kettu/src/renderer/src/features/terminal/shell-integration.ts#L36) 被动读取 OSC 133 标记，由 [xterm 注册逻辑](../../third_party/kettu/src/renderer/src/features/terminal/xterm-registry.ts#L307)接入，[键盘处理](../../third_party/kettu/src/shared/terminal-keys.ts#L235)调用跳转。

**实测上游逻辑。** 用 xterm 接口替身在第 10、20、40 行触发提示符标记，退出码为 0、2、0。视口起始行设为 25，向前和向后分别命中 20 和 40，状态依次为成功、失败、成功。没有标记时返回未跳转。尚未实测 Windows 默认 shell 是否提供这些标记。只在收到标记后显示入口，不改用户的 shell 配置。还要测回滚区裁剪、终端重置和快捷键冲突。
