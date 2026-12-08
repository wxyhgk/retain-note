# 虚拟控制树与能力治理

## 用户与 Agent 能力

- 以 `list / read / write / invoke` 为固定原语，按路径发现运行时状态与动作。
- 内置页面、设置、文件、浏览器和扩展能力通过 CapabilityRegistry 注册为能力包。
- 能力包声明 ID、版本、操作权限、参数 JSON Schema 和执行器，也可声明控制树节点。
- 权限以 operation ID 为授权键。读操作可允许，写操作可要求确认或限时授权。
- 能力包可启用、停用和替换。替换通过校验后发布，旧调用排空后释放旧包。
- 审计记录调用状态；部分设置写入可经消息盒撤销。
- `/extensions` 规则包可先提交、运行正反例，再由桌面用户针对内容摘要批准。

## 模块入口

- 核心注册表：`src/retainnote/server/capabilities/registry.mjs`
- 内置包装配：`src/retainnote/server/capabilities/`、`src/retainnote/server/ai/assemble.mjs`
- Pi 工具：`src/retainnote/server/ai/capability-tools.mjs`
- 控制树 API：`src/retainnote/server/routes/control-tree.mjs`
- MCP 服务：`bin/retainnote-mcp.mjs`
- 规则扩展：`src/retainnote/server/capabilities/rule-extensions.mjs`、`src/retainnote/server/routes/rule-extensions.mjs`
- 治理界面：`src/retainnote/shell/dialogs/CapabilityGovernance.tsx`、`RuleExtensionSettings.tsx`
- 验收标准：`docs/plans/ai-capability-acceptance.md`

## 验证入口

- `src/retainnote/server/capabilities/registry.test.mjs`
- `src/retainnote/server/capabilities/virtual-paths.test.mjs`
- `src/retainnote/server/capabilities/governance.test.mjs`
- `src/retainnote/server/capabilities/rule-extensions.test.mjs`
- `src/retainnote/server/ai/pi-agent.test.mjs`

## 边界

- Pi 已直接使用四个控制树原语。外部 Agent 能力取决于 MCP/客户端接线，不应仅凭注册表存在推断所有客户端已接入。
- 扩展批准凭证与操作执行确认是不同检查。
- OS 沙箱只约束经过沙箱启动的子进程，不自动约束服务进程内的文件 API 或所有 Agent。
- 第三方扩展代码是可执行代码。声明式规则包与任意插件代码的信任边界不同。
