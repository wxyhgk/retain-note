# 实施建议与可执行验收

## 目标

先让每次 ACP 委派更快进入可执行状态，随后才评估是否跨任务共享单个 ACP 进程。所有优化都保留冷启动回退，并以真实阶段耗时和子进程资源数据验收。

## 当前代码路径

委派管理器收到任务后先持久化 `queued` 记录，再进入后台 `#launch()`。它获取 Agent 启动配置后调用 `AgentSessions.start()`，等 `AgentSession.open()` 完成 `initialize` 和 `session/new`，持久化子会话 ID 后才发 prompt。[`DelegationManager.#launch()`](../../../packages/agents/delegation-manager.mjs#L165-L215) · [`AgentSessions.start()`](../../../packages/agents/agent-sessions.mjs#L169-L188) · [`AgentSession.open()`](../../../packages/agents/agent-session.mjs#L475-L549)

普通对话创建后会调用 `AgentSessions.prepare()`。预热最多保留两个会话，每个 Agent 最多一个，90 秒后回收。进程组 RSS 抽样合计超过 512 MiB 时从最旧的槽位开始回收。普通对话和委派共享这些槽位，领取时匹配命令、运行时、工作目录、模型、环境摘要、文章作用域、沙盒和 MCP 配置。空闲会话仍最多保留三个，优先保留每个最近用过的 Agent 的最新会话。[预热与领取](../../../packages/agents/agent-sessions.mjs#L176) · [普通对话的预热调用](../../../src/retainnote/server/routes/conversations.mjs#L88)

委派在同一个 RetainNote 服务内同时最多启动两个适配器，同一 Agent 同时最多启动一个。任务在排队时可取消，启动中的协作任务会传递取消信号，ACP 启动有 60 秒上限。启动许可在任务开始执行后立即归还。启用 `RETAINNOTE_ACP_STARTUP_TIMING=1` 时，启动日志也会记录委派的 `queue_wait`。

## 分阶段推进

### 阶段 0：采样基线

在现有启动路径加入结构化阶段耗时事件，记录 monotonic duration 和有限枚举，不记录 prompt、环境变量值、token、MCP 参数正文或任意 stderr 内容。

建议阶段：

1. `queue_wait`：任务排队到启动器获得启动许可。
2. `resolve_agent`：读取启用 Agent 配置及 provider 状态。
3. `runtime_preflight`：命令、Node/Python 版本和运行时查找。
4. `spawn`：调用 spawn 到进程存活/stdio 建立。
5. `initialize`：ACP initialize 请求往返。
6. `authenticate`：需要登录时的认证等待。
7. `session_setup`：`session/new` 或 load/resume、MCP 连接和会话配置。
8. `first_update`：发送首个 prompt 到第一个 ACP 更新。
9. `first_text`：发送首个 prompt 到首段可见文字。
10. `turn_complete`：发送首个 prompt 到 turn 完成。

每条事件附 `agentId`、稳定的命令/版本标识、冷启动/预热命中、缓存包命中、并发槽位和 outcome code。对外报告聚合 P50/P95 和阶段直方图，原始日志不保留可识别的主机路径或凭证。

### 阶段 1：先避免重复冷启动

保留独立会话，限制总启动并发和每 Agent 的启动并发。同一逻辑会话的重复唤醒继续走现有去重机制，能力探测可共享缓存。独立任务只有在验证适配器支持同连接多会话后才共享初始化结果。

启动指纹至少覆盖 Agent identity/version、ACP command/args、Node/Python runtime、固定环境配置的摘要、认证身份摘要、工作区、模型/provider、MCP servers、shell sandbox、文件读写权限和网络策略。指纹中不存放原始 secret。工作区或权限配置不同的子 Agent 不能因为 Agent ID 相同而共用启动。

如果上游 Agent 没有被验证可在一个 ACP 连接里持有多个 session，则仅做“启动结果去重”不够安全。此时先限制相同 fingerprint 的并发 spawn，排队者在第一进程启动后再单独冷起会话，或保持现有每对话进程隔离。

### 阶段 2：让委派复用有界预热

扩展现有 spare/session manager，使它支持少量按指纹键控的 warm slots，而不是单个全局 spare。warm slot 必须有容量上限、空闲 TTL、总驻留预算、目标 Agent 白名单和淘汰原因。预热只针对近期实际使用或即将委派的 Agent，不应启动所有启用 Agent。

当上游仅支持单会话进程时，预热一个完整 spare session，可用于第一项兼容配置的任务；之后该会话被消费，下一项任务仍冷启。若已验证同进程多 session，则可以预热 connection，按委派动态 `session/new`。

### 阶段 3：按 Agent 能力开启 connection pool

每个 adapter 保存能力声明或经过版本绑定的测试结果，例如 `multiSessionSameProcess`、`concurrentSessions`、`sessionResume`。默认不推断支持。逐个 Agent 通过真实版本或 fake ACP contract tests 验证后，再启用多 session 连接池。

失败、取消、超时、协议错误、连接关闭、认证变化、启动指纹变化或 server reload 时销毁连接。一个 session 失败不自动污染其他 session。如果连接内部的会话通知不能按 session ID 严格路由，该 Agent 不进入连接池。

### 阶段 4：懒初始化与包准备

将安装/下载、首次依赖解析、模型发现、MCP servers 初始化、Agent runtime 启动和 ACP handshake 分开显示与计时。依赖包应在用户选择 Agent、首次使用或明确预下载时安装，不能在每次 turn 里由未缓存的 `npx` 临时拉包。

如果某 Agent 的服务有启动前重型全局初始化，可以让 adapter 先应答轻量的 ACP initialization，再后台启动 runtime，但任务状态必须继续标记为 `starting`。直到目标 runtime、`session/new` 和所需 MCP servers 都可用，才向用户宣称该 Agent 可以执行。

## 可执行测试标准

### Fake ACP contract suite

实现可配置阶段延时、异常退出、阻塞、能力声明、并发 session、通知混线和资源占用的 stdio fake ACP server。每个阶段可单独设置延时或注入错误。测试不使用真实模型、用户账号、笔记目录或 4321 服务。

必须覆盖：

- 冷启动单任务：事件严格按 spawn、initialize、session setup、prompt 顺序记录，错误和 timeout 指向实际阶段。
- 并发同指纹：对 1/2/4/8 个委派测得 spawn 数、排队时间、启动时间和成功率；启动合并只适用于 agent contract 明确支持的策略。
- 并发异指纹：不同工作区、模型、MCP、sandbox、agent version 不共享进程或会话状态。
- 两 session 同连接：一个 initialize、两个 session/new、双向并发 prompt，输出、审批和取消都按 session ID 路由。
- 生命周期：正常完成、permission/question blocked 后恢复、取消启动中 session、session 失败、adapter crash、RetainNote stop、恢复后不得重复 prompt。
- 池状态：warm hit/miss、过期、容量淘汰、配置变更、初始化失败清理、spare 被新启动替换。
- 凭证隔离：每次任务凭证不能进入共享进程的静态环境、其他 Session 或诊断日志。
- 内存上限：池达到容量时明确拒绝预热或回收 idle，不超出设置的驻留预算。

### 本机基准矩阵

使用假 Agent 测结构成本，再对用户明确配置且已安装的 Agent 做手工 opt-in 验证。每个样本报告 OS/架构、agent 版本、包是否缓存、模型/provider、工作区大小、并发度、样本数、P50/P95、错误率、启动进程数、峰值 RSS 和 5 分钟 idle RSS。

矩阵至少包含：

| 场景 | 并发度 | 启动条件 | 观测重点 |
|---|---:|---|---|
| 第一次冷启动 | 1 | 包已缓存 | spawn、initialize、session/new、首更新 |
| 未缓存安装 | 1 | 单独测量安装阶段 | 下载大小和耗时，区分安装与 ACP 启动 |
| 并发突发 | 2、4、8 | 同一 Agent/同指纹 | 限流效果、P95、失败和排队 |
| 多 Agent 并发 | 2、4 | 不同 Agent/指纹 | CPU、RSS、provider-local timeout |
| 预热后首次委派 | 1、4 | warm hit | 首 prompt 延迟和池命中率 |
| 闲置回收后委派 | 1 | idle TTL 已过 | RSS 回落、再次冷启代价 |
| 长驻空闲 | 10 分钟 | 无请求 | CPU 时间、RSS、进程数、文件句柄 |

建议先建立 baseline，再将热路径优化验收设为：没有恶化成功率和跨会话隔离的前提下，同 Agent 有效 warm hit 的 `session_setup` 中位数至少下降 50%，首次可见更新的 P95 不劣于 baseline；该比例需要在实测后按 Agent 分别报告，不作为所有 Agent 一刀切的 SLA。启动并发加入限制后，必须同时报告总任务完成时间，避免把等待从 ACP 启动藏到队列。

## 研究结论到第一期开发

第一期先做阶段计时和 fake ACP 基准，再加可取消的启动队列、全局及每 Agent 的启动并发上限，并验证委派领取预热会话时的沙箱和文章作用域匹配。按基准结果决定是否增加预热槽位。适配器通过多会话和隔离测试后再评估连接池。
