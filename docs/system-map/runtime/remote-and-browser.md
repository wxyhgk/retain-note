# 远程访问与浏览器

## 远程设备访问

- 独立 HTTPS 入口默认关闭，只允许配对设备访问。
- 配对码短时、一次性使用；设备凭证以哈希形式保存，可逐台撤销。
- 浏览器与 iPad 客户端经远程代理访问运行在本机的 RetainNote。
- 远程请求有来源标记，桌面专用设置和特权操作可拒绝远程来源。

模块：`src/retainnote/server/remote/remote-access.mjs`、`src/retainnote/server/routes/reach.mjs`、`tools/retainnote-ipad/`。

## 浏览器能力

- RetainNote UI 有网页阅读/剪藏相关能力。
- 桌面版集成浏览器可保存会话状态，并通过桌面桥暴露当前标签页信息。
- Electron 浏览器桥通过私有本机通道向服务端提供标签、快照、截图和动作能力。
- AI 可用范围由 `browser` / `electron-browser` 能力包、宿主连接状态和具体权限检查共同决定。

模块：`src/retainnote/panels/native-browser.tsx`、`src/retainnote/server/capabilities/browser.mjs`、`electron-browser.mjs`、`tools/retainnote-electron/src/`、`docs/plans/electron-browser.md`。

## 验证入口

- `src/retainnote/server/remote/` 下的测试
- `src/retainnote/server/capabilities/browser.test.mjs`
- `src/retainnote/server/capabilities/electron-browser.test.mjs`
- Electron 桥的 `tools/retainnote-electron/src/*.test.ts`
- `docs/plans/electron-browser.md` 中的剩余验收项

## 当前边界

- 远程访问是本机服务的代理，不是云同步或离线漫游。
- 浏览器可读、可截图和可执行点击/输入需分别验证。不能因浏览器窗口能打开就推断 AI 控制已正常。
- 不把“用户已登录网页”的状态写成第三方网站授权或 API 接入。
