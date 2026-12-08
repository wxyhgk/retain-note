# AI、Agent 与对话

## 功能地图

| 子系统 | 状态 | 记录 |
|---|---|---|
| Agent 接入与会话生命周期 | 已有 | [agents-and-conversations.md](agents-and-conversations.md)；其中群聊为部分，插话等运行能力依 Agent 而异 |
| 虚拟控制树与能力治理 | 已有 | [control-tree.md](control-tree.md)；其中「各 Agent 接入控制树」为部分：外部 Agent 经 MCP 只读 |
| 上下文、文件与执行边界 | 已有 | [context-and-safety.md](context-and-safety.md)；其中 OS 沙箱、文章保护、受管文件、危险命令为部分：只对 Pi |

状态词见 [系统地图首页](../README.md)：已有 / 部分 / 未实现。测试文件只说明自动验证范围；只能在真机、真实账号或真实模型上确认的，单独标「未验证」。

## 进程与数据位置

- AI 一侧（含 Pi）默认跑在与服务器分开的 AI 进程里；入口、路由转发、RPC、重启接回和关闭方式以 [架构 › 主要所有权](../architecture.md#主要所有权) 的「AI 进程」一行为准。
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
- 「AI 进程与服务器分开」不等于权限隔离（见 [架构](../architecture.md#主要所有权)）。
