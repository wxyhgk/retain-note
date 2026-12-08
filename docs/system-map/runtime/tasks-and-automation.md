# 后台任务、自动化与通知

| 能力 | 状态 | 入口与实现 | 数据与验证 |
|---|---|---|---|
| 后台任务状态、日志和取消 | 已有 | 后台任务栏 `panels/task-tray.ts` 订阅 `routes/tasks.mjs`，可读日志和取消。通用 `Tasks` 由 `packages/process/tasks.mjs` 实现，状态含运行、完成、失败、取消和中断。使用 `runProgram` 的任务进程单独成组，收到取消后先发终止信号，宽限期后强制结束。 | 笔记根 `.retainnote-cache/tasks.json` 保留有上限的最近记录和截断后的日志。重启时仍在运行的条目标记为中断，原任务不会自动重跑。[状态、恢复、取消和进程组](../../../packages/process/test/tasks.test.mjs) |
| OCR、应用命令与项目应用进程 | 已有 | PDF OCR 由 `tasks/pdf-ocr.mjs` 登记通用任务，小程序桥接 `run` 经 `routes/tasks.mjs` 登记通用任务。项目应用的开发服务器及托管后端由 `apps/project-apps.mjs` 单独管理进程与日志。 | 通用任务使用上述历史；项目进程状态和输出保留在进程内存中。[OCR 任务](../../../src/retainnote/server/tasks/pdf-ocr.test.mjs)、[项目应用进程](../../../src/retainnote/server/apps/project-apps.test.mjs)、[应用命令与诊断](../../../tests/e2e/mini-apps.spec.ts) |
| 文章计算任务 | 已有 | 计算块通过 `plugins/job/server/job-runs.mjs` 独立登记和跟踪计算；服务重启后恢复监视仍在运行的计算。 | 运行索引在笔记根 `.retainnote-jobs.json`，运行记录与已取回的结果在文章资源目录。[计算运行与持久化](../../../plugins/job/test/job-runs.test.mjs) |
| 定时自动化与 AI 定时器 | 已有 | 自动化对话框 `shell/dialogs/AutomationsDialog.tsx` 经 `routes/automations.mjs` 接入 `ai/automations.mjs`，按计划派发 Agent 回合，也管理 Agent 自己的定时器和页面监视任务。 | 笔记根 `chats/automations.json` 保存配置与运行历史。[调度与状态](../../../src/retainnote/server/ai/automations.test.mjs)、[设置与界面](../../../tests/e2e/automations.spec.ts) |
| 每日简报、兴趣发现和对话整理 | 已有 | 助手、设置与消息盒入口分别接入 `notify/daily-brief.mjs`、`notify/interest-finder.mjs` 和 `ai/chat-filing.mjs`。前两项由后台调度，对话整理按设置整理或归档对话。 | 笔记根 `chats/` 中有 `daily-brief.json`、`interest-finder.json`、`chat-filing.json`，简报与发现结果分别在 `briefs/`、`found/` 下。[简报](../../../src/retainnote/server/notify/daily-brief.test.mjs)、[兴趣发现](../../../src/retainnote/server/notify/interest-finder.test.mjs)、[对话整理](../../../src/retainnote/server/ai/chat-filing.test.mjs) |
| 消息盒与外部通道 | 已有 | 消息盒和通知设置经 `routes/notify.mjs`、`routes/qq.mjs` 与 `routes/telegram.mjs` 接入。通知写入 `notify/notice-inbox.mjs`，也可由 `notify/notifier.mjs` 按配置向外部通道投递。QQ 和 Telegram 可绑定账户，与助手收发消息。 | 消息保存在笔记根 `chats/notices.json`，通知配置及绑定状态在笔记根设置，投递记录在代码根 `.retainnote-cache/notify-sent.json`。[消息盒](../../../src/retainnote/server/notify/notice-inbox.test.mjs)、[投递规则](../../../src/retainnote/server/notify/notifier.test.mjs)、[QQ](../../../src/retainnote/server/notify/qq-link.test.mjs)、[Telegram](../../../src/retainnote/server/notify/telegram-link.test.mjs) |
| 通用任务自动重跑或断点续算 | 未实现 | 任务恢复逻辑只装载历史，仍运行的旧记录转为中断。 | [重启路径](../../../packages/process/test/tasks.test.mjs) |

真实 QQ、Telegram 账号的绑定及投递、真实模型生成简报或整理对话、真实 OCR 与外部计算环境均未验证。自动化测试使用临时工作区、受控命令或替身服务。
