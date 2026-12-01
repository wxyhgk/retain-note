# ACP 连接与会话生命周期

## 结论

ACP 把 Agent 进程连接和对话 Session 分成两个层级。一个 Agent 进程完成一次 `initialize` 后，可以在同一连接中创建多个彼此独立的 Session。ACP 规范明确说明一个 Agent 可运行多个独立会话。这个边界给客户端留出了复用 ACP 进程的空间，但规范没有要求 Agent 必须接受并发 Session，也没有规定客户端必须做进程池。

RetainNote 目前按对话启动 `AgentSession`。外部 ACP 路径会为每个 `AgentSession.open()` 启动一个子进程、建立连接、调用 `initialize`，随后创建一个 `session/new`。普通对话的 `AgentSessions.prepare()` 只预热一个完整的 spare 会话，下一条配置完全匹配的对话可以直接领取。委派执行器调用同一个 `sessions.start()`，有匹配的预热会话即可领取。委派本身不触发预热，多个子任务最多只有一个能领取现有槽位。

## 上游设计

### ACP 规范的分层

初始化是每条客户端到 Agent 连接的协议协商阶段。客户端在创建 Session 前必须先调用 `initialize`。响应会公布 Agent 能力和会话能力。[ACP 初始化规范](https://agentclientprotocol.com/protocol/v1/initialization.md#L9-L28)

Session 是独立对话线程。规范指出一个 Agent 可以同时有多个独立 Session。创建 Session 时将工作目录和要连接的 MCP servers 放在 `session/new` 请求中，所以 Agent 可以共享进程级连接，同时按 Session 接收各自的目录和 MCP 配置。[ACP 会话规范](https://agentclientprotocol.com/protocol/v1/session-setup.md#L9-L13) [创建 Session](https://agentclientprotocol.com/protocol/v1/session-setup.md#L46-L82)

恢复 Session 要看 Agent 声明的能力。`session/load` 会重放历史，`session/resume` 不重放历史，客户端不得对没有声明相应能力的 Agent 调用这些方法。这两种恢复方式不应和“复用仍存活的进程并创建一个新 Session”混成一件事。[加载能力要求](https://agentclientprotocol.com/protocol/v1/session-setup.md#L84-L105) [恢复 Session](https://agentclientprotocol.com/protocol/v1/session-setup.md#L231-L257)

### Zed 的连接所有权

Zed 的 `AcpConnection` 同时拥有 ACP SDK connection、子进程句柄和 Session 表，`AcpSession` 作为连接内的会话状态独立存放。连接生命周期结束时由 `OwnedChild` 结束子进程。该实现体现了进程级连接与多 Session 的分层。[连接结构和资源所有权](https://github.com/zed-industries/zed/blob/cbe7f44373367c98f35bb944001f85cc074eb208/crates/agent_servers/src/acp/v1.rs#L76-L99) [stdio 启动与初始化](https://github.com/zed-industries/zed/blob/cbe7f44373367c98f35bb944001f85cc074eb208/crates/agent_servers/src/acp/v1.rs#L574-L680) [进程句柄 Drop](https://github.com/zed-industries/zed/blob/cbe7f44373367c98f35bb944001f85cc074eb208/crates/agent_servers/src/acp/transport.rs#L18-L41)

同一连接创建 Session 时，Zed 调用已有的 `self.connection`，先把 Session 注册到连接内的映射，再发 ACP 请求。相同 Session ID 的并发打开会等待同一个 pending task，已有的活跃 Session 直接复用；新 Session 则发 `session/new`。加载和恢复也都走同一连接上的请求，并先检查 Agent 是否声明相应能力。[Session 创建](https://github.com/zed-industries/zed/blob/cbe7f44373367c98f35bb944001f85cc074eb208/crates/agent_servers/src/acp/v1.rs#L981-L1089) [session/new](https://github.com/zed-industries/zed/blob/cbe7f44373367c98f35bb944001f85cc074eb208/crates/agent_servers/src/acp/v1.rs#L1397-L1445) [load/resume 能力检查](https://github.com/zed-industries/zed/blob/cbe7f44373367c98f35bb944001f85cc074eb208/crates/agent_servers/src/acp/v1.rs#L1587-L1667)

Zed 还把启动失败竞速处理在启动阶段。它同时观察 ACP 初始化和子进程退出。如果进程先退出，就等待最多 250 ms 排空 stdout/stderr，再把退出状态和 stderr 尾部带进错误。启动后另有进程 watcher，将连接丢失报告给关联 Session。[启动竞速](https://github.com/zed-industries/zed/blob/cbe7f44373367c98f35bb944001f85cc074eb208/crates/agent_servers/src/acp/runtime.rs#L132-L162) [退出后的诊断排空](https://github.com/zed-industries/zed/blob/cbe7f44373367c98f35bb944001f85cc074eb208/crates/agent_servers/src/acp.rs#L52-L110)

## 对 RetainNote 的启发

### 先分阶段测量

启动耗时至少拆成以下阶段，而不是只计 Agent 总耗时。

| 阶段 | 含义 | 对应协议或实现 |
|---|---|---|
| 命令准备 | 解析 ACP 命令、检查运行时与可执行文件、准备环境 | RetainNote `AgentSessions.#open()`、Zed `spawn_stdio()` |
| 进程启动 | `spawn()` 到子进程可通信 | stdio transport 建立 |
| 协议初始化 | `initialize` 往返与能力协商 | 每条 ACP 连接一次 |
| Session 创建 | `session/new` 和 MCP 连接等会话准备 | 每个新会话一次 |
| 首次响应 | `session/prompt` 到首个 Agent 更新 | 模型和工具真正开始工作 |

每条记录附 Agent ID、adapter 版本、启动方式、冷/热命中、并发度和错误阶段即可定位瓶颈。不要记录 prompt 正文、环境变量值或密钥。

### 将连接池与对话 Session 解耦

如果要让多个委派任务共用一个热 ACP 进程，建议新增连接级 owner，由它持有进程、协议连接、能力协商结果和健康状态。对话 Session 只持有连接 owner 的引用与各自的 ACP Session ID。这样 `initialize` 可以在一个进程生命周期内只做一次，子任务各自执行 `session/new`。

首次验证应只开放给明确支持多 Session 的 Agent，并串行执行 `session/new`/`session/prompt`。验证某 Agent 的一个进程可同时建立两个 Session、互不串消息、分别取消和关闭后，才能提升并发度。ACP 规范允许多 Session，但不代表每个现有适配器都已正确实现并发多 Session。

### 以启动配置隔离复用

连接池不能只按 Agent ID 取进程。最小连接指纹应考虑可执行文件与版本、命令参数、静态环境、认证身份、工作区或沙箱策略，以及通过 ACP 初始化协商出的协议能力。任何决定进程权限或模型运行配置的字段不兼容时，必须开新连接。

`cwd`、MCP servers 和部分 Session 选项在 ACP 中是 Session 级输入。只有当 Agent 实测能在同一进程隔离这些设置时才能共享连接。若某适配器把 MCP server 或配置全局写入进程，连接池应把对应配置纳入指纹，或暂不对该 Agent 开启池化。

### 生命周期和回退

- 池有明确的最大进程数、空闲期限与总驻留期限。进程退出、初始化失败、任务异常、取消、超时或指纹不匹配时，清理连接及其子进程树。
- 仅成功结束的任务允许归还可复用连接。失败或取消后的 Agent 可能仍留有未决请求，默认销毁比继续复用更容易保证隔离。
- 会话并发先从每连接 1 个任务开始。确认适配器支持多路复用且 Session 更新严格按 ID 路由后，再提高每进程并发上限。
- 冷启动路径始终保留。池未命中、进程已退出或配置变更时，按原有 ACP 启动流程创建连接。
- `session/load`、`session/resume` 用于恢复持久对话，不是进程热池的替代品。连接仍在时继续原 ACP Session，连接消失后才按 Agent 的 capability 选择 load/resume 或新建会话。
- 预热需要按需做。对话启动页、Agent 选择或已确定的委派目标可以触发一条受限 warm slot，应用空闲时淘汰它，避免所有已启用 Agent 各常驻一个进程。

## 建议的验证矩阵

用假 ACP server 做确定性计数和延迟控制，先验证协议与生命周期，不让真实模型费用和网络波动污染结果。

1. 同一连接创建两个不同 Session，断言 `initialize` 仅一次、`session/new` 两次，消息只进入对应 Session。
2. 两个 Session 并发 prompt，测试串行默认和显式并发配置下都不串线。
3. 同一 Session 的重复 start/load 请求合并为一个 pending 请求。
4. 对 Session 配置、环境指纹、认证身份或工作区权限逐项改变，确认不错误复用连接。
5. 成功任务归池后第二项任务命中热连接。失败、取消、超时、Agent 崩溃及协议错误均销毁连接，下一任务回到冷启动。
6. 分别注入 spawn 慢、initialize 慢、session/new 慢和首 token 慢，验证阶段计时、错误提示与超时互不混淆。
7. 对真实 Agent 做单个和 2/4 并发冷启动测量，然后测热连接 `session/new` 到首 token。报告样本数、P50/P95、启动进程数、RSS 与错误率。

本章只总结 ACP 规范和 Zed 当前公开实现，没有把 Zed 的 UI 对象结构照搬到 RetainNote。Zed 分析基于浅 sparse checkout commit `cbe7f44373367c98f35bb944001f85cc074eb208`，引用固定到该 commit。
