# ACP 会话复用、热启动与恢复

## 结论

“复用 ACP session”可以指不同层面的事情，不能把 `session/load`、`session/resume` 和常驻进程池当成同一项优化。

| 机制 | 复用的对象 | 省掉什么 | 仍然要付出的成本 |
|---|---|---|---|
| 已运行对话继续发 prompt | 同一 ACP 连接和 session | 不重启进程、不重新初始化 | 需要保留该进程的内存和资源 |
| `session/load` | Agent 端持久化的会话历史 | Agent 不必从空白会话开始，历史由 Agent 重放 | 客户端仍可能要启动进程、初始化、连接并等待历史重放 |
| `session/resume` | Agent 端持久化的会话状态 | 与 `load` 相比不需要重放完整历史 | 仍可能需要启动进程、初始化和恢复服务端状态 |
| 热进程池 | ACP 适配器进程及已初始化连接 | 后续工作可以跳过进程启动和 `initialize` | 需要限制内存、隔离配置、取消和失败时回收进程 |
| 预热 spare session | 已启动且已完成 `session/new` 的空会话 | 下一条匹配配置的新对话跳过整段启动 | 预热的会话本身占用一个真实 Agent 进程和一个 ACP session |

ACP 规范称一个 Agent 可以承载多个独立 session，但没有要求客户端必须以共享进程的方式管理它们。`session/new` 为一个对话建立唯一 session ID。`session/load` 会恢复 session 并重放历史更新。`session/resume` 恢复服务端状态且不重放历史。是否能共享同一条 ACP 连接服务多个并发 session、以及连接中断后的恢复能力，都要检查具体 Agent 的实现和 capability，不能只凭“支持 ACP”推断。[ACP Session Setup](https://agentclientprotocol.com/protocol/v1/session-setup.md)

## OpenHands SDK 的做法

本次检查了 OpenHands `software-agent-sdk` 的浅克隆，提交 `48454394015dc5599ce179831a0a3bb1bb881013`。它展示的是“进程按会话启动、会话 ID 持久化、重启后向 Agent 恢复”的路径，不是 ACP 进程池。

- `_start_acp_server()` 每次初始化时创建 ACP bridge，并通过 `asyncio.create_subprocess_exec()` 启动 agent command，建立单个 stdin/stdout JSON-RPC 连接。随后执行 `initialize`，处理认证，再根据已有 session ID 调用 `load_session()` 或建立新 session。代码见 [acp_agent.py](https://github.com/OpenHands/software-agent-sdk/blob/48454394015dc5599ce179831a0a3bb1bb881013/openhands-sdk/openhands/sdk/agent/acp_agent.py#L3168-L3170) 和 [启动与 initialize](https://github.com/OpenHands/software-agent-sdk/blob/48454394015dc5599ce179831a0a3bb1bb881013/openhands-sdk/openhands/sdk/agent/acp_agent.py#L3304-L3360)。
- 成功后把 `acp_session_id` 和创建时的 `cwd` 写进 conversation state。恢复时比较 cwd，避免把会话 ID 用在错误工作区。代码见 [持久化 session 状态](https://github.com/OpenHands/software-agent-sdk/blob/48454394015dc5599ce179831a0a3bb1bb881013/openhands-sdk/openhands/sdk/agent/acp_agent.py#L2594-L2609) 和 [恢复前校验 cwd](https://github.com/OpenHands/software-agent-sdk/blob/48454394015dc5599ce179831a0a3bb1bb881013/openhands-sdk/openhands/sdk/agent/acp_agent.py#L3245-L3293)。
- 如果已有 ID，OpenHands 在新 ACP 连接上请求 `session/load`。MCP servers 会随恢复请求再次发送，因为 Agent 端不会自动保留之前的 MCP 配置。load 失败时它保留失败状态，并拒绝悄悄退回空白 session，以免用户以为旧上下文仍在。代码见 [load 与失败语义](https://github.com/OpenHands/software-agent-sdk/blob/48454394015dc5599ce179831a0a3bb1bb881013/openhands-sdk/openhands/sdk/agent/acp_agent.py#L3373-L3378) 和 [恢复逻辑](https://github.com/OpenHands/software-agent-sdk/blob/48454394015dc5599ce179831a0a3bb1bb881013/openhands-sdk/openhands/sdk/agent/acp_agent.py#L3484-L3528)。

这套做法保护了对话连续性和重启恢复，但不能消除冷启动：客户端仍然创建子进程并发送 `initialize`，再 `session/load`。它和 RetainNote 当前“对话进程睡眠后，唤醒时尝试 load/resume”的目标相近，优化点主要在恢复正确性，而不是启动延迟。[OpenHands ACP agent source](https://github.com/OpenHands/software-agent-sdk/blob/48454394015dc5599ce179831a0a3bb1bb881013/openhands-sdk/openhands/sdk/agent/acp_agent.py)

## 包下载与进程启动

ACP Desktop 优先使用 PATH 上已经安装的 `claude-agent-acp`，找不到时通过 `npx -y` 启动。Issue #81 记录了一次未命中缓存时下载 Claude Agent SDK 用了 9.412 秒。采样时单列安装时间和首次初始化时间，并分别对已安装和未安装的 Agent 计数。[启动命令](https://github.com/Andy115951/acp-desktop/blob/0e2edee90d1582174a0a5371588e04e498b70b8d/src-tauri/src/agent_backend.rs#L166-L181) · [ACP Desktop issue #81](https://github.com/Andy115951/acp-desktop/issues/81)

Herdr Mobile issue #83 记录了一次 DeepSeek Harness ACP 冷启动测试：作者报告通过 `npx @deepseek-ai/dsh@next` 首次安装约 900 MB 依赖，用时约 1–2 分钟，并指出可能超过其 keeper 的初始化期限。这是单次安装观察，issue 明确说还没有完成真实 turn 验证。它能说明包下载/安装必须和 ACP handshake 分开计时，不能证明 Herdr 已实现预下载、缓存复用或热进程池。[Herdr issue #83](https://github.com/tuan3w/herdr-mobile/issues/83)

研究目录后来获得 Herdr 的 sparse checkout `herdr-mobile-sparse`，但本章没有引用其中 ACP 实现源码，也没有据此推断它有预下载或热池。该 issue 只作为“首次包安装能远大于协议握手”的实测报告引用。

## RetainNote 当前路径

RetainNote 已有两种不同的复用。

1. **对话内复用**：只要 AgentSession 仍处于活动状态，后续 turn 直接使用现有连接。达到资源回收条件时会结束 adapter；当前策略最多保留 3 个近期空闲进程，并在空闲约 10 分钟后休眠。资源估算和策略在 [agent-sessions.mjs](../../../packages/agents/agent-sessions.mjs:28)。
2. **新对话预热**：`prepare()` 会提前启动一个空 AgentSession，等下一条启动配置相同的新对话领取。匹配项包括 Agent ID、ACP 命令、cwd、env 和 models。当前 spare 是单槽位，新预热会释放上一个。实现见 [AgentSessions.start/prepare](../../../packages/agents/agent-sessions.mjs:169) 和 [启动配置指纹](../../../packages/agents/agent-sessions.mjs:713)。

普通对话创建后还会为当前 Agent 预热下一条对话，见 [conversationRoutes](../../../src/retainnote/server/routes/conversations.mjs:90)。委派任务当前走 `DelegationManager -> sessions.start()`，直接冷启动子会话，没有调用 `prepare()`；见 [委派会话启动](../../../packages/agents/delegation-manager.mjs:180)。因此同一个父任务同时委派多个 Agent 时，每个目标 session 都要经过自己的 ACP 启动流程。

唤醒已有对话时，RetainNote 新开 adapter 进程并先 `initialize`。Agent 声明 `sessionCapabilities.resume` 时调用 `session/resume`，否则在 `loadSession` 能力存在时调用 `session/load`；没有恢复能力时走新 session 路径，并由宿主标记历史可能无法延续。实现见 [AgentSession.open 和恢复选择](../../../packages/agents/agent-session.mjs:475) 与 [恢复请求](../../../packages/agents/agent-session.mjs:593)。

这意味着 RetainNote 当前每个对话有自己的 ACP 子进程和连接。ACP session ID 代表 Agent 端会话，不等于可跨对话共享的进程池条目。父子委派可以有独立 session 与 transcript，未来若要让多个 session 共享一个 adapter 进程，需要改造连接 owner、通知按 `sessionId` 分发、并发请求和进程故障恢复，不只是把 `start()` 换成缓存。

## 对后续方案的约束

- 先分别度量 `spawn`、`initialize`、认证、`session/new/load/resume`、模型配置、首个 prompt 及首次 token。首次 `npx` 下载另列，不要把下载、ACP 初始化与模型首 token 混成一个启动数字。
- 先测委派对单槽预热的命中率，并补充沙箱选项和文章作用域的匹配测试。每个任务只领取一次独立会话。
- 如需多个 spare，先按 Agent/版本/命令/cwd/权限/沙箱/env 划分兼容组，再设置全局并发上限与 TTL。失败、取消、超时和配置变更都应销毁对应进程；对凭证不能用静态共享 env 的方案要单独设计。
- 不要默认同时预热全部已启用 Agent。RetainNote 对单个活跃 adapter 的内存估算约 100–300 MB，多个预热进程会把“更快”换成持续常驻内存。
- 进程池或多 session 共用连接必须由 fake ACP server 测试：同一进程有多个独立 session、通知按 session ID 隔离、并发 prompt 不串流、取消一个 session 不杀坏其他 session、进程死亡后各自恢复、不同 cwd/env/model/权限绝不共享池项。
- `session/load` 与 `session/resume` 先按 ACP capabilities 使用。load 需要回放历史，resume 不回放；两者都不保证省掉重新启动进程和 `initialize`。

## 证据边界

- ACP session 语义来自官方规范。
- OpenHands 部分基于已克隆源码及固定 commit `48454394015dc5599ce179831a0a3bb1bb881013`。
- Herdr 部分只引用 issue #83 的作者报告，源码克隆未能完成，且该报告没有真实 turn 结果。
- RetainNote 部分来自当前 checkout 的源码。本文是架构研究章节，不是对各 Agent 在本机延迟的基准测试。
