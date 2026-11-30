# ACP 的快速握手与 Agent 按需启动：Octop

## 研究对象

Octop 的入站 ACP 多专家改造目前在 PR 中，尚未合入。以下代码行引用 PR head `ca229b21670f609ad9c8f408a7a462bd08734fb4`，结论是对提案实现的源码审查，不代表已经发布的稳定行为，也没有在真实模型和 IDE 组合上做运行验证。[Octop PR #2468](https://github.com/TencentCloud/Octop/pull/2468)

## 它如何缩短 ACP 的初始等待

改造把「ACP 客户端能连上」与「Agent 运行时完成启动」拆成两条阶段：

1. 启动命令先读取本地启用的专家清单，确定默认专家，并把默认项排在列表首位。`_load_acp_experts()` 查询数据库、读取 CLI 默认值并整理专家元数据。此段仍发生在 ACP stdio 服务开始之前，因而不会消除进程启动和本地元数据读取开销。源码在 `src/octop/cli/commands/acp.py:74-102`。
2. `_run_acp_server()` 创建后台 `_boot()` 任务，调用 `run_harness_acp_server()` 开始 ACP 协议服务。作者注释的目标是让 `initialize` 不等待完整 Octop 服务启动。源码在 `src/octop/cli/commands/acp.py:143-195`。
3. 后台以 lean 模式启动 Octop，只启动默认 Agent，并跳过专家目录全量刷新、子 Agent 目录扫描、插件依赖安装、IM 通道注册及 cron 启动。对应 `OctopServer.start(boot_agent_ids=...)` 和 `_boot_runtime()` 在 `src/octop/infra/server.py:397-468, 501-617`；仅指定 Agent 的循环在 `src/octop/infra/agents/manager.py:615-660`；IM 通道跳过在 `src/octop/infra/gateway/gateway.py:246-315`。
4. 其他专家通过 ACP session config option 暴露。切换到尚未启动的专家时，`_resolve_harness()` 等待默认 lean boot 完成，再由 `_ensure_running_harness()` 检查或启动所选 Agent。源码在 `src/octop/cli/commands/acp.py:111-140, 149-195`。接口和客户端示例写在 `docs/acp.md:72-102`。

这让 IDE 的连接状态可先完成初始化；用户第一次发 prompt 时仍会等待被选 Agent 可用。Changelog 明确说明「首次对话仍会等到当前专家就绪」。

## 协议行为与限制

`initialize` 是 ACP 建立协议连接、能力协商的阶段，之后才创建或恢复 session。把无需 Agent runtime 的部分提前完成符合协议分阶段设计，但每个 ACP 方法本身仍须满足它的响应语义。专家选择使用 ACP `configOptions`，客户端通过 `session/set_config_option` 改值。客户端可以不展示或忽略它，此时 Agent 必须继续使用返回的 `currentValue` 工作；因此不能假定所有客户端都会提供专家切换 UI。自定义 category `_expert` 是允许的 UX 元数据，正确性不能依赖客户端识别它。[ACP 初始化规范](https://agentclientprotocol.com/protocol/v1/initialization.md) · [ACP session config options](https://agentclientprotocol.com/protocol/v1/session-config-options.md)

这里尤其要区分两个时点。ACP 握手变快，不等于 `session/new` 或首个 `session/prompt` 更快。Octop PR 的实现将默认服务器 boot 放入 task，并通过 resolver 让后续路径等待 `ready`。代码中 `_resolve_harness()` 在 `ready.wait()` 之后才返回 runtime，见 `src/octop/cli/commands/acp.py:154-182`。PR 还明确依赖 `octop-harness` 的异步 `resolve_harness` 与多专家能力，并标注依赖发布后才可完成客户端切换验证。不能把该 PR 记作已经证明首条 prompt 延迟下降。[Octop PR #2468 的依赖与测试计划](https://github.com/TencentCloud/Octop/pull/2468)

此外，若默认专家 boot 失败，当前提案通过 `boot_errors` 保存异常，再由 resolver 报错；`finally` 会取消尚未结束的启动任务并停止 server。实现见 `src/octop/cli/commands/acp.py:154-206`。真实实现仍需测启动失败、客户端提前断开、取消中途启动、多个 session 同时选择同一专家及初始化期间进来的 prompt。

## 对 RetainNote 的启发

RetainNote 的 `AgentSession.open()` 对每个新 ACP session 独立 spawn 子进程、运行 `initialize` 和 `session/new`。`AgentSessions.prepare()` 已经能为普通新对话预热一个 spare session，但它属于单个完整对话，不是可供多委派任务复用的 ACP server/runtime。委派路径直接 `sessions.start()`，因此每个新子 Agent 都会走冷启动。[RetainNote ACP open](../../../packages/agents/agent-session.mjs) · [RetainNote spare session](../../../packages/agents/agent-sessions.mjs) · [委派启动路径](../../../packages/agents/delegation-manager.mjs)

Octop 这条路线适合借鉴为**分层启动**：

- ACP client connection 和静态能力发现尽早可用。
- 默认 Agent 作为首个 session 的 warm target。
- 其他 Agent 先只呈现名称和能力，选中或首次委派时再启动。
- `initialize`、`session/new`、Agent ready、首个 prompt 发出、首个 token 分别计时，避免把“IDE 已连上”误记成“Agent 已准备好”。

要让 RetainNote 多 Agent 协作实际变快，还要做并发相同 Agent 的启动合并或有容量上限的进程/session 池。Octop PR 暴露多个专家，但其启动任务仅选中一个 boot Agent，不能直接证明多任务共享同一 ACP 进程。若上游 Agent 不支持单进程多 session，RetainNote 应至少用按 Agent + 启动配置去重的 in-flight promise，避免同一冷 Agent 被多个并行任务重复启动；不同工作区、模型、环境、权限或 MCP 配置必须进入启动指纹，防止跨会话复用错误上下文。

RetainNote 也不应为了快速握手忽略首 prompt 等待状态。界面可以在 ACP 传输连上时展示“连接完成”，而委派任务状态继续为 `starting`，直到 `session/new` 完成并开始处理任务。任务取消时要取消尚未完成的启动，并确保子进程树被回收。

## 推荐验证项

- 分别记录 spawn、`initialize`、`session/new`、目标 Agent 启动、`session/prompt`、首个响应 chunk 时间。
- 用固定 fake ACP server 测冷启动 1/2/4 个并发任务，比较无去重、同配置启动去重和目标 Agent 预热。
- 一个慢默认 Agent boot 时验证 ACP `initialize` 能先完成，首 prompt 保持明确 `starting`，启动结束后继续执行。
- 选择第二个专家时确认只启动它需要的 runtime；未选择专家不启动。
- 在 initialize 后、Agent boot 中和 session 创建中分别取消，验证任务结束且没有遗留子进程。
- 检查客户端不支持 config options 时默认 Agent 流程仍可工作。

验证应该使用 fake Agent 和临时工作目录，不连接真实账号、作者笔记或正在运行的 RetainNote 服务。
