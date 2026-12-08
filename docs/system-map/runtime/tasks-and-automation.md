# 后台任务、自动化与通知

## 已有能力

- 后台任务有运行、完成、失败、取消和中断状态，可取消并读取日志。
- 任务历史写入笔记根目录的 RetainNote 缓存，重启后把仍运行的任务标记为中断，不自动重新运行。
- 正常完成的短期任务和最近任务有保留数量上限。
- 启动的任务进程使用独立进程组，取消时先发终止信号，再按宽限期强制结束。
- OCR、项目应用命令和计算任务复用任务状态与日志机制。
- 定时自动化、每日简报、兴趣发现和会话整理由后台服务管理。
- 通知可以进入消息盒，也可经配置的外部通道发送。

## 模块入口

- 任务执行和进程组：`packages/process/tasks.mjs`
- 任务 API：`src/retainnote/server/routes/tasks.mjs`
- OCR：`src/retainnote/server/tasks/pdf-ocr.mjs`
- 自动化：`src/retainnote/server/ai/automations.mjs`
- 通知：`src/retainnote/server/notify/`
- 小程序后台程序：`src/retainnote/server/apps/project-apps.mjs`

## 验证入口

- `packages/process/test/tasks.test.mjs`
- `src/retainnote/server/tasks/pdf-ocr.test.mjs`
- `src/retainnote/server/ai/automations.test.mjs`
- `src/retainnote/server/notify/`
- `src/retainnote/server/apps/project-apps.test.mjs`

## 当前边界

- 中断后只保留状态与输出，不承诺任意任务可以断点续算。
- 任务副作用可能已部分发生。自动重跑前必须有明确幂等键或可验证恢复点。
- 通知服务依赖配置和对应服务可达性；通道显示已配置不等于真实投递已验证。
