# 外部接口与连接

| 接口 | 状态 | 说明 |
|---|---|---|
| `retainnote` CLI | 已有 | 页面、文件、搜索和控制树操作入口，详见 [AI 工具说明](../../ai-tools.md) |
| MCP Server | 已有 stdio 服务；可用操作以当前工具清单为准 | `bin/retainnote-mcp.mjs` |
| ACP Agent | 已有多个 Agent 适配和目录接入；运行时支持各异 | `packages/agents/`、`src/retainnote/server/ai/` |
| Notion | 已有连接和 Markdown 转换，块覆盖面有限 | `src/retainnote/server/notion/` |
| QQ / 通知 | 已有配置、消息和机器人集成，真实账号投递需单独实测 | `src/retainnote/server/notify/` |
| 远程浏览器/iPad | 已有本地配对访问 | [远程与浏览器](../runtime/remote-and-browser.md) |

## 设计边界

- 本地 HTTP API主要服务 RetainNote 自己的前端，不作为稳定外部 API。
- CLI 和 MCP 应调用领域服务，避免复制另一套业务规则。
- ACP 描述 Agent 会话协议，不自动提供 RetainNote 文件树和授权语义。
- 每种外部连接都要记录凭证保存方式、数据出入方向、权限和可撤销方式。
