# 架构与模块边界

RetainNote 是本机 Markdown 工作区。`src/retainnote/serve.mjs` 启动专用 Vite 服务，`page/render.tsx` 在服务端渲染页面，`src/plugins/retainnote-dev.mjs` 组装领域服务和路由。

```mermaid
flowchart LR
    Desktop["Tauri / Electron / 本机浏览器"] --> UI["RetainNote UI"]
    Device["远程浏览器 / iPad"] --> Proxy["配对 HTTPS 代理"]
    Proxy --> Main["RetainNote Vite 服务"]
    UI -->|"HTTP / SSE"| Main
    Main --> Domain["文章、文件、扩展、后台任务"]
    Main <-->|"AI 路由转发与 RPC"| Agent["AI 子进程"]
    Main --> Terminal["Rust 终端服务"]
    Tools["CLI / MCP stdio"] --> Domain
    Tools -->|"实时控制查询等"| Main
```

## 主要所有权

| 层 | 责任与入口 | 验证入口 |
|---|---|---|
| UI、壳与前端 API | `main.ts`、`shell/`、`wiring/` 装配编辑器、AI 面板和其他界面。`api/http.ts` 和 `api/events.ts` 封装 HTTP 和 SSE；`client-build.mjs` 生成可给桌面与远端使用的前端构建。 | [导航](../../tests/e2e/navigation.spec.ts)、[网络重连](../../src/retainnote/server/remote/remote-access.test.mjs)、[客户端构建](../../tests/client-build.test.ts) |
| HTTP 与领域服务 | `server/api.mjs` 负责本机请求来源与路由边界，`server/routes/` 登记具体方法。领域服务持有状态，事件流的恢复由各自的路由决定，例如远程文章事件会按游标补发，游标失效时提示重新同步。 | [API 边界](../../src/retainnote/server/retainnote-api.test.mjs)、[远程事件恢复](../../src/retainnote/server/remote/remote-access.test.mjs) |
| AI 进程 | 有 HTTP 服务时默认单独启动 `src/retainnote/agent-host.mjs`。`server/agent-process/launcher.mjs` 按 `routes/ai-prefixes.mjs` 转发 AI 路由，通过 `server/rpc.mjs` 访问主进程提供的领域能力。显式关闭分进程或在中间件模式时，AI 在主进程内装配。Agent 协议、会话与 Transcript 在 `packages/agents/` 和 `packages/agent-protocol/`。 | [进程边界](../../src/retainnote/server/ai-boundary.test.mjs)、[路由归属](../../src/retainnote/server/routes/ai-index.test.mjs)、[主进程重启时续接 AI](../../src/retainnote/server/agent-process/agent-process.test.mjs) |
| 扩展内核 | `packages/kernel/` 负责插件注册与作用域，`plugins/` 提供内置块与扩展服务。小程序和声明式规则另有自己的加载与信任边界。 | [插件与计算](extensions/plugins-and-compute.md)、[小程序](extensions/mini-apps.md) |
| 桌面与设备宿主 | `tools/retainnote-app/` 是 Tauri 桌面宿主，`tools/retainnote-electron/` 提供另一套 Chromium 宿主与浏览器桥，`tools/retainnote-ipad/` 是远程配对客户端。终端面板经 `server/system/terminal-host.mjs` 管理 `tools/retainnote-terminal/` 的 Rust 后台进程。 | [宿主能力](runtime/remote-and-browser.md)、[终端宿主](../../src/retainnote/server/system/terminal-host.test.mjs)、[终端界面](../../tests/e2e/terminal.spec.ts) |

## 数据边界

| 所在根目录 | 数据 |
|---|---|
| 笔记根 | `blog/` 内的页面和附件、`chats/` 内的对话与自动化、用户的 `apps/`、`app-data/`、`app-packages/`、`.retainnote-settings.json`。 |
| 笔记根的 `.retainnote-cache/` | 任务历史、语义索引、页面错误、协同状态、远程 TLS 材料、主机 AI 子进程发现文件与日志、能力和 MCP 审计。 |
| 代码根的 `.retainnote-cache/` | 主服务发现文件 `server.json`、客户端构建、文章轮次快照 `turn-checkpoints/`、应用代码检查点 `app-checkpoints/`、启动恢复清单与检出目录。 |

笔记根由 [notes-root.mjs](../../src/retainnote/server/notes-root.mjs) 决定。两处缓存由领域组装时的根目录参数区分，隔离测试使用临时数据目录。

## 实时协同与启动恢复

| 能力 | 状态 | 入口、数据与验证 |
|---|---|---|
| 实时协同（试验） | 部分 | 「设置 › 通用」默认关闭。启用后，`wiring/live-collab.ts` 与 `server/collab/live-articles.mjs` 经 Hocuspocus WebSocket 共享每篇打开文章的 Yjs 正文。指定窗口将正文写回 Markdown，属性继续走文件。笔记根 `.retainnote-cache/collab/` 保存 Yjs 状态与版本；外部文件变更时按磁盘版本重建，自动合并外部改动未实现。[协同服务](../../src/retainnote/server/collab/collab-server.test.mjs)、[多窗口和配对设备模拟](../../tests/e2e/collab.spec.ts) |
| 安全模式与上次能启动的版本 | 已有 | `safe-mode.ts` 记录本浏览器最近启动状态，可跳过 UI 插件；页面成功启动时，`routes/settings.mjs` 和 `system/last-good.mjs` 在代码根 `.retainnote-cache/last-good.json` 记录代码与 Git 提交一致时成功启动的版本。桌面宿主可将该提交检出到代码根 `.retainnote-cache/rescue/` 并以恢复模式打开。[提交记录](../../src/retainnote/server/system/last-good.test.mjs)、[最小启动和诊断](../../tests/e2e/safe-start.spec.ts)、[桌面恢复逻辑和用例](../../tools/retainnote-app/src/main.rs) |

安全模式、救援和原生宿主行为分开验证。本轮的真机恢复流程未验证。

## 延伸阅读

- [开发与测试约定](../development.md)
- [外部工具接口](integrations/README.md)
- [测试与运行验证](validation.md)
