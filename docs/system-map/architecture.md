# 架构与模块边界

## 运行结构

RetainNote 是本机 Markdown 工作区。网页前端由 RetainNote 专用 Vite 服务器提供，后端模块由 `src/plugins/retainnote-dev.mjs` 组装。文章、对话、应用数据和用户设置位于笔记根目录或其受控缓存中，代码仓库与笔记数据分开。

```text
浏览器 / 桌面壳 / iPad
        │
        ├── RetainNote UI（src/retainnote）
        │       └── /api/retainnote/* + SSE
        │
        └── 本机服务（src/retainnote/server + packages）
                ├── 文章 / 文件 / 资料库
                ├── Agent / 能力控制树 / MCP
                ├── 插件 / 小程序 / 任务
                └── 远程访问代理（默认关闭）
```

## 主要所有权

| 层 | 责任 | 入口 |
|---|---|---|
| UI 与壳 | 页面布局、编辑器、AI 面板、文件和任务界面 | `src/retainnote/main.ts`、`src/retainnote/shell/`、`src/retainnote/wiring/` |
| 前端 API | 请求、SSE 订阅和响应类型 | `src/retainnote/api/` |
| HTTP 边界 | 本机来源校验、路由登记、请求体限制 | `src/retainnote/server/api.mjs`、`src/retainnote/server/routes/` |
| 领域服务 | 页面、Agent、能力、应用、文件、任务等业务逻辑 | `src/retainnote/server/`、`packages/` |
| 扩展内核 | 插件注册、生命周期及扩展服务 | `packages/kernel/`、`plugins/` |
| Agent 通用运行时 | ACP 会话、对话存储、Transcript 和恢复 | `packages/agents/`、`packages/agent-protocol/` |
| 桌面宿主 | 服务托管、窗口、系统集成和桌面桥 | `tools/retainnote-app/`、`tools/retainnote-electron/` |

## 数据边界

- 页面正文是普通 Markdown，页面文件与附件按文章目录管理。
- 对话记录存放于笔记根目录的 `chats/`，会话快照存放在 RetainNote 缓存。
- 小程序源代码、托管数据和包文件由应用服务按应用 ID 管理。
- 语义索引、快照仓库、页面错误和服务缓存放在 `.retainnote-cache/` 等专用目录。
- 具体路径以 `notes-root.mjs`、各领域构造参数和 `docs/development.md` 为准，不从文档中的示例推断作者本机位置。

## 请求与事件

- UI 请求走 `/api/retainnote/*`，统一由 `api.mjs` 验证请求来源和方法。
- 长期状态由对应领域服务持有。UI 可以断线重连后重新读取全量状态，再跟随事件。
- 对外工具接口通过 CLI 或 MCP 直接调用领域逻辑，不把网页接口当稳定的第三方 API。
- 远程设备通过独立 HTTPS 入口代理回本机服务，远程身份由请求标记传入权限检查。

## 设计约束

- 核心组装和安全检查保持在宿主服务，扩展注册走插件或能力包接口。
- 会修改笔记或执行系统操作的路径应有写入跟踪、权限判断和相应测试。
- 服务器启动失败、插件加载失败和扩展热替换都有隔离或回滚边界，新增资源需明确关闭方式。
- 端到端测试使用独立服务和测试笔记，不能复用正在运行的作者服务或真实笔记。

## 延伸阅读

- [开发与测试约定](../development.md)
- [AI 工具接口](../ai-tools.md)
- [应用设计与运行时](../apps-design.md)
- [插件接口](../../plugins/README.md)
