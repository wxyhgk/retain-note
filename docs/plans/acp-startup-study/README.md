# ACP Agent 启动与复用研究

这组文档聚焦 RetainNote 多 Agent 协作中的实际启动成本，区分桌面应用启动、ACP 子进程冷启动、ACP 会话创建、首次模型响应和常驻进程占用。上游仓库只用于研究，统一浅克隆在仓库外的 `retain-note-acp-research/`，不作为 RetainNote 运行依赖。

## 研究问题

1. 一次委派从 `queued` 到子 Agent 可接收 prompt，要经过哪些阶段，各阶段耗时多少？
2. 多个 Agent 并发启动时，如何避免 CPU、磁盘、SDK 导入和网络初始化互相放大？
3. 同一个 ACP 进程能否服务多个会话，或在一轮结束后安全复用？会话、工作区、模型、权限和 MCP 配置如何隔离？
4. 哪些工作可以在界面显示可用后延迟执行，哪些必须在 ACP `initialize` 或 `session/new` 前完成？
5. 如何平衡复用带来的速度与每个 agent 进程约 100–300 MB 的常驻内存成本？

## 章节

- [01 热进程池](01-warm-process-pool.md)
- [02 ACP 连接与会话生命周期](02-acp-lifecycle.md)
- [03 并发冷启动与超时](03-cold-start-concurrency.md)
- [04 延迟初始化与按需启动](04-lazy-startup.md)
- [05 会话复用、恢复与进程回收](05-session-reuse-and-recovery.md)
- [实施建议与可执行验收](06-implementation-and-acceptance.md)

章节使用统一证据标记：

- **源码确认**：上游当前源码直接体现的行为，附文件及行号。
- **上游实测**：Issue/PR 描述的具体平台与数据，不等价于 RetainNote 基准。
- **研究建议**：结合 RetainNote 当前实现提出的可验证方案。

## RetainNote 当前基线

- 新建普通对话时，`AgentSessions.prepare()` 可提前启动一个匹配配置的 spare session，下一条匹配对话能直接领取。委派和普通对话共用 `start()`，所以委派也能领取匹配项。当前只有普通对话创建后会主动调用 `prepare()`。
- 委派执行器通过 `sessions.start()` 创建子 Agent，每个子会话启动适配器并完成 ACP `initialize` 和 `session/new`。
- 一个父对话最多同时运行 4 个委派，嵌套最多 2 层，并行启动可能形成冷启动突发。
- 闲置会话最多保留 3 个，10 分钟后回收；这控制常驻内存，但会让后续唤醒重新支付 ACP 启动开销。
- 委派没有命中这一个预热槽位时才会冷启动。现有匹配键未纳入沙箱选项，扩大预热范围前要补齐匹配条件。跨会话复用 ACP 进程需要逐版本验证。

## 上游仓库与取样范围

仓库在外部研究目录克隆。章节会记录实际 checkout 的 commit，避免把可变的默认分支当作永久事实。

| 仓库 | 用来研究什么 |
|---|---|
| Zed ACP 客户端 | `retain-note-acp-research/zed-sparse`，sparse checkout，commit `cbe7f44373367c98f35bb944001f85cc074eb208`。研究 transport、会话协议和进程所有权。 |
| ACP 规范 | `retain-note-acp-research/acp-spec`，检出 `docs/protocol/v1`，提交 `927e31867b31b1e3c961c7edee7e3680b90be718`。协议页面链接列在各章节。 |
| Multica | `retain-note-acp-research/multica-sparse`，sparse checkout commit `cdd784abad7ceb1bd26be07998358fb58266fb4a`。研究 ACP 进程池、指纹、跨 turn 复用和凭证清理。 |
| Paseo | `retain-note-acp-research/paseo`，浅克隆 commit `5d4a1b4ed705cbaee394ea17ac06f72e51d04db9`；另取 PR head `d7e1b8cbf2ddeae8aca0dcb603e4d4654001691d`。研究并发冷启动和 provider-specific timeout。 |
| Octop | `retain-note-acp-research/octop-sparse`，sparse checkout commit `3935f8438b3d9c0e7eb5c690516e52e3d97cd1fe`；另检查仍未合入的 PR #2468 head。研究快速握手、后台加载和 expert 按需启动。 |
| OpenHands SDK | `retain-note-acp-research/openhands`，浅克隆 commit `48454394015dc5599ce179831a0a3bb1bb881013`。研究 session 持久化恢复与启动阶段诊断。 |
| ACP Desktop | `retain-note-acp-research/acp-desktop`，浅克隆 commit `0e2edee90d1582174a0a5371588e04e498b70b8d`；Issue #81 是冷启动证据。 |
| Herdr Mobile | `retain-note-acp-research/herdr-mobile-sparse`，sparse checkout commit `77c2cad83d1cf173773206ae0274f6cea685265b`。其安装数据来自 issue #83，尚未真实 turn 验证。 |

因 Zed/Multica/Octop 等仓库体量或 GitHub 传输不稳定，研究使用 sparse checkout、固定 PR 源码或 GitHub raw/API 作为替代，并在对应章节标明克隆与验证边界。下载的上游源码目录只用于查阅，不加入 RetainNote 的运行依赖。

## 后续实现原则

先为真实子 Agent 启动链路加阶段计时和并发基准，再根据数据优化。热进程复用必须先证明目标 agent 支持需要的 session 生命周期，并绑定启动参数指纹。取消、失败、权限中断、工作区变化或权限配置变化时应销毁或隔离旧进程。冷启动超时要能指出具体阶段；只调长超时不会让用户更快收到结果。
