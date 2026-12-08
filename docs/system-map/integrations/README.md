# 外部接口与连接

| 接口 | 状态 | 入口、数据与验证 |
|---|---|---|
| `retainnote` CLI | 已有 | 命令行入口 `bin/retainnote.mjs` 通过 `src/retainnote/ops/` 执行页面、文件与搜索操作，直接读写笔记；实时控制查询接到运行中的 RetainNote。[AI 工具说明](../../ai-tools.md)、[CLI 与领域操作](../../../tests/retainnote-ops.test.ts) |
| MCP stdio | 已有 | `bin/retainnote-mcp.mjs` 按连接模式公布工具。常规操作复用 `ops/operations.mjs`，实时控制树发现和读取走本机服务，经 HTTP 一律只读（见 [控制树接口契约](../ai/control-tree.md#接口契约)）。在提供笔记接口的连接中，`notes.create/search/get/update` 及 `note://` 资源分别提供新建、查询、读取或更新；AI 面板只读模式收窄笔记与控制工具。详见下面的重试与审计。[MCP 客户端契约](../../../tests/retainnote-ops.test.ts) |
| ACP Agent 接入 | 已有 | AI 设置的 Agent 目录与连接通过 `ai/acp-agent-catalog.mjs`、`acp-agent-installer.mjs` 和 `packages/agents/` 接入。目录安装的适配器在代码根 `.retainnote-cache/acp-agents/`，接入配置写笔记根设置，对话写在 `chats/`；会话生命周期见 [Agent 接入与对话](../ai/agents-and-conversations.md)。真实 ACP Agent 的工具选择：未验证。[目录](../../../src/retainnote/server/ai/acp-agent-catalog.test.mjs)、[安装与缓存](../../../src/retainnote/server/ai/acp-agent-installer.test.mjs) |
| Notion | 部分 | 「设置 › 连接 › Notion」、从 Notion 导入、页面菜单发送，经 `routes/notion.mjs` 调用 `notion/notion-connector.mjs`。支持共享页面和数据库导入、Markdown 页面发送与更新，数据库发送未实现；逐项行为以 [搜索、资料库、附件与网页](../content/search-and-files.md) 为准。连接凭证和页面映射保留在笔记根设置，界面只显示连接状态，凭证可从设置清除。真实账号和冷门块：未验证。[转换与冲突处理](../../../src/retainnote/server/notion/notion.test.mjs)、[导入与发送界面](../../../tests/e2e/notion.spec.ts) |
| QQ 和 Telegram | 已有 | 通知设置绑定账号并启停通道，助手与通知模块负责收发；配置与绑定在笔记根设置。真实投递：未验证。见[通知运行时](../runtime/tasks-and-automation.md)。 |
| 远程浏览器及 iPad | 已有 | 通过桌面设置生成配对码，在浏览器或 iPad 连接到本机服务，可在桌面撤销登记设备。iPad 真机：未验证。见[配对与代理](../runtime/remote-and-browser.md)。 |

## MCP 重试与审计

- `notes.create` 和 `notes.update` 要求传入幂等键。`ops/idempotency-ledger.mjs` 将请求摘要及结果写入笔记根 `.retainnote-cache/mcp-idempotency.json`，可重放相同已完成请求，并拒绝用同一个键提交不同请求。[重试与冲突测试](../../../src/retainnote/ops/idempotency-ledger.test.mjs)
- `ops/mcp-audit.mjs` 将 `notes.create` 和 `notes.update` 的调用元数据写入笔记根 `.retainnote-cache/mcp-audit.jsonl`。允许记录操作、结果、标识及幂等键摘要，笔记正文与原始幂等键不在字段清单中。[审计字段与写入测试](../../../src/retainnote/ops/mcp-audit.test.mjs)

本地 HTTP API 是 RetainNote UI 和宿主之间的内部接口。ACP 会话协议与 RetainNote 的文件和能力权限由各自的接线控制。
