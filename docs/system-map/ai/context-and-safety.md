# 上下文、执行与安全边界

## 上下文来源

| 来源 | 状态 | 前端入口 | 后端模块 | 持久化 | 验证 |
|---|---|---|---|---|---|
| 当前页面、选中文字、@ 页面、@ 其他对话、图片、文件、长粘贴随消息提交 | 已有 | `ai/panel/Composer.tsx`、编辑器页面菜单「问这篇/问选中内容」 | `server/ai/retainnote-agents.mjs`（`contextBlock`）、`packages/agents/attachments.mjs`、`routes/conversations.mjs`（`/pictures`、`/files`） | 附件随对话存在 `chats/<id>/` | `retainnote-agents.test.mjs`（随消息告知的位置与上下文）；e2e `ai-attached-chip.spec.ts`、`ai-panel.spec.ts`（附文章与选区、@ 页面、贴图、贴文件）。没有独立的 `attachments` 测试文件：`agent-sessions.test.mjs` 测了只带图片的消息送达并留在记录里、排队消息带长粘贴，`files.test.mjs`、`rule-extensions.test.mjs`、`conversation-clone.test.mjs` 直接调用 `attachments.mjs` |
| Pi 的系统提示词带当前位置（打开的文章、选中行）；普通 ACP Agent 由适配器和宿主注入上下文 | 部分：当前位置只写进 Pi 的系统提示词，其他 Agent 靠上一行随消息提交的上下文和各自适配器 | — | `server/ai/pi-agent.mjs`（`_meta.retainnoteContext`）、`retainnote-agents.mjs` | — | `pi-agent.test.mjs`、`retainnote-agents.test.mjs` |
| 上下文接近预算时 Pi 压缩会话并重试，压缩作为条目呈现 | 部分：只对 Pi | `ai/panel/Items.tsx`（`Compaction`） | `packages/agents/context-budget.mjs`、`pi-agent.mjs` | 对话条目 | `context-budget.test.mjs`（预算与超长判定）、`pi-agent.test.mjs`（超预算压缩）、`transcript.test.mjs`（压缩作为条目） |
| 跨轮/跨 Agent 上下文：对话目标、共享记忆、交接摘要、导入的历史会话 | 已有 | `/goal`、记忆窗口、「记住这条？」卡 | `packages/agents/goal.mjs`、`handoff.mjs`、`memory-gate.mjs`、`server/ai/agent-memory.mjs`、`memory-suggest.mjs` | 记忆在笔记文件夹的 `.agents/memory/`（`MEMORY.md`、`preferences.md`），记忆改动史在 `chats/memory-history.json` | `goal.test.mjs`、`handoff.test.mjs`、`memory-gate.test.mjs`、`agent-memory.test.mjs`；e2e `memory-suggest.spec.ts` |

## 执行与防护（分层，不能合成一项）

| 层 | 作用范围 | 状态 | 后端模块 | 验证 |
|---|---|---|---|---|
| OS 沙箱：Pi 的 shell 子进程经 `@anthropic-ai/sandbox-runtime` 限制访问，按对话在模型菜单里选；未选时按本机用户权限运行 | 只 Pi 的 shell 子进程 | 部分：只 Pi | `server/ai/bash-sandbox.mjs`、`ai/panel/ModelMenu.tsx` | `bash-sandbox.test.mjs`、`pi-agent.test.mjs`、`tests/ai-panel-state.test.ts`。真实 macOS 沙箱行为：未验证 |
| 文章保护：Pi 的文件工具不能改文章属性、整篇覆盖或新建 `index.md`，引导用 `update_page`/`create_page` | Pi 与 Pi 的子代理 | 部分：只 Pi | `server/ai/article-guard.mjs` | `article-guard.test.mjs` |
| 受管文件：Pi 的读/写/搜索工具碰不到 RetainNote 设置文件、其它 `*-settings.json`、`.retainnote-rule-extensions/` | Pi 与 Pi 的子代理 | 部分：只 Pi | `server/ai/protected-files.mjs`、`server/ai/assemble.mjs`（`privateFiles`） | 只有代码依据：没有测试直接覆盖 `protected-files.mjs`；`bash-sandbox.test.mjs` 测的是沙箱里的 shell 碰不到受保护文件，属于 OS 沙箱那一层 |
| 危险命令：删目录、丢 git 改动、起开发服务器、杀进程先问作者；子代理没人可问时直接拒绝 | Pi 与 Pi 的子代理 | 部分：只 Pi | `packages/agents/risky-commands.mjs`（`riskOf`）、`server/ai/pi-child-guard.mjs` | `risky-commands.test.mjs`（哪些命令要问）、`pi-child.test.mjs`（子代理挂上命令与文章防护） |
| 不推送 git：经环境变量把 push 指向不存在的 remote helper | 面板里起的所有 Agent | 已有 | `risky-commands.mjs`（`noPushEnv`）、`server/ai/panel-conversations.mjs` | `risky-commands.test.mjs` |
| 许可请求：Agent 运行时自己发起的「要不要允许」 | 各 Agent 自己的策略 | 已有：批准界面通用，是否发起与策略属于 Agent 自身 | `packages/agents/agent-session.mjs`（`#askLeave`、`answer`）、`ai/panel/AskingItems.tsx` | `agent-sessions.test.mjs`（许可请求、允许后执行、拒绝）；e2e `ai-panel.spec.ts` |
| 能力确认：写操作按 operation ID 要求确认或限时授权，只能在本机桌面批准，远程设备不能批准 | 经能力注册表的调用 | 已有 | `server/capabilities/registry.mjs`、`agent-session.mjs`（`retainnoteDesktopApproval`）、`server/ai/capability-tools.mjs` | `registry.test.mjs`（逐次确认、默认拒绝、按 operation ID 授权）、`governance.test.mjs`（远程请求不能授权）、`pi-agent.test.mjs`（远程发起的写被拒） |
| 只读会话：让另一个 AI 看回答（`InlineAi.take` 的 `readOnly`）时只允许读、搜、取 | Pi 的只读会话 | 已有 | `pi-agent.mjs`（`readOnly`）、`packages/agents/inline-ai.mjs`（`READ_ONLY_ENV`） | `inline-ai.test.mjs`、`pi-agent.test.mjs` |
| 工具结果限制：文本超过 60,000 字符给出明确标记的预览；图片只收 PNG/JPEG/GIF/WebP，按文件头校验，不超过 4 MB | Pi 的工具结果 | 部分：只 Pi 的工具结果，外部 Agent 按各自限制 | `server/ai/tool-result-policy.mjs` | `tool-result-policy.test.mjs` |

## 模块入口

- 上下文与提示词：`src/retainnote/server/ai/retainnote-agents.mjs`、`src/retainnote/server/ai/pi-agent.mjs`
- 文件与图片：`packages/agents/attachments.mjs`
- 上下文预算：`packages/agents/context-budget.mjs`
- 记忆：`src/retainnote/server/ai/agent-memory.mjs`、`src/retainnote/server/ai/memory-suggest.mjs`、`packages/agents/memory-gate.mjs`
- 沙箱：`src/retainnote/server/ai/bash-sandbox.mjs`
- 文章与受管文件：`src/retainnote/server/ai/article-guard.mjs`、`src/retainnote/server/ai/protected-files.mjs`
- 命令风险：`packages/agents/risky-commands.mjs`、`src/retainnote/server/ai/pi-child-guard.mjs`
- 结果策略：`src/retainnote/server/ai/tool-result-policy.mjs`

## 验证入口

- `src/retainnote/server/ai/bash-sandbox.test.mjs`、`article-guard.test.mjs`、`tool-result-policy.test.mjs`、`pi-agent.test.mjs`、`pi-child.test.mjs`、`agent-memory.test.mjs`
- `packages/agents/test/context-budget.test.mjs`、`risky-commands.test.mjs`、`handoff.test.mjs`、`memory-gate.test.mjs`、`inline-ai.test.mjs`

## 当前边界

- 文章保护、受管文件、危险命令拦截挂在 Pi 的 `tool_call` 上；Claude Code、Codex 等外部 Agent 不经过这几层，只受自身权限策略和「不推送 git」约束。
- 超长工具结果只给预览：**未实现**通用的「完整结果落盘、AI 按引用继续读」流程。
- AI 进程与服务器进程以同一本机用户运行，进程分离不是权限隔离（见 [架构](../architecture.md#主要所有权)）。

## 注意

不要把「AI 能看见上下文」「确认操作」「写入可撤销」「进程级沙箱」写成同一项安全能力。比较外部项目时分别核实数据来源、执行进程、批准主体和失败后的恢复方式。
