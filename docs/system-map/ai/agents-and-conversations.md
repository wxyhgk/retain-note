# Agent 接入与对话生命周期

## 能力与状态

| 能力 | 状态 | 前端入口 | 后端模块 | 持久化 | 验证 |
|---|---|---|---|---|---|
| 经 Agent Client Protocol 管理外部 Agent：内置预设 Claude Code、Codex、DeepSeek、OpenCode，另可从 ACP 官方目录接入更多 | 已有 | 设置 › AI（`shell/dialogs/ModelsSettings.tsx`）、AI 面板模型菜单 | `server/ai/agent-settings.mjs`（`AGENT_PRESETS`）、`server/ai/acp-agent-catalog.mjs`、`acp-agent-installer.mjs`、`packages/agents/agent-sessions.mjs` | 设置文件里的 Agent 开关与目录接入记录 | `agent-settings.test.mjs`、`acp-agent-catalog.test.mjs`、`acp-agent-installer.test.mjs`；e2e `ai-config-center.spec.ts`。真实 Agent 的登录与工具选择：未验证 |
| Pi 不经子进程适配器，在 AI 进程内用 Pi SDK 跑（进程归属见 [架构](../architecture.md#主要所有权)） | 已有 | 同上 | `server/ai/pi-agent.mjs`、`server/agent-process/launcher.mjs`、`src/retainnote/agent-host.mjs` | Pi 自己的会话目录（Pi 的默认位置）+ `chats/<id>/` | `pi-agent.test.mjs`、`agent-process.test.mjs` |
| 对话条目、工具调用、思考、计划、许可请求、问题、压缩、子 Agent 状态统一映射成 Transcript | 已有 | `ai/panel/Transcript.tsx`、`Items.tsx` | `packages/agents/transcript.mjs`、`packages/agent-protocol/conversation.ts` | `chats/<id>/ai/conversation.json` | `transcript.test.mjs`、`agent-sessions.test.mjs` |
| 对话持久化：完整记录 + 可当页面读的 `index.md` + 拖动顺序 | 已有 | 左栏对话列表（`shell/ChatList.tsx`） | `packages/agents/chat-store.mjs`、`session-record.mjs` | `chats/<id>/index.md`、`chats/<id>/ai/conversation.json`、`chats/order.json` | `chat-store.test.mjs`（记录与 `index.md`）；e2e `ai-panel.spec.ts`、`chat-page.spec.ts`。拖动顺序（`chats/order.json`）只有代码依据（`chat-store.mjs`），无测试 |
| 订阅：先发快照，再跟随事件；断线后按 `Last-Event-ID` 或 `since` 只补漏掉的 | 已有 | `ai/panel/panel-events.ts`、`api/conversations.ts` | `routes/conversations.mjs`（`GET /conversations/:id/events`）、`packages/agents/conversation-events.ts` | 无（游标在内存） | `conversation-events.test.mjs` |
| 服务重启后读回；中断轮次在 24 小时内自动接着做，5 分钟内最多 3 次（避免反复拖垮服务）；额度用完到点接着做 | 已有 | 设置 › 通用「重启后接着做」、AI 面板额度卡（`Docks.tsx`） | `agent-sessions.mjs`（`goOnAfterRestart`、`RESTART_WITHIN`、`RESTARTS_MAX`）、`going-on.mjs`、`usage-limits.mjs` | 同上 | `agent-sessions.test.mjs`（重启后读回）、`keep-work.test.mjs`（重启接着做的次数与 24 小时窗口、额度到点续做）、`conversation-resume-route.test.mjs`；e2e `ai-panel-keep-work.spec.ts` |
| 忙碌时发送：可插话（`steer`，取决于 Agent）或排队；排队消息随对话持久化，重启后可继续发 | 已有 | `ai/panel/Composer.tsx`（排队条）、`panel-state.ts` | `agent-session.mjs`（`queuePrompt`、`resumeQueuedPrompts`）、`routes/conversations.mjs`（`/prompt` 的 `queue`、`/queue/:prompt/cancel`、`/queue/resume`） | `conversation.json` 的 `queuedPrompts` | `agent-sessions.test.mjs`（排队、随对话恢复、取消）、`prompt-queue-routes.test.mjs`（路由）；`tests/ai-panel-state.test.ts`（插话与排队的面板行为） |
| 导入 Claude Code、Codex、Pi、OpenCode 的本机会话 | 已有：接回原 Agent 会话的方式因来源而异 | AI 面板菜单「导入其他 AI 的对话」（`shell/dialogs/ImportChatsDialog.tsx`） | `packages/agents/session-import.mjs`、`session-importers.mjs` | 导入后进 `chats/` | `packages/agents/test/session-import.test.mjs`、`server/ai/session-import.test.mjs`；e2e `import-chats.spec.ts` |
| 对话目标（`/goal`）、重试/继续、回到某处改一改再问（rewind）、另开对话（fork）、切换 Agent、交接摘要、附件、@ 其他对话、问问 | 已有 | `ai/panel/`（`Composer.tsx`、`Items.tsx`、`Aside.tsx`） | `goal.mjs`、`handoff.mjs`、`attachments.mjs`、`ai-aside.mjs`、`routes/conversations.mjs`（`/goal`、`/again`、`/rewind`、`/fork`、`/switch`） | 对话内条目 | `goal.test.mjs`、`handoff.test.mjs`、`ai-aside.test.mjs`、`agent-sessions.test.mjs`（回退、fork）、`tests/ai-panel-state.test.ts`（回到这里、换 AI、重试）；e2e `ai-panel.spec.ts` |
| 子 Agent 与委派：Pi 的子代理；任一 Agent 用 `delegate_to_agent` 把任务交给别的 Agent（外部 Agent 经 MCP 拿到委派工具） | 已有 | 时间线上的委派行（`ai/panel/activity/delegate-rows.tsx`）、Pi 子代理卡（`ToolItems.tsx`） | `packages/agents/delegation-manager.mjs`、`delegation-store.mjs`、`server/ai/delegation-tools.mjs`、`routes/agent-delegation.mjs` | `chats/delegations.json` | `delegation-manager.test.mjs`、`delegation-store.test.mjs`、`delegation-tools.test.mjs`、`agent-delegation.test.mjs`；e2e `ai-delegations.spec.ts`、`ai-subagents.spec.ts` |
| 同一轮同时问几个 Agent（「也问」，回答以页签呈现，可并排、汇总） | 已有：基于委派，与群聊无关 | `ai/panel/AskAlso.tsx`、`AlsoTabs.tsx`、`TeamCompare.tsx` | `routes/conversations.mjs`（`POST /conversations/:id/delegations`）、`delegation-manager.mjs` | `chats/delegations.json` + 各自的对话 | `tests/ai-panel-state.test.ts`、`tests/ai-turns.test.ts`；e2e `ai-ask-several.spec.ts` |
| 群聊：几个 Agent 在一个对话里轮流说 | 部分：只接受纯文字，不带上下文、图片、文件、引用 | AI 面板顶栏显示轮次与发言者 | `packages/agents/group-chat-manager.mjs`、`group-chat-runner.mjs`、`group-chat-scheduler.mjs`、`routes/conversations.mjs`（`POST /group-chats`） | `chats/` | `group-chat-manager.test.mjs`、`group-chat-runner.test.mjs`、`group-chat-scheduler.test.mjs`、`group-chat-routes.test.mjs`（建群与发纯文字）。拒绝非纯文字只有代码依据（`routes/conversations.mjs`），无测试 |
| 对话在两台 RetainNote 之间接力（导出包 / 导入包） | 已有 | `retainnote` 命令 | `packages/agents/conversation-clone.mjs`、`routes/conversations.mjs`（`/clone-bundle`、`/import-bundle`） | 导入后进 `chats/` | `conversation-clone.test.mjs`、`conversation-clone-routes.test.mjs`、`tests/retainnote-session-clone-cli.test.ts`。跨机器实测：未验证 |
| 空闲 Agent 休眠：最多 3 个空闲对话保持唤醒、空闲 10 分钟休眠；仍有后台子进程的保留至多 4 小时 | 已有 | — | `agent-sessions.mjs`（`AWAKE_MAX`、`IDLE_SLEEP`、`BACKGROUND_KEEP`）、`background-work.mjs` | — | `agent-sessions.test.mjs`（休眠后唤醒）、`keep-work.test.mjs`（只保留最近 3 个唤醒；有后台进程的不休眠、不占名额，超过 4 小时即停）。「空闲 10 分钟」没有按数值测，只有代码依据 |

## 模块入口

- 通用会话：`packages/agents/agent-sessions.mjs`、`packages/agents/agent-session.mjs`
- 持久化与类型：`packages/agents/chat-store.mjs`、`packages/agents/session-record.mjs`、`packages/agent-protocol/`
- Agent 设置和目录：`src/retainnote/server/ai/agent-settings.mjs`、`src/retainnote/server/ai/acp-agent-catalog.mjs`、`src/retainnote/server/ai/acp-agent-installer.mjs`
- Pi：`src/retainnote/server/ai/pi-agent.mjs`、`src/retainnote/server/ai/pi-child.mjs`（Pi 扩展再起的子进程）
- AI 进程：`src/retainnote/agent-host.mjs`、`src/retainnote/server/agent-process/`、`src/retainnote/server/rpc.mjs`
- 委派与群聊：`packages/agents/delegation-manager.mjs`、`packages/agents/group-chat-manager.mjs`
- HTTP/SSE：`src/retainnote/server/routes/conversations.mjs`、`src/retainnote/server/routes/agent-delegation.mjs`
- UI：`src/retainnote/ai/panel/`、`src/retainnote/wiring/ai-chat.ts`

## 接口契约

- 页面与 AI 进程只经 `/api/retainnote/conversations/*` 等 `AI_PREFIXES` 下的路由交互；这些接口给 RetainNote 自己用，不承诺稳定。
- `POST /conversations/:id/prompt` 返回 202；`queue: true` 且对话在忙时返回 `{ queued, queueId, pendingCount }`，排队条数超限返回 429，单条或总量超过字节上限返回 413（这两条只有代码依据，无测试）。群聊对话只收纯文字，带其它字段返回 400（只有代码依据，无测试）。
- 事件流每条带游标作为 SSE id，重连只补发游标之后的事件。

## 验证入口

- `packages/agents/test/agent-sessions.test.mjs`、`chat-store.test.mjs`、`conversation-events.test.mjs`、`transcript.test.mjs`、`keep-work.test.mjs`
- `src/retainnote/server/ai/pi-agent.test.mjs`、`acp-agent-catalog.test.mjs`、`prompt-queue-routes.test.mjs`、`conversation-resume-route.test.mjs`
- `src/retainnote/server/agent-process/agent-process.test.mjs`、`src/retainnote/server/ai-boundary.test.mjs`
- e2e：`tests/e2e/ai-panel.spec.ts`、`ai-panel-keep-work.spec.ts`、`import-chats.spec.ts`、`chat-page.spec.ts`（需隔离测试服务器，本次未跑）

## 当前边界

- 各 Agent 的工具、插话、图片和运行时依赖由协议与具体实现决定，不应假设完全一致；自动化测试用假的 Provider，真实模型行为未验证。
- 外部 ACP 会话不是 Pi 进程内能力包的自动执行宿主。
- 自动恢复有次数和时间边界，不能把不确定副作用的任务当作可安全重放；恢复时只叮嘱 Agent 先确认已做过的步骤，不做事务回滚。
- 群聊只接受纯文字消息。
