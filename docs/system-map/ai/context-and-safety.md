# 上下文、执行与安全边界

## 上下文来源

- 当前页面、选中文字、@ 提及页面、引用的对话、图片和文件可随消息提交。
- Pi 提示词会说明可用的 RetainNote 能力与当前上下文；普通 ACP Agent 由适配器和宿主注入上下文。
- 对话上下文接近模型预算时，Pi 可压缩会话并重试请求；压缩过程会作为会话条目呈现。
- 对话目标、共享记忆、交接摘要和历史会话导入提供跨轮或跨 Agent 上下文。

## 执行与防护

- Pi 的 shell OS 沙箱按对话选择，启用时经 `@anthropic-ai/sandbox-runtime` 限制子进程访问。
- 未启用时，Pi 的 shell 子进程按当前本机用户权限运行。
- 受保护文章、危险命令、文件操作、能力授权和桌面批准分别由不同层处理。
- ACP Agent 的权限策略属于 Agent 自身运行时，不自动等同于 Pi 沙箱。
- 工具结果有文本长度和图片类型、签名、大小限制；超长文本是明确标记的预览，当前没有通用完整结果落盘引用。

## 模块入口

- 上下文与提示词：`src/retainnote/server/ai/retainnote-agents.mjs`、`src/retainnote/server/ai/pi-agent.mjs`
- 文件与图片：`packages/agents/attachments.mjs`
- 上下文预算：`packages/agents/context-budget.mjs`
- 沙箱：`src/retainnote/server/ai/bash-sandbox.mjs`
- 文件保护：`src/retainnote/server/ai/protected-files.mjs`
- 命令风险：`packages/agents/risky-commands.mjs`、`src/retainnote/server/ai/pi-child-guard.mjs`
- 结果策略：`src/retainnote/server/ai/tool-result-policy.mjs`

## 验证入口

- `src/retainnote/server/ai/bash-sandbox.test.mjs`
- `src/retainnote/server/ai/article-guard.test.mjs`
- `src/retainnote/server/ai/tool-result-policy.test.mjs`
- `packages/agents/test/handoff.test.mjs`
- `packages/agents/test/agent-sessions.test.mjs`

## 注意

不要把“AI 能看见上下文”“确认操作”“写入可撤销”“进程级沙箱”写成同一项安全能力。比较外部项目时分别核实数据来源、执行进程、批准主体和失败后的恢复方式。
