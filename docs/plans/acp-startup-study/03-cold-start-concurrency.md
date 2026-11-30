# ACP 并发冷启动与超时策略：Paseo 案例

## 结论先行

Paseo 的 Hermes 案例揭示了一个常见失效模式：一个 Agent 单独冷启动时已经要数秒，宿主又因能力探测、状态刷新和创建会话而同时启动多个同类进程，CPU、磁盘和初始化工作互相争用，最后把健康 Agent 推过 10 秒初始化超时。Paseo 的修复是给 Hermes 单独设 30 秒启动预算，保留共享默认值 10 秒。这个改动提高并发冷启动下的成功率，**不会减少启动步骤或缩短首次可用时间**。

对 RetainNote，更直接的优化机会是消除重复的启动请求、按需预热和限制同类进程同时冷启动的数量。超时预算应当按 Agent 和启动阶段记录数据后单独校准。超时必须关闭超时中的 ACP 进程树，避免“请求已经失败、Agent 仍驻留”的资源泄漏。

## 案例与证据

Paseo 0.17.4 在 Windows 11 上启用 Hermes Agent 时，`hermes acp` 单独启动约 4–6 秒才回答 `initialize`。Paseo 同时启动能力探测、快照刷新和用户创建的会话。一个 issue 记录了 6 个并发发现请求下，10 秒默认值有 1 个失败，连接耗时 8.1–10.2 秒；30 秒和 60 秒预算都让 6 个请求成功，耗时仍是 6.3–9.4 秒。另一次原始进程探测启动 4 个 `hermes acp`，`initialize` 用时 11.5–12.3 秒。平台、版本和这些数字来自该 issue/PR 作者在 Windows 11 的实测，尚未在 RetainNote 环境复现。[Issue #10809](https://github.com/getpaseo/paseo/issues/10809)

当前默认超时由 ACP 连接层读取 `acpOptions.startupTimeoutMs`，缺省为 10 秒。Hermes provider 的 PR 没有改共享默认值，而是在 provider 自己的 `acp-options.ts` 中设为 30 秒，并提取配置常量。对应测试只检查该配置不低于 30 秒，它锁住的是配置值，**不是**冷启动耗时或多进程成功率。[连接层默认值 `connection.ts:721–722`](https://github.com/getpaseo/paseo/blob/5d4a1b4ed705cbaee394ea17ac06f72e51d04db9/packages/plugin/src/server/acp-internal/connection.ts#L721-L722) · [PR #10811](https://github.com/getpaseo/paseo/pull/10811) · [PR 中的 provider 配置](https://github.com/getpaseo/paseo/blob/d7e1b8cbf2ddeae8aca0dcb603e4d4654001691d/plugins/hermes-provider/server/acp-options.ts#L3-L22) · [PR 中的配置测试](https://github.com/getpaseo/paseo/blob/d7e1b8cbf2ddeae8aca0dcb603e4d4654001691d/plugins/hermes-provider/server/acp-options.test.ts#L4-L9)

截至 2026-12-01，PR 仍为 open，属于有代码和测试的提案，不能描述成 Paseo 已发布行为。[PR 状态](https://github.com/getpaseo/paseo/pull/10811)

## 这项改动解决什么

1. **解决超时误判**：负载升高时健康的 Agent 有更多时间完成 `spawn → initialize`。对启动成本高、实测超过共享默认值的 provider，provider-scoped 配置比抬高所有 Agent 的全局预算更稳妥。
2. **不解决排队和首用延迟**：同一时刻启动六个进程仍然是六次启动。加大预算只是让它们有机会全部成功，用户仍要等最慢的初始化完成。
3. **不能代替进程池或去重**：如果一次会话建立同时触发 capability probe、状态快照和 agent creation，应该先查这些操作是否可以共用一个探测结果、一个启动中的 promise，或一个已经预热的实例。
4. **不能把超时当成取消**：Paseo 的相关 issue #10810 记录了 `session/new` 等待超时后 ACP 进程树仍驻留的情况。调用方 promise 超时不代表子进程已结束。超时、请求被替换和用户取消都要走 ACP close 与进程树终止，并验证子进程确实退出。[Issue #10810](https://github.com/getpaseo/paseo/issues/10810)

Paseo 的 #10811 明确把共享默认值调整和序列化发现列为非目标。这个选择局部、低风险，但只是容量预算修复，不是减少冷启动工作的性能优化。

## 对 RetainNote 的映射

RetainNote 的 `AgentSession.open()` 为每个会话启动自己的 ACP 子进程，然后执行 `initialize` 和 `session/new`。常规新会话路径会在 `AgentSessions.start()` 等到这两步完成；现有 `prepare()` spare 只为面板下一条匹配配置的对话预热一个会话。委派管理器调用同一个 `sessions.start()`，也会尝试领取匹配的预热会话，但不会为下一次委派主动预热。相关实现可从 [`AgentSession.open()`](../../../packages/agents/agent-session.mjs#L475)、[`AgentSessions.start()` 和 `prepare()`](../../../packages/agents/agent-sessions.mjs#L169)、[`assembleAi()` 委派适配](../../../src/retainnote/server/ai/assemble.mjs#L332) 与 [`DelegationManager.#launch()`](../../../packages/agents/delegation-manager.mjs#L175) 核对。

这意味着多 Agent 任务有可能同时为不同目标 Agent 触发冷启动。单个父对话的活动委派上限目前是 4，但系统其他路径也可能同时启动 Agent。Paseo 的观测说明，`maxChildren` 这样的任务数量限制并不等价于每个 Agent 的启动并发限制。

## 建议的落地顺序

### 1. 先补分段计时与冷/热基准

按 Agent ID、脱敏后的命令/版本指纹和并发度记录单调时钟耗时：

- 等待 Node/运行时与 ACP 命令启动
- `initialize`
- `authenticate`（若有）
- `session/new` 或 `session/load`
- session 配置（model/mode/effort）
- MCP server 连接（由 Agent 端在 session setup 承担时也要单独辨别）
- `session/prompt` 到首个可见更新

基准至少比较冷启动 1、2、4 个同 provider 会话，以及同配置重复创建、已安装与需下载的 Agent。输出 p50/p95、失败率、CPU/RSS 峰值和子进程数。区分 `initialize` 慢、`session/new` 慢和首 token 慢，不能把首 token 网络等待算进 ACP 连接耗时。

### 2. 消除重复发现并做 per-agent single-flight

对于同一 Agent 和完全相同的启动配置，并发的创建、可用性检查和状态刷新应共享正在进行的初始化结果，或由一个有界启动队列合并。指纹应至少包括 ACP 命令和参数、运行时版本、工作目录、影响能力的环境/账号配置、模型配置、MCP 配置与权限策略。凭证不要写进日志或跨不兼容配置共享。

能力探测若只为读取初始化能力，不应每次另起一个完整用户会话。优先复用同一启动流程的握手结果，并给探测结果设置合理缓存失效条件。清掉重复 spawn 通常比单纯提高 timeout 更能减轻资源争用。

### 3. 小规模预热，不要预热所有已启用 Agent

可以扩展现有 single spare 机制，为用户默认 Agent 或最近使用的一个 Agent 做有界预热；其余 Agent 第一次委派时按需启动。预热需要有时间上限、内存/进程数量上限和闲置回收。可取消的预热若尚未领取，应及时关闭。

当前 `AgentSession` 把 ACP 连接和一个对话会话绑定。要让多个独立 conversation 共用一个 ACP 进程，需要确认该 Agent 对一个连接支持多个独立 session，并重构消息路由、权限请求、取消、状态恢复和 teardown。不要仅靠把一个 `AgentSession` 交给多个父任务来模拟多路复用。

### 4. 校准并执行阶段化 timeout

按实测 provider 分布配置 `spawn/initialize`、认证和 session setup 的预算。全局 timeout 用于兜底，异常慢的 provider 用局部覆盖。错误信息带上当前阶段、Agent ID 和耗时；不要暴露完整命令环境或认证数据。若只在 4 并发失败，优先处理并发争用，不能以无限增大 timeout 掩盖排队。

### 5. 保证 timeout 会清理进程树

每个启动阶段都应支持 AbortSignal/取消路径。超时后关闭 JSON-RPC 连接，发送 ACP session/connection close（在协议仍可用时），随后终止整个进程树并等待退出；若没退出，要在审计/诊断里记作残留。回归测试用假的 stdio ACP server 分别卡住 `initialize` 和 `session/new`，断言超时阶段准确、调用返回、子进程 PID 已消失，重试不会遗留旧实例。

## 可直接转成验收标准

- 同一逻辑会话的重复唤醒只启动一次。不同会话即使指纹相同，也要各自拥有会话，冷启动总并发应保持在设定上限内。
- 两个不同会话拥有独立 ACP session ID、事件流和取消范围。
- 并发度 1/2/4 都记录初始化时长与结果。增加 timeout 后，成功率变化和时长变化分别报告。
- 预热命中避免再次执行 spawn/initialize，预热失效或配置改变会丢弃旧实例。
- `initialize` 和 `session/new` 超时都能终止整个进程树，重复重试不累积残留进程。
- 日志不包含 token、完整环境变量、用户 prompt 或敏感配置。

## 上游材料

- Paseo issue `#10809`：Windows 11、Paseo 0.17.4、Hermes 0.23.3 的并发冷启动实测，以及 10/30/60 秒对照。
- Paseo PR `#10811`：针对 Hermes 配 30 秒 provider-scoped timeout；测试锁配置下限，PR 截止 2026-12-01 未合入。
- Paseo issue `#10810`：refresh deadline 不会自动取消底层 ACP runtime，造成进程树残留。
- ACP 初始化默认配置实现在 Paseo `packages/plugin/src/server/acp-internal/connection.ts:721–722`，共享 10 秒默认并尊重 provider 自定义 `startupTimeoutMs`。
