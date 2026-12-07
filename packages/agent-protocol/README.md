# @blog/agent-protocol

AI 面板里一段对话的数据长什么样：**只有类型**，服务器（记下对话、发给页面）和页面（显示对话）共用这一份。

`Conversation.forkOrigin` identifies the source conversation and item for a forked conversation.
`ConversationRecord` is the current persistent format. `ConversationRecordRead` allows the metadata absent from older saved conversations to remain optional.

| 文件 | 内容 |
|---|---|
| `conversation.ts` | `Conversation`（一段对话：哪个 AI、状态、选项、用量……）、`ConversationOption`、`ConversationItem`（对话里的一条：作者的话 `user`、AI 的话 `message`、思考 `thought`、工具调用 `tool`、计划 `plan`、压缩 `compaction`、提问 `question`、请求许可 `permission`、提示 `notice`、停下 `stop`、出错 `error`（额度用完的带 `limit`：`UsageLimit`，几点恢复、到点接不接着做）、一轮改了哪些文件 `changes`、一轮之后问要不要记住的偏好 `memory`、`ImportableSession`（导入其他 AI 的对话时列出的一个会话））、`ToolContent`、`Subagent`、`ChangedFile`、`ConversationEvent`（跟随一段对话收到的事件：`all`、`item`、`append`、`gone`、`session`、`aside`、断线后接着收完漏掉的之后的 `resumed`、`lost`）、`TurnRecord`（一轮的记录，记在开始这一轮的 `user` 上：开始、结束、怎么结束的、哪个 AI 和模型、用了多少）、`TurnUsage`、`AsideRecord`（问问的记录，也记另一个 AI 看了的意见：`kind: 'opinion'`、`by`、`told`）、`OpinionBy`、`FoundConversation`、`FormField` / `FormSchema` |

规矩：
- 只放类型（`export type`），不放代码，不引用任何别的包。
- 前台（`src/retainnote/`）从这里 `import type`；`src/retainnote/api/conversations.ts` 也把它们转出，老代码照旧能从那里拿。
- `ServerConversationEvent` 是服务器发出的事件。`ConversationEvent` 还包含浏览器断线时生成的 `lost`。运行 `npx tsc --noEmit -p .` 会检查服务端的事件构造（`packages/agents/conversation-events.ts`、`transcript.mjs`）和前端的消费代码。
