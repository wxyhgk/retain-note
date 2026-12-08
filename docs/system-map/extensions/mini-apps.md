# 小程序运行时

| 能力 | 状态 | 入口与实现 | 数据与验证 |
|---|---|---|---|
| 作者应用发现、打开与刷新 | 已有 | 「小程序」图库、命令搜索、文章中的应用块和窗口由 `panels/mini-apps.ts` 接线。`server/apps/mini-apps.mjs` 发现笔记根与代码根的 `apps/`，读取 `app.json` 的页面、块、命令等声明。应用文件变更通过 SSE 发给窗口。 | 源代码在对应 `apps/<id>/`。静态应用没有开发服务器，状态为 `not-required`。[发现与清单](../../../src/retainnote/server/apps/mini-apps.test.mjs)、[窗口、块与文件刷新](../../../tests/e2e/mini-apps.spec.ts) |
| 作者项目应用 | 已有 | `app.json` 的 `dev` 和本机 `app.local.json` 配置启动方式。`project-apps.mjs` 管理前端开发服务器及可选后端，`app-proxy.mjs` 通过 RetainNote 同源应用路径及其 `/api/` 子路径转发。窗口可以查看输出和单独重启托管后端。 | 进程状态与截断后的输出只在服务器内存中。[启动、停止、后端与代理](../../../src/retainnote/server/apps/project-apps.test.mjs) |
| 本机托管数据与代码检查点 | 已有 | `app-bridge.ts` 将文件与 JSON 请求交给 `routes/app-data.mjs`、`apps/app-data.mjs`。窗口菜单经 `app-checkpoints.mjs` 保存和恢复应用代码。 | 托管数据在**笔记根**的 `app-data/<id>/`，应用代码检查点在**代码根**的 `.retainnote-cache/app-checkpoints/`。[文件读写与修订检查](../../../src/retainnote/server/apps/app-data.test.mjs)、[代码检查点](../../../src/retainnote/server/apps/app-checkpoints.test.mjs) |
| 桥接与声明式能力节点 | 已有 | 作者应用使用同源 iframe，未加 iframe 沙箱，桥接每次调用无需权限弹窗。`app-capabilities.mjs` 将 `status`、`csv-preflight` 两种受支持的声明接入控制树。 | 「调试信息」读取 `routes/tasks.mjs` 中按应用保留的近期桥接记录（方法、耗时、成败），服务器重启后清空。应用托管数据可跨窗口保留。[能力节点](../../../src/retainnote/server/apps/app-capabilities.test.mjs)、[数据与运行诊断](../../../tests/e2e/mini-apps.spec.ts) |
| 静态 `.retainnoteapp` 导入与导出 | 已有 | 「导入小程序」及应用菜单经 `routes/app-packages.mjs`、`app-packages.mjs` 校验并安装或导出静态文件。包的页面由独立回环静态服务器提供，`package-frame.ts` 使用只有 `allow-scripts` 的 iframe 沙箱和绑定当前页面的桥接。 | 已导入的包在笔记根的 `app-packages/`。[包格式、非法条目与静态资源隔离](../../../src/retainnote/server/apps/app-packages.test.mjs) |
| 导入包的特权桥接 | 部分 | 前端的 `panels/app-permissions.mjs` 校验包声明的权限并要求逐次确认，涉及文章的操作绑定当前页。服务端对托管数据、受限公开网页 GET 和宿主命令也检查对应声明。接线有缺口：`approvePackageCall(app, method, args, currentArticle, confirm)` 要五个参数，`panels/mini-apps.ts` 的 `observeCall` 只传了四个，确认函数落在 `currentArticle` 的位置、`confirm` 为空。按代码读，窗口里除 `toast` 外的特权调用会在弹确认前就出错（失败即拒绝，不会放行）；没有实测，窗口端到端流程：未验证。 | 确认按调用发生，无持久授权。允许执行的宿主命令通过后台任务运行，使用当前宿主用户权限。[门禁函数测试](../../../src/retainnote/server/apps/app-permissions.test.mjs) |
| 从 Git 安装或用导入包托管项目后端 | 未实现 | 包导入校验拒绝 `dev` 项目声明，导入界面接收静态包文件。 | [包校验](../../../src/retainnote/server/apps/app-packages.test.mjs) |

导入第三方包后从实际窗口完成特权调用、跨设备打开包与第三方分发仍未验证。应用各阶段目标见[应用设计与运行时](../../apps-design.md)。
