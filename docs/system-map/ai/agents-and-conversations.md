# Agent 接入与对话生命周期

## 已有能力

- AI 面板通过 Agent Client Protocol 管理 Claude Code、Codex 等外部 Agent 会话，也可在服务进程内运行 Pi。
- 对话条目、工具调用、思考、计划、许可请求、问题、压缩记录和子 Agent 状态统一映射到 RetainNote Transcript。
- 对话持久化到 `chats/`，浏览器订阅先取会话快照，再接收后续事件。
- 对话可在关闭或服务重启后读回。符合恢复策略的中断轮次可以继续，反复导致服务退出的轮次受重试次数限制。
- 可导入 Claude Code、Codex、Pi 和 OpenCode 的本地会话记录。支持程度和接回原 Agent 会话的方式因来源而异。
- 支持对话目标、改写上一轮、重试、回退、切换 Agent、交接摘要、附件、引用其他对话和问问。
- 空闲 Agent 进程会按数量和空闲时间休眠。后台仍有子进程的会话有单独的保留规则。

## 模块入口

- 通用会话：`packages/agents/agent-sessions.mjs`、`packages/agents/agent-session.mjs`
- 持久化与类型：`packages/agents/chat-store.mjs`、`packages/agent-protocol/`
- Agent 设置和目录：`src/retainnote/server/ai/agent-settings.mjs`、`src/retainnote/server/ai/acp-agent-catalog.mjs`
- Pi 进程内服务：`src/retainnote/server/ai/pi-agent.mjs`
- HTTP/SSE：`src/retainnote/server/routes/conversations.mjs`
- UI：`src/retainnote/ai/panel/`、`src/retainnote/wiring/`

## 验证入口

- `packages/agents/test/agent-sessions.test.mjs`
- `packages/agents/test/chat-store.test.mjs`
- `src/retainnote/server/ai/pi-agent.test.mjs`
- `src/retainnote/server/ai/acp-agent-catalog.test.mjs`
- `tests/e2e/` 中的 AI 对话测试

## 当前边界

- 各 Agent 的工具、插话、图片和运行时依赖由协议与具体实现决定，不应假设完全一致。
- 外部 ACP 会话不是 Pi 进程内能力包的自动执行宿主。
- 普通忙碌状态下再次发送会被拒绝；有些 Agent 可接受插话，但 RetainNote 还没有统一的持久化待发送消息队列。
- 自动恢复有次数和时间边界，不能把不确定副作用的任务当作可安全重放。
