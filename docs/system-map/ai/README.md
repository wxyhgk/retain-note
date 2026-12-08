# AI、Agent 与对话

## 功能地图

| 子系统 | 状态 | 记录 |
|---|---|---|
| Agent 接入与会话生命周期 | 已有，具体运行能力依 Agent 而异 | [agents-and-conversations.md](agents-and-conversations.md) |
| 虚拟控制树与能力治理 | 已有，注册能力由内置包或可信扩展提供 | [control-tree.md](control-tree.md) |
| 上下文、文件与执行边界 | 已有，部分能力只对 Pi 或桌面宿主可用 | [context-and-safety.md](context-and-safety.md) |

## 当前覆盖面

- AI 面板以持久化对话为中心，支持多个 Agent、逐条流式更新和重连恢复。
- 编辑器里的 AI、对话旁边的“问问”、子 Agent 与主对话有不同的上下文和生命周期。
- RetainNote 应用状态通过控制树对 Agent 暴露，不必为每个设置再造一组专用工具。
- AI 的能力范围由具体 Agent 适配器、当前对话上下文、能力授权和宿主能力共同决定。

## 不要混为一谈

- “外部 Agent 已能连接”不等于它能使用 Pi 的进程内工具或扩展。
- “控制树里有节点”不等于所有 Agent 客户端都已接通该树。
- “Agent 会话可恢复”不等于它启动的任意后台命令都可安全续跑。
- “确认弹窗已存在”不等于每个写入都有可逆快照。

