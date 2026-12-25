# 笔记写作与 AI 协作

[AI 操作笔记验收](../testing-ai-notes.md)覆盖查找、写入、改写、待看、撤销和冲突保护。`npm run test:ai-notes -- full` 用本地模拟响应验证真实 OpenCode。另有 `model` 和 `guided` 两种模式，供本地模型自主选择工具，分别记录首次与追加提示后的结果。

## AI 问答的笔记写入核对

- **操作指引**　普通对话涉及笔记时，面板提醒 Agent 读取正文、区分同名页、读齐参考资料，写入后回读核对。只要求问答或预览时不应写入。OpenCode 等外部 Agent 可用只读 MCP 查找，并通过 `retainnote` 命令写入。Pi 可直接调用页面工具。
- **结果提示**　当对话内容表明需要写笔记或 AI 声称已写入时，RetainNote 在回答后检查本轮快照，回读匹配的页面。没有检测到写入、目标不符、回读时页面又变了、快照不完整时会出现提醒。请先查看目标页和改动记录，确认缺什么再决定是否继续。核对过程不调用模型、不自动补写。
- **范围**　根据用户文字、回答和页面上下文识别常见要求。能识别明确的当前页、单个页面地址和部分指定标题。单次最多核对 8 个候选页。名称相同、同一时间还有其他编辑、要求表达含糊时，无法仅凭快照判断改动归属。没有警告也不保证数字、语义或文风正确。
- **代码**　`src/retainnote/server/ai/note-workflow.mjs`、`note-write-check.mjs`、`assemble.mjs`、`packages/agents/agent-session.mjs`
- **测试**　`src/retainnote/server/ai/note-write-check.test.mjs`、`tests/e2e/ai-notes-flow.spec.ts`、`packages/agents/test/agent-sessions.test.mjs`

## 指定写作范围、参考页与常用指令

- **空白生成、段后续写**　在空行按空格或输入 `/ai` 选择「AI 写作」。把光标放在已有段落中按 Ctrl / ⌘ + J，点「段后续写」，会保留该段并在下一段前插入新内容。
- **改写**　选中文字后按 Ctrl / ⌘ + J 或点选区工具栏的「AI 改写」。普通段落内可以只改选中的几个字，也能选整段或整篇。跨段、代码块或无法无损定位时使用块级范围。整篇改写保留页面属性。
- **参考页**　选择最多 5 篇其他笔记。每篇正文的前 6000 个字符随指令发送给所选 AI。可勾选「在这篇笔记固定参考页」。修改指令后可在「常用指令」里收藏，最多 16 条。固定的页面标识和收藏保存在本机浏览器。
- **AI 小结**　第一次在正文末尾增加 `## AI 小结`，之后更新到下一个标题之前。仅识别这一个独立标题。重名、无材料或正文超过 60000 字时停止并提示。会记住本页上次成功生成小结时用的指令。小结按需更新。
- **草稿**　边生成边在选区附近显示 Markdown 草稿，点「停止」或按 Esc 取消。切换笔记会关闭写作框。生成期间正文或参考页有变化、连接中断、模型报错，都不会把草稿应用到笔记。旧版服务仍可一次返回完整结果。
- **审阅**　生成完成后在正文中对照原文和建议，逐处接受、拒绝，或使用顶部的全部接受、全部拒绝和重试。采纳后可用 Ctrl / ⌘ + Z 撤销。实时协同笔记先预览改写后的完整正文，再整体应用。
- **代码**　`src/retainnote/ai/inline-ai.ts`、`inline-targets.ts`、`writing-options.ts`、`src/retainnote/api/inline-stream.ts`、`packages/agents/inline-ai.mjs`、`src/retainnote/wiring/editor-ai.ts`、`src/retainnote/state/article-session.ts`
- **测试**　`tests/inline-targets.test.ts`、`tests/inline-stream.test.ts`、`packages/agents/test/inline-ai.test.mjs`、`tests/retainnote-session.test.ts`、`tests/e2e/inline-ai.spec.ts`、`tests/e2e/writing-workflow.spec.ts`

## 对话固定参考页与回答写回

- **怎么用**　在普通 AI 对话的输入框旁点「固定参考页」，最多选 5 篇。后续提问按现有 @ 提及方式给出笔记路径，AI 根据需要读取。固定范围属于当前对话，保存在本机。斜杠命令、群聊和回答审批问题不带这些固定引用。已排队的问题保留提交时选的页面。
- **写入笔记**　从回答操作栏打开「写入笔记」，预览 Markdown，选择新建页面或追加到已有页面。写入后可以打开笔记，点来源可回到原回答。追加后可撤销，页面又被改过则保留新改动。写入保留原有链接，需要导入图片时请用「插入到页面」。
- **整理整段对话**　「整理成笔记」通过预定的页面标识查找结果，未命中时由用户选择，避免按时间猜是哪一篇。
- **代码**　`src/retainnote/ai/panel/` 下的 `ReferencePages.tsx`、`panel-state.ts`、`AnswerNoteDialog.tsx`、`answer-note.ts` 和 `src/retainnote/wiring/ai-chat.ts`
- **测试**　`tests/ai-panel-state.test.ts`、`tests/answer-note.test.ts`、`tests/e2e/ai-goal-organize.spec.ts`、`tests/e2e/ai-chat-tidy.spec.ts`、`tests/e2e/writing-workflow.spec.ts`

## 多 AI 追问和一次性汇总

- **怎么用**　展开已完成的子任务，点「追问这个 AI」在原子会话中继续，沿用原有权限和模型限制。点「完成后自动汇总」可为当前轮安排一次汇总，在发送前可取消。主 AI 会收到已成功的结果，最多 8 份，合计截取 8000 字符。这个操作会多用一轮模型。
- **优先级**　主 AI 忙时等待，有新的用户问题、排队消息或任务被中止时暂停。进程重启后未发送的汇总要重新安排，无法确定是否已发出的要先检查主对话。不会因自动重试重复提交不确定的汇总。
- **代码**　`packages/agents/delegation-{manager,store,handoff}.mjs`、`src/retainnote/ai/panel/TeamCard.tsx` 和 `TeamCompare.tsx`
- **测试**　`packages/agents/test/delegation-*.test.mjs`、`packages/agents/test/keep-work.test.mjs`、`tests/e2e/ai-ask-several.spec.ts`、`tests/e2e/ai-delegations.spec.ts`

## 今日跟进

- **怎么用**　在「助手」旁打开「今日跟进」。可以继续有目标的对话、接着做未完成计划的下一步、检查待看笔记、查看已启用记忆里的近期日期、今日剩余定时任务和最近简报。点击只打开来源，不替用户发消息。
- **提醒**　「稍后 1 小时」「忽略」「恢复」只影响跟进列表。主动选了稍后的事项到期后在本机消息里合并提醒，尊重免打扰和提醒开关。过期、已完成或失效的来源不继续提醒。这个列表不调用模型，不向外部聊天渠道发消息。
- **代码**　`src/retainnote/server/notify/follow-ups.mjs`、`src/retainnote/server/routes/assistant.mjs`、`src/retainnote/shell/dialogs/FollowUpsDialog.tsx`
- **测试**　`src/retainnote/server/notify/follow-ups.test.mjs`、`tests/e2e/assistant-follow-ups.spec.ts`
