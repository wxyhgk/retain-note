# 测试与运行验证地图

## 自动测试入口

| 范围 | 命令 | 覆盖说明 |
|---|---|---|
| 本机单元与服务端 | `npm test` | 依次运行 `npm run test:unit` 和 `npm run test:server`。前者覆盖仓库通用、包与插件的 TypeScript 单测，后者覆盖服务端、文章、包与插件的 JavaScript 单测。 |
| AI 能力分阶段验收 | `npm run test:ai-capabilities -- <阶段>` | [验收脚本](../../scripts/check-ai-capabilities.mjs) 提供 `baseline`（默认）、`phase1`、`phase2`。每档跑 Node 与隔离 Chromium、WebKit，并核对要求的用例。基线含能力、通知、Pi 和 UI 基础；第一阶段加控制树与权限治理；第二阶段加文件权限验收。输出在 `test-results-ai-capabilities/`。 |
| 浏览器 E2E | `E2E_ISOLATED=1 npm run test:e2e` | 等同于在隔离模式运行对应的 [Playwright 配置](../../tests/e2e/playwright.config.ts)。[测试服务器](../../tests/e2e/server.mjs) 使用独立服务地址、临时代码根与测试文章，可指定用例路径或浏览器。 |
| Rust 终端 | `npm run test:terminal` | 运行 Rust 终端 crate 测试。服务端另有[宿主包装与终端票据测试](../../src/retainnote/server/system/terminal-host.test.mjs)，其中需实际终端二进制的用例在未构建时会跳过。 |
| Electron 桥模块 | `node --test tools/retainnote-electron/src/{browser-tabs,browser-cdp,cdp-bridge}.test.ts` | 覆盖隔离会话分区、CDP 操作和本机桥协议。 |

## 记录验证结论

功能状态使用「已有／部分／未实现」。验证单独注明具体命令、结果和环境。只读过代码或测试文件时写明证据范围；需要真机、真实 Provider 或账号且未实测时标为「未验证」。

- Chromium 和 WebKit 用例覆盖其各自运行环境。Tauri 的原生窗口、WKWebView、系统权限与救援入口需在 [macOS 宿主](../../tools/retainnote-app/) 检查。
- Electron 桥模块的测试覆盖协议和操作边界。真实浏览器登录分区、原生窗口与控制流程需在 [Electron 宿主](../../tools/retainnote-electron/) 检查。
- 远程配对自动化测试覆盖代理服务。[iPad 客户端](../../tools/retainnote-ipad/) 的扫码、证书校验及断线重连需在设备上检查。
- 假 Agent、受控 OCR 或模拟外部服务验证各自接线。真实工具选择、计算环境和外部账号投递需单独验证。

端到端测试使用隔离服务、临时数据与 fixtures。仓库的完整约定见[开发指南](../development.md)。
