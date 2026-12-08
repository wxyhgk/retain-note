# 远程访问与浏览器

## 远程设备访问

| 能力 | 状态 | 入口与实现 | 数据与验证 |
|---|---|---|---|
| 独立 HTTPS 配对入口 | 已有 | 「设置 › 连接 › 其他设备访问」通过 `routes/settings.mjs` 启停、生成配对码或移除设备。`remote/remote-access.mjs` 默认关闭入口，配对码五分钟内有效且只能使用一次。已配对的请求经代理转到本机服务，代理标记来源，桌面专用设置可据此拒绝。 | 证书材料在笔记根 `.retainnote-cache/remote/`，设备凭证哈希在笔记根设置。浏览器持有配对 Cookie。[配对、撤销、代理与事件恢复](../../../src/retainnote/server/remote/remote-access.test.mjs)、[设置与浏览器配对](../../../tests/e2e/remote-access.spec.ts) |
| iPad 客户端 | 已有 | 扫描桌面二维码后，`Mac.swift` 按证书指纹连接，`RetainNoteWebView.swift` 打开代理后的页面。 | 设备凭证保存在系统钥匙串，连接元数据保存在设备设置。服务端配对有自动测试，iPad 真机扫码、重连与撤销未验证。[客户端源码](../../../tools/retainnote-ipad/RetainNote.swiftpm/App/) |
| 脱离宿主的离线使用或云同步 | 未实现 | 浏览器与 iPad 访问均依赖宿主在线。 | 代理和客户端源码同上。 |

## 浏览器入口

| 能力 | 状态 | 入口与实现 | 数据与验证 |
|---|---|---|---|
| Tauri 桌面侧栏 | 已有 | 浏览器面板 `panels/native-browser.tsx` 调用 `tools/retainnote-app/src/browser.rs` 的 `sidebar_browser` 和选区命令。用户手动导航、阅读并可把选区附到 AI 草稿。 | 侧栏操作经宿主 WebView。浏览器用例替换了原生桥，WKWebView 真机行为未验证。[侧栏与选区](../../../tests/e2e/native-browser.spec.ts) |
| Electron 桌面侧栏与 AI 交互 | 已有 | 同一面板的 Electron 接线连接 `browser-tabs.ts` 管理标签和用户选区。传入桌面桥配置时，`electron-browser.mjs` 注册 `browser` 能力，提供标签列表、无障碍快照、截图、点击及输入。写操作要求本地桌面可写上下文和逐次确认。 | 浏览器登录状态在 Electron 持久会话分区，标签集合保留在宿主进程。原生窗口和真实登录网页上的动作未验证。[服务端能力](../../../src/retainnote/server/capabilities/electron-browser.test.mjs)、[标签与会话](../../../tools/retainnote-electron/src/browser-tabs.test.ts)、[CDP 动作](../../../tools/retainnote-electron/src/browser-cdp.test.ts)、[桥接](../../../tools/retainnote-electron/src/cdp-bridge.test.ts) |
| 公开网页读取 | 已有 | 未接入 Electron 桥时，宿主注册 `capabilities/browser.mjs` 的 `browser` 能力，从隔离渲染上下文读取公开网页的静态文本、快照或截图。另有网页剪藏界面，经 `routes/web.mjs` 调用服务端网页读取。 | 读取不复用登录会话，剪藏结果可写入文章。[隔离读取能力](../../../src/retainnote/server/capabilities/browser.test.mjs)、[剪藏](../../../tests/e2e/web-clip.spec.ts) |
| 跨宿主 AI 浏览器控制 | 部分 | 点击和输入由 Electron 桥提供，Tauri 侧栏提供用户操作与选区。 | 各宿主的验证入口见上。 |
