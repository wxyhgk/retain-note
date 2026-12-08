# AI、Agent 与对话

## 功能地图

| 子系统 | 状态 | 记录 |
|---|---|---|
| Agent 接入与会话生命周期 | 已有；插话、群聊、子 Agent 等运行能力依 Agent 而异 | [agents-and-conversations.md](agents-and-conversations.md) |
| 虚拟控制树与能力治理 | 已有；外部 Agent 经 MCP 只拿到只读控制树（部分） | [control-tree.md](control-tree.md) |
| 上下文、文件与执行边界 | 已有；OS 沙箱、进程内工具只对 Pi 可用（部分） | [context-and-safety.md](context-and-safety.md) |

状态词见 [系统地图首页](../README.md)：已有 / 部分 / 未实现。测试文件只说明自动验证范围；只能在真机、真实账号或真实模型上确认的，单独标「未验证」。

## 进程与数据位置

- AI 一侧（`src/retainnote/server/ai/`、`src/retainnote/server/notify/`、`packages/agents/`、`routes/ai-index.mjs` 登记的路由）默认跑在单独的 AI 进程里：入口 `src/retainnote/agent-host.mjs`，由服务器经 `src/retainnote/server/agent-process/launcher.mjs` 启动，两边经 `src/retainnote/server/rpc.mjs`（本机 HTTP、带令牌）互相调用。服务器重启时 AI 进程不退，新服务器按笔记文件夹的 `.retainnote-cache/agent-host.json` 接回它。设 `RETAINNOTE_AI_PROCESS=0` 时 AI 回到服务器进程里跑（排查用）。
- 两边的依赖边界由 `src/retainnote/server/ai-boundary.test.mjs` 和 `src/retainnote/server/routes/ai-index.test.mjs` 守着；AI 的路由前缀写在 `src/retainnote/server/routes/ai-prefixes.mjs`（`AI_PREFIXES`）。
- 对话存在笔记文件夹的 `chats/<id>/`（与 `blog/` 并列）；能力注册表、审计、规则包在服务器一侧，见 [control-tree.md](control-tree.md)。

## 当前覆盖面

- AI 面板以持久化对话为中心，支持多个 Agent、逐条流式更新、断线按游标补发、服务重启后接着做。
- 编辑器里的 AI（`packages/agents/inline-ai.mjs`）、回答旁的「问问」（`packages/agents/ai-aside.mjs`）、子 Agent 与委派（`packages/agents/delegation-manager.mjs`）、群聊（`packages/agents/group-chat-manager.mjs`）与主对话有不同的上下文和生命周期。
- RetainNote 应用状态通过控制树对 Agent 暴露，不必为每个设置再造一组专用工具。
- AI 的能力范围由具体 Agent 适配器、当前对话上下文、能力授权和宿主能力共同决定。

## 不要混为一谈

- 「外部 Agent 已能连接」不等于它能使用 Pi 的进程内工具或扩展。
- 「控制树里有节点」不等于所有 Agent 客户端都能写它：经 MCP 的外部 Agent 只能列出、读取和调用只读操作。
- 「Agent 会话可恢复」不等于它启动的任意后台命令都可安全续跑。
- 「确认弹窗已存在」不等于每个写入都有可逆快照；AI 改设置后的撤销记录只在当前进程里，重启后不可撤销（见 [change-safety.md](../content/change-safety.md)）。
- 「AI 进程与服务器分开」不等于进程级隔离：两边以同一本机用户运行，没有 OS 层权限差异。
