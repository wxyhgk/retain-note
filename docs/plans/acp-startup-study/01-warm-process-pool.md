# 进程热复用：Multica 的实现

本文只记录 Multica 当前源码里可核对的进程复用机制。它的热池明确服务于 Claude Code 与 Codex 等常驻进程，代码有 provider 专用的生命周期适配，并非任意 ACP Agent 都能直接共用同一个 session。引用链接固定在研究时的上游提交 `cdd784abad7ceb1bd26be07998358fb58266fb4a`，热池最初引入提交为 `23dfa0ab71b37a9b33bc2a1b8efa4db354ed0b77`。仓库按 `server/pkg/agent` 与 `server/internal/daemon` 做了 sparse checkout，源码行与该提交对应。 [warm_pool.go](https://github.com/multica-ai/multica/blob/cdd784abad7ceb1bd26be07998358fb58266fb4a/server/pkg/agent/warm_pool.go#L17-L70)

## 它解决的成本

热池的目标不是让模型推理变快，而是避免同一会话的后续任务重复启动 CLI 或 app-server、刷新模型目录、重连 MCP、重做冷 WebSocket 握手。一次成功的任务结束后，健康进程可以按 provider 和会话 ID 暂存，下次同一会话使用时再取出。 [warm_pool.go](https://github.com/multica-ai/multica/blob/cdd784abad7ceb1bd26be07998358fb58266fb4a/server/pkg/agent/warm_pool.go#L55-L70)

进程身份由 `(provider, sessionID)` 定位，另外保存启动指纹。取出时先移除池项并停止过期计时器，再检查进程存活和指纹。进程已死或启动条件变化时会关闭旧进程并返回未命中，由调用方走冷启动。锁只保护池结构，进程健康检查与关闭放在锁外执行。 [warm_pool.go](https://github.com/multica-ai/multica/blob/cdd784abad7ceb1bd26be07998358fb58266fb4a/server/pkg/agent/warm_pool.go#L134-L172)

## 池容量与回收

默认最多保留 8 个空闲进程，每个进程空闲 15 分钟后自动回收。插入超过容量时淘汰最早停放的一项。两项都是可配置参数，也有环境变量开关能关闭热池。池关闭时会并行关闭所有空闲进程，并返回进程树是否全部确认退出。 [warm_pool.go](https://github.com/multica-ai/multica/blob/cdd784abad7ceb1bd26be07998358fb58266fb4a/server/pkg/agent/warm_pool.go#L17-L27) · [warm_pool.go](https://github.com/multica-ai/multica/blob/cdd784abad7ceb1bd26be07998358fb58266fb4a/server/pkg/agent/warm_pool.go#L81-L131) · [warm_pool.go](https://github.com/multica-ai/multica/blob/cdd784abad7ceb1bd26be07998358fb58266fb4a/server/pkg/agent/warm_pool.go#L174-L250) · [warm_pool.go](https://github.com/multica-ai/multica/blob/cdd784abad7ceb1bd26be07998358fb58266fb4a/server/pkg/agent/warm_pool.go#L283-L327)

`Acquire` 将匹配项从 idle pool 移到 active ownership，任务完成后才可能重新 `Park`。这避免两个并发任务同时拿到同一条 session。停放前先确认执行结果成功、没有取消或超时、没有协议错误、会话 ID 有效且进程存活。Claude 的停放条件还排除异步工具任务，避免还在后台工作的进程被当作空闲复用。 [claude.go](https://github.com/multica-ai/multica/blob/cdd784abad7ceb1bd26be07998358fb58266fb4a/server/pkg/agent/claude.go#L268-L311) · [codex.go](https://github.com/multica-ai/multica/blob/cdd784abad7ceb1bd26be07998358fb58266fb4a/server/pkg/agent/codex.go#L1692-L1721)

## 启动指纹与隔离

指纹覆盖会改变 session 语义的输入，包括 provider、可执行文件、启动前缀和参数、工作目录、模型、思考级别、服务层级、MCP 配置、配置文件内容摘要、运行时 brief 摘要、额外标记以及所有非易变环境变量。环境变量先排序，再按有标签的字段写入 SHA-256，避免 map 顺序影响指纹。Claude 的 `--resume` 会从指纹参数中移除，让创建原会话的冷启动和继续同一会话的热启动命中同一个池项。 [warm_pool.go](https://github.com/multica-ai/multica/blob/cdd784abad7ceb1bd26be07998358fb58266fb4a/server/pkg/agent/warm_pool.go#L329-L430) · [claude_process.go](https://github.com/multica-ai/multica/blob/cdd784abad7ceb1bd26be07998358fb58266fb4a/server/pkg/agent/claude_process.go#L330-L353)

每轮任务的 token、task ID 等短期凭证不会进入常驻进程的静态环境。进程只持有一个私有 overlay 文件路径，任务开始前原子写入当前凭证，任务结束后原子清除。文件只接受显式白名单字段，POSIX 权限为 `0600`，读取时先清空所有易变环境变量，overlay 缺失或标记 inactive 时保持未设置状态，让包装 CLI 按失败关闭处理。 [task_env_file.go](https://github.com/multica-ai/multica/blob/cdd784abad7ceb1bd26be07998358fb58266fb4a/server/pkg/agent/task_env_file.go#L12-L83) · [task_env_file.go](https://github.com/multica-ai/multica/blob/cdd784abad7ceb1bd26be07998358fb58266fb4a/server/pkg/agent/task_env_file.go#L86-L161) · [task_env_file.go](https://github.com/multica-ai/multica/blob/cdd784abad7ceb1bd26be07998358fb58266fb4a/server/pkg/agent/task_env_file.go#L164-L188)

热进程使用独立临时目录和受控 MCP 配置文件。进程关闭时清除任务凭证、关闭 stdin，短暂等待正常退出，再按进程组发信号并清理临时目录，避免只杀 leader 后留下子进程。 [claude_process.go](https://github.com/multica-ai/multica/blob/cdd784abad7ceb1bd26be07998358fb58266fb4a/server/pkg/agent/claude_process.go#L95-L125) · [claude_process.go](https://github.com/multica-ai/multica/blob/cdd784abad7ceb1bd26be07998358fb58266fb4a/server/pkg/agent/claude_process.go#L172-L220) · [claude_process.go](https://github.com/multica-ai/multica/blob/cdd784abad7ceb1bd26be07998358fb58266fb4a/server/pkg/agent/claude_process.go#L155-L170)

## 测试思路

Claude 和 Codex 都用临时目录中的 fake CLI 跑同一组 cold/warm turn。禁用池时三个任务应启动三个进程，启用池时首次冷启动后复用同一进程。测试同时验证流式输出、最终结果、session/thread ID、usage 只统计当前轮，以及错误轮结束后池为空。 [warm_pool_parity_test.go](https://github.com/multica-ai/multica/blob/cdd784abad7ceb1bd26be07998358fb58266fb4a/server/pkg/agent/warm_pool_parity_test.go#L108-L225) · [warm_pool_parity_test.go](https://github.com/multica-ai/multica/blob/cdd784abad7ceb1bd26be07998358fb58266fb4a/server/pkg/agent/warm_pool_parity_test.go#L227-L339)

另有池生命周期测试覆盖命中、指纹不匹配淘汰、LRU 容量限制、TTL 和环境变量配置。守护进程测试验证自定义命令和 worktree 模式不会误用共享池，说明是否可复用是执行环境策略的一部分。 [agent pool tests](https://github.com/multica-ai/multica/blob/cdd784abad7ceb1bd26be07998358fb58266fb4a/server/pkg/agent/warm_pool_test.go#L120-L199) · [daemon tests](https://github.com/multica-ai/multica/blob/cdd784abad7ceb1bd26be07998358fb58266fb4a/server/internal/daemon/warm_pool_test.go#L1-L31)

## 对 RetainNote 的映射

RetainNote 已有空闲 Agent 会话回收和一条预热 spare session。面板普通对话走 `AgentSessions.prepare()`，新对话可以领取预启动会话；委派管理器目前直接调用 `sessions.start()`，因此每个子 Agent 冷启动仍会单独拉起适配器并完成 `initialize` 与 `session/new`。这意味着可以先复用现有 spare 机制减少首个子任务延迟，再评估更完整的多 session 进程复用。 [agent-sessions.mjs](../../../packages/agents/agent-sessions.mjs:169) · [delegation-manager.mjs](../../../packages/agents/delegation-manager.mjs:175) · [agent-session.mjs](../../../packages/agents/agent-session.mjs:475)

Multica 的适用边界值得保留。其具体适配依赖 Claude 与 Codex 私有或 provider-specific 的常驻协议和任务 overlay，并不能推导出任意 ACP server 都支持“一个连接承载多个 session”或“同一 session 跨任务重置状态”。RetainNote 若做通用 ACP 池，应先按 Agent 声明和实测能力决定是否复用进程，分别区分单连接多 session、单连接单 session 和只能冷启动的 Agent。 [claude_process.go](https://github.com/multica-ai/multica/blob/cdd784abad7ceb1bd26be07998358fb58266fb4a/server/pkg/agent/claude_process.go#L19-L25) · [codex_process.go](https://github.com/multica-ai/multica/blob/cdd784abad7ceb1bd26be07998358fb58266fb4a/server/pkg/agent/codex_process.go#L129-L156)

建议后续开发先以同一对话的重复委派为对象测量冷启动、复用命中率、进程 RSS、超时与取消回收。初始实现可从有明确 resume/load 行为的 Agent 开始，设置小的 idle 上限与 TTL，冷启动继续作为必达回退。每轮凭证和权限环境必须重新校验，配置指纹变化时销毁旧进程，取消、失败、超时和未确认退出的进程不进入 idle pool。研究报告不假定池化一定减少模型首 token 延迟，需将 spawn、ACP initialize、session setup、首个 prompt 响应分段计时。

## 尚未验证

本章依据上游源码与 fake CLI 测试整理，没有在本机运行 Multica，也没有用真实 Claude Code 或 Codex 测其热复用延迟。上游测试能证明进程复用和行为一致性，不是各平台上的内存或延迟基准。 [warm_pool_parity_test.go](https://github.com/multica-ai/multica/blob/cdd784abad7ceb1bd26be07998358fb58266fb4a/server/pkg/agent/warm_pool_parity_test.go#L108-L339)
