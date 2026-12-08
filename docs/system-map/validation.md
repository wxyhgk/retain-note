# 测试与运行验证地图

## 自动测试入口

| 范围 | 命令或目录 | 覆盖说明 |
|---|---|---|
| 通用单元测试 | `npm run test:unit` | `tests/`、`packages/*/test/`、`plugins/*/test/` |
| RetainNote 服务端 | `npm run test:server` | 服务端模块、文章和领域服务 |
| AI 能力基线 | `npm run test:ai-capabilities` | 能力树相关后端与受控浏览器场景 |
| 浏览器 E2E | `E2E_ISOLATED=1 npx playwright test -c tests/e2e/playwright.config.ts` | 隔离端口和测试文章 |
| Rust 终端 | `npm run test:terminal` | 终端后台程序 |
| macOS 真机 | `tools/retainnote-app/` 构建后手工检查 | WKWebView、原生窗口、系统权限等 |
| Electron 真机 | `tools/retainnote-electron/` | Chromium 主窗口、内置浏览器桥和桌面行为 |

## 记录验证结论

描述某项功能时区分：

- 自动化测试通过。
- 隔离浏览器测试通过。
- 原生桌面手工验证通过。
- 使用真实 Provider/账号验证通过。
- 尚未验证。

一种验证不替代另一种验证。例如假 Agent 测试不能证明真实模型会选择正确工具，Chromium E2E 也不能证明 WKWebView 的行为一致。

## 仓库安全约束

- 不操作作者正在运行的 RetainNote 服务。
- 不读取或修改作者真实笔记目录。
- 新增测试使用临时目录、fixtures 和隔离端口。
- 不在可提交文档中写个人路径、用户名、设备名或凭证。
- 子模块改动遵循子模块自身的提交流程。

完整开发约定见 [development.md](../development.md)。
