# Electron 共享浏览器桥接

## 数据路径

Electron 主进程管理持久化 WebContentsView 标签。主进程内的 CDP adapter 读取 Accessibility Tree、截图和执行受限动作。RetainNote 服务通过启动环境中的 RETAINNOTE_BROWSER_BRIDGE_URL 与 RETAINNOTE_BROWSER_BRIDGE_TOKEN 访问 Electron 主进程的私有 loopback HTTP bridge。

服务在 CapabilityRegistry 中注册 browser v2。AI 每轮仍通过现有能力发现与调用流程使用同一个控制树：

| 控制路径 | 权限 | 用途 |
|---|---|---|
| /browser/tabs | 只读 | 当前浏览器标签的编号、标题、网址和活动状态 |
| /browser/snapshot | 只读 | 指定标签的可访问性树、交互元素 @eN 编号 |
| /browser/screenshot | 只读 | 指定标签的 PNG 截图 |
| /browser/click | 写入，逐次确认 | 点击快照里的 @eN 元素 |
| /browser/type | 写入，逐次确认 | 在快照里的 @eN 输入框填入文字 |

未由 Electron 启动的普通 RetainNote 服务没有 bridge 环境变量，继续注册匿名公开网页的静态只读能力。不会把这两种浏览器来源混在同一调用里。

## 桥接约定

Electron 启动它自己拥有的 RetainNote 服务时，为该子进程设置两个随机会话参数：

- RETAINNOTE_BROWSER_BRIDGE_URL 指向 http://127.0.0.1:<随机端口>/。
- RETAINNOTE_BROWSER_BRIDGE_TOKEN 是 32 字节随机值的 64 个小写十六进制字符。

服务只向 /invoke 发送 JSON POST，并用 Authorization: Bearer <token> 认证。允许的消息是 tabs、snapshot、screenshot、click、type 和 fill。不得转发模型提供的 CDP 方法名或任意参数。Electron 端必须只绑定 loopback、常量时间比较 bearer token、拒绝非 JSON 或未知字段，并在退出时关闭监听 socket。Bridge 地址与 token 不写磁盘、不注入网页、不暴露给小程序或其他 AI 进程。

每次返回只保留 UI/AI 所需的字段。标签数量最多 32，标题最多 500 字，AX 树最多 24,000 字，单次填入最多 4,000 字，完整 JSON 回包最多 5 MiB。页面地址必须是无凭据的公开 HTTP(S)，空白页只表示为 null。

## 权限边界

点击和填入以 access: write 与 permission: confirm 注册，Capabilities 的审批层每次询问。操作 handler 再检查上下文必须是桌面、可写且非远程会话，作为第二道拒绝条件。QQ、自动化、MCP 只读上下文不能通过该能力修改页面。

截图与快照只读取用户已在共享浏览器中打开的页面。网页账号 cookie 只保存在 Electron 指定的持久化 Chromium session；AI 能力不读取 cookie、密码或 profile 文件。标签导航与每个网络请求都由 Electron 浏览器侧的公开地址策略校验。

## 验证范围

服务端测试使用假的 fetch adapter 验证 bridge 地址与 token、请求动作白名单、回包大小和 URL 校验、只读拒绝，以及写操作的确认权限。

Electron 壳已成为 RetainNote.app 的实现（`tools/retainnote-app/build.sh` 打包 `tools/retainnote-electron`，`--bundled` 时把生产服务器与 node 暂存进 `Contents/Resources`，壳按 env > bundled > 烤入仓库路径的次序找服务器）：主进程启动 bridge 并把 URL/token 传给自己启动的服务器（`RETAINNOTE_BROWSER_BRIDGE_URL/TOKEN`），页面侧的浏览器标签、快照、截图与点击/填入与 AI 能力共用同一套标签实现。冒烟验收（`RETAINNOTE_SMOKE_OUT` 环境变量）：非 bundled 与 bundled 两种包都真实启动服务器、加载 `/retainnote` 页面（Chromium 引擎、桥就绪）并干净退出。实际 Chromium 登录、带账号页面的操作仍需单独验收。
