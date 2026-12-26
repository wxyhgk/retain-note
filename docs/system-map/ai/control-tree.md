# 虚拟控制树与能力治理

## 能力与状态

| 能力 | 状态 | 前端入口 | 后端模块 | 持久化 | 验证 |
|---|---|---|---|---|---|
| 启用的技能按需读取，按 AI 转发内置 MCP | 已有 | 设置 → 插件 → 技能、MCP | `capabilities/skills.mjs`、`routes/agent-tools.mjs`、`ai/assemble.mjs` | `.retainnote-skills.json`、`agents.mcpDisabled` | `skills.test.mjs`、`assemble.test.mjs`、`agent-tools.spec.ts` |
| 以 `list / read / write / invoke` 为固定原语，按路径发现运行时状态与动作 | 已有 | — | `server/capabilities/registry.mjs`、`routes/control-tree.mjs`（`POST /control-tree/<method>`） | — | `registry.test.mjs`、`virtual-paths.test.mjs` |
| 内置能力包：`pages`、`files`、`settings`、`browser`（公开网页只读，或 Electron 宿主的受控浏览器）、`runtime-status`，另有 ACP 目录、对话文件、小程序与规则包注册的能力 | 已有 | — | `server/capabilities/`、`server/ai/assemble.mjs`、`server/capabilities/remote-package.mjs`（AI 进程的能力以远程包注册进服务器的注册表） | — | `registry.test.mjs`、`files.test.mjs`、`runtime-status.test.mjs`、`browser.test.mjs`、`electron-browser.test.mjs`；AI 进程以远程包注册由 `server/ai-boundary.test.mjs` 守边界 |
| 能力包声明 ID、版本、操作权限、参数 JSON Schema 和执行器，也可声明控制树节点 | 已有 | — | `registry.mjs` | — | `registry.test.mjs` |
| 权限以 operation ID 为授权键：读默认允许（`allow`），写默认确认（`confirm`），也可限时授权（`grant`，到期失效） | 已有 | 设置 › 能力（`shell/dialogs/CapabilityGovernance.tsx`） | `registry.mjs`（`grant`）、`routes/capability-governance.mjs` | 限时授权只在内存里，重启后失效 | `registry.test.mjs`（按 operation ID 授权、默认拒绝、逐次确认、到期）、`governance.test.mjs`（桌面授权到期与撤销、远程不能授权） |
| 能力包启用、停用；替换经校验后发布，旧调用排空后释放旧包 | 已有 | 同上 | `registry.mjs`（`drain`）、`capabilities/package-settings.mjs` | 设置文件的 `capabilities.disabled` | `registry.test.mjs`（替换不打断进行中的调用、切换后旧工具隐藏）、`package-settings.test.mjs`（启停） |
| 审计记录调用、授权等事件 | 已有 | 同上（`GET /capability-audit`） | `capabilities/audit.mjs`、`registry.mjs` | 笔记文件夹的 `.retainnote-cache/capability-audit.jsonl` | `governance.test.mjs`、`registry.test.mjs`（审计不记参数与结果） |
| AI 可改部分设置（主题、正文字号、语言、通知开关、模型设置），改后通知并可撤销 | 部分：撤销记录只在 AI 进程内存里，重启后不可撤销 | 消息盒「助手」 | `capabilities/settings.mjs` | 见 [change-safety.md](../content/change-safety.md) | `settings.test.mjs`；e2e `ai-capability-settings.spec.ts`（需单独的 Pi 测试环境，本次未跑） |
| `/extensions` 规则包：提交、跑正反例、桌面用户按内容摘要批准；目前规则包只有 CSV 校验规则一类 | 部分：规则类型只有 CSV 校验一类 | `shell/dialogs/RuleExtensionSettings.tsx` | `capabilities/rule-extensions.mjs`、`capabilities/csv-rules.mjs`、`routes/rule-extensions.mjs` | 笔记文件夹的 `.retainnote-rule-extensions/`（按摘要存包，`approved.json` 带 HMAC 签名） | `rule-extensions.test.mjs` |
| 各 Agent 接入控制树 | 部分：Pi 直接用 `list_capabilities`、`read_control`、`write_control`、`invoke_capability`（写要确认）；支持 MCP 的 ACP Agent 新建或恢复会话时自动挂上 `retainnote-mcp`，控制树只读（`control_write` 被拒，`invoke` 只能调读操作）；Pi 不接 MCP | — | `server/ai/capability-tools.mjs`、`server/ai/assemble.mjs`（`mcpServersOf`）、`bin/retainnote-mcp.mjs` | — | `pi-agent.test.mjs`、`assemble.test.mjs`、`tests/retainnote-ops.test.ts` |

## 模块入口

- 核心注册表：`src/retainnote/server/capabilities/registry.mjs`
- 内置包装配：`src/retainnote/server/capabilities/`、`src/retainnote/server/ai/assemble.mjs`、`src/retainnote/server/capabilities/remote-package.mjs`
- Pi 工具：`src/retainnote/server/ai/capability-tools.mjs`
- 控制树 API：`src/retainnote/server/routes/control-tree.mjs`
- 授权与审计 API：`src/retainnote/server/routes/capability-governance.mjs`
- MCP 服务：`bin/retainnote-mcp.mjs`
- 规则扩展：`src/retainnote/server/capabilities/rule-extensions.mjs`、`src/retainnote/server/capabilities/csv-rules.mjs`、`src/retainnote/server/routes/rule-extensions.mjs`
- 治理界面：`src/retainnote/shell/dialogs/CapabilityGovernance.tsx`、`src/retainnote/shell/dialogs/RuleExtensionSettings.tsx`
- 验收标准（计划文档，不算实现）：`docs/plans/ai-capability-acceptance.md`

## 验证入口

- `src/retainnote/server/capabilities/registry.test.mjs`、`virtual-paths.test.mjs`、`governance.test.mjs`、`package-settings.test.mjs`、`rule-extensions.test.mjs`、`settings.test.mjs`
- `src/retainnote/server/ai/pi-agent.test.mjs`、`src/retainnote/server/ai/assemble.test.mjs`
- `tests/retainnote-ops.test.ts`（MCP 与命令行）
- `npm run test:ai-capabilities`（能力树后端 + 受控浏览器，见 [validation.md](../validation.md)；本次未跑）

## 接口契约

- `POST /api/retainnote/control-tree/{list,read,write,invoke}`：MCP 与 `retainnote` 命令共用，**一律以只读上下文执行**，`write` 和写类 `invoke` 被拒（403）；带远程标记的请求直接 403。
- 能力错误码映射：`unavailable` → 404、`denied` → 403、`invalid_input` → 400。
- 写控制树只有一条路：Pi 进程内的 `write_control` / `invoke_capability`，写操作要本机桌面确认或在有效的限时授权内。

## 边界

- 外部 Agent 能否用控制树取决于它是否支持 MCP；能用时也只有只读。`retainnote` 命令经 HTTP 同样只读。
- 扩展批准凭证（规则包摘要）与操作执行确认（operation ID）是不同检查。
- OS 沙箱只约束经过沙箱启动的子进程，不自动约束服务进程内的文件 API 或所有 Agent。
- 第三方扩展代码是可执行代码。声明式规则包与任意插件代码的信任边界不同。
