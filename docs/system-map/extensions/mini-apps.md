# 小程序运行时

## 已有能力

- 仓库内置应用和笔记目录中的用户应用都由应用管理服务发现。
- 应用支持静态页面或托管项目后端，后端由宿主分配端口并通过统一 `/api/` 代理访问。
- 应用有受控持久化数据目录、应用元数据和运行状态接口。
- 声明式 `app.json` 可提供页面、能力节点和权限声明，UI 可在侧栏、悬浮或独立窗口展示。
- 桥接 API 暴露页面能力，调用有日志可诊断；应用变更可以触发窗口刷新。
- 应用包导入导出和第三方运行边界按第四阶段持续演进，应以当前 `app-packages`、权限和代理实现核对具体支持项。

## 模块入口

- 设计阶段和非目标：`docs/apps-design.md`
- UI 与窗口：`src/retainnote/panels/mini-apps.ts`、`src/retainnote/wiring/`
- 服务端：`src/retainnote/server/apps/`
- API：`src/retainnote/server/routes/app-data.mjs`、`app-packages.mjs` 及应用相关路由
- 应用 SDK：`apps/`、`.agents/skills/retainnote-mini-apps/`

## 验证入口

- `src/retainnote/server/apps/mini-apps.test.mjs`
- `src/retainnote/server/apps/app-data.test.mjs`
- `src/retainnote/server/apps/project-apps.test.mjs`
- `src/retainnote/server/apps/app-capabilities.test.mjs`
- `tests/e2e/` 中的小程序运行测试

## 边界

- 同源应用代码运行在宿主页面权限内，权限弹窗和桥接门禁要以具体调用路径验证。
- 静态页没有独立开发服务器，其状态不应误报为独立服务“停止”。
- 应用持久化与笔记正文持久化是不同存储区。
- `.retainnoteapp` 包的来源校验、权限提示和跨源 iframe 隔离要按当前实现与阶段计划分别核实。
