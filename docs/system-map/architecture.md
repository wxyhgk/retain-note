# 架构与模块边界

RetainNote 是本机 Markdown 工作区。`src/retainnote/serve.mjs` 启动专用 Vite 服务，`page/render.tsx` 在服务端渲染页面，开发版通过 `src/plugins/retainnote-dev.mjs` 接入后端，桌面版由 `production-serve.mjs` 直接接入。两者共用 [模块清单](../../src/retainnote/server/modules/index.mjs) 和 [生命周期管理](../../src/retainnote/server/core/modules.mjs)。

```mermaid
flowchart LR
    Desktop["Tauri / Electron / 本机浏览器"] --> UI["RetainNote UI"]
    Device["远程浏览器 / iPad"] --> Proxy["配对 HTTPS 代理"]
    Proxy --> Main["主服务 · Vite 或 Node HTTP"]
    UI -->|"HTTP / SSE"| Main
    Main --> Bootstrap["引导层 · 监听端口、验签、服务引用"]
    Bootstrap --> Modules["server-kernel · 请求分发、模块交接"]
    Modules --> Domain["笔记、数据库、文件、搜索、扩展、后台任务"]
    Modules --> Shared["配置、事件、权限、日志"]
    Modules <-->|"AI 路由转发与 RPC"| Agent["AI 子进程"]
    Modules --> Terminal["Rust 终端服务"]
    Tools["CLI / MCP stdio"] --> Domain
    Tools -->|"实时控制查询等"| Main
```

## 后端依赖

从项目根运行 `npm run backend:deps` 可查看所有模块的直接依赖。加上 `-- plugins` 可反查插件拿到的具体服务及其使用方。两种输出都读取[实际声明](../../src/retainnote/server/modules/index.mjs)。安装时按依赖顺序创建服务，路由在所有服务就绪后统一登记。异步扫描或迁移有各自的就绪信号。

下面的箭头从使用方指向提供方。实线表示安装需要的服务，虚线表示路由登记时注入的服务。图中只画了几条容易误判成循环的关系。

```mermaid
flowchart LR
    DB[数据库] -->|articles / history / watcher| Notes[文章]
    DB -->|cheap| AI[AI]
    Notes -.->|migrated| DB
    Search[搜索] -->|driveText| Drive[资料库]
    Drive -.->|semantic| Search
    AI -->|capabilities / setApprovalHandler| Caps[能力管理]
    Caps -.->|agentSettings| AI
    Plugins[插件] -->|notify| AI
    Plugins -->|articleTitle| Notes
    Plugins -->|jobProgram| Updates[更新]
```

- 文章服务可独立创建。数据库从它读取页面，文章列表请求再等待数据库迁移完成。资料库写入后通过路由通知语义索引刷新。
- 能力注册表先建立，审批回调默认拒绝。AI 安装时交给它审批处理函数。注册工具的路由稍后才需要 AI 设置。插件只拿到发通知和选择运行程序的函数，无法通过这两个入口操作 AI 进程或更新器。
- [请求来源检查](../../src/retainnote/server/request-origin.mjs)由 HTTP、协作和分享共用，WebSocket 还要求回环地址和本机主机名。能力校验与通知共用[通知规则](../../src/retainnote/server/core/notice-policy.mjs)。直接跨业务目录复用的实现由[边界测试](../../src/retainnote/server/core/dependencies.test.mjs)逐项核对。检查范围是后端源码内的相对导入，包括以字符串字面量指定的动态导入。

### 后端发布边界

[引导层](../../src/retainnote/server/core/modules.mjs)保持 HTTP 监听器、已安装模块、服务引用和运行状态。独立签名的 [server-kernel](../../src/retainnote/server/core/kernel.mjs) 根据当前模块重新校验依赖、构建路由，校验通过后一次切换请求、握手及后续模块升级的入口。旧请求自然结束。原模块正在异步准备的资源若跨越内核版本，会释放并重试。内核发布、回退和恢复内置版共用[同一套签名流程](../../tools/hot-update/README.md#主服务内核)。

[构建器](../../tools/hot-update/backend.mjs)分别打包业务入口，公共依赖由桌面宿主提供。开发版继续直接加载源码。生产版按[签名清单](../../src/retainnote/updates/backend-catalog.mjs)选择包，[加载器](../../src/retainnote/server/core/packages.mjs)在装配前校验发布内容、服务声明和依赖，装配后提交版本。22 个模块都可在线切换兼容的路由和处理函数。每次请求使用进入时的路由和中间件，宿主保留已有的连接、任务和监听器。安装指纹变化时，[实例交接](../../src/retainnote/server/core/handoff.mjs)为全部 22 个模块保留资源和服务引用，在相关调用空闲时迁移状态并切换实例、私有路由、请求观察和握手回调。资源指纹变化时，先在事务外准备异步依赖，再在事务内交接数据、订阅和独占句柄。校验通过后启用新版，释放旧版独占资源。失败时清理候选资源。各包的边界见[发布指南](../../tools/hot-update/README.md#22-个独立后端包)。

## 主要所有权

| 层 | 责任与入口 | 验证入口 |
|---|---|---|
| UI、壳与前端 API | `main.ts`、`shell/`、`wiring/` 装配编辑器、AI 面板和其他界面。`api/http.ts` 和 `api/events.ts` 封装 HTTP 和 SSE；`client-build.mjs` 生成可给桌面与远端使用的前端构建。 | [导航](../../tests/e2e/navigation.spec.ts)、[配对设备断线后补发](../../src/retainnote/server/remote/remote-access.test.mjs)、[客户端构建](../../tests/client-build.test.ts) |
| HTTP 与领域服务 | `server/router.mjs` 负责本机请求来源与路由边界，`server/routes/` 登记具体方法。领域服务持有状态，事件流的恢复由各自的路由决定，例如远程文章事件会按游标补发，游标失效时提示重新同步。 | [API 边界](../../src/retainnote/server/retainnote-api.test.mjs)、[远程事件恢复](../../src/retainnote/server/remote/remote-access.test.mjs) |
| AI 进程 | 有 HTTP 服务时默认单独启动 `src/retainnote/agent-host.mjs`，AI 一侧（`server/ai/`、`server/notify/`、`packages/agents/`、Pi）都在这里跑。`server/agent-process/launcher.mjs` 按 `routes/ai-prefixes.mjs` 的 `AI_PREFIXES` 转发 AI 路由，两边经 `server/rpc.mjs`（本机 HTTP、带令牌）互相调用。主进程重启时 AI 进程不退，新主进程按笔记根 `.retainnote-cache/agent-host.json` 接回它。设 `RETAINNOTE_AI_PROCESS=0`（排查用）或在中间件模式时，AI 在主进程内装配。两个进程以同一本机用户运行，分进程不是权限隔离。Agent 协议、会话与 Transcript 在 `packages/agents/` 和 `packages/agent-protocol/`。 | [进程边界](../../src/retainnote/server/ai-boundary.test.mjs)、[路由归属](../../src/retainnote/server/routes/ai-index.test.mjs)、[主进程重启时续接 AI](../../src/retainnote/server/agent-process/agent-process.test.mjs) |
| 扩展内核 | `packages/kernel/` 负责插件注册与作用域，`plugins/` 提供内置块与扩展服务。小程序和声明式规则另有自己的加载与信任边界。 | [插件与计算](extensions/plugins-and-compute.md)、[小程序](extensions/mini-apps.md) |
| 桌面与设备宿主 | `tools/retainnote-app/` 是 Tauri 桌面宿主，`tools/retainnote-electron/` 提供另一套 Chromium 宿主与浏览器桥，`tools/retainnote-ipad/` 是远程配对客户端。终端面板经 `server/system/terminal-host.mjs` 管理 `tools/retainnote-terminal/` 的 Rust 后台进程。 | [宿主能力](runtime/remote-and-browser.md)、[终端宿主](../../src/retainnote/server/system/terminal-host.test.mjs)、[终端界面](../../tests/e2e/terminal.spec.ts) |
| 多语言 | 部分：`packages/i18n/` 的 `t()`、「设置 › 通用 › 语言」（`shell/dialogs/LocaleSettings.tsx`、`server/locale-settings.mjs`）和服务器按请求语言回话都已接好，但 `packages/i18n/locales/index.mjs` 只登记了中文，选单里只有「跟随系统」和「中文」。 | [i18n 单测](../../packages/i18n/test/i18n.test.ts)（含「`t()` 之外没有中文」检查）、[语言设置](../../tests/e2e/locale.spec.ts) |

## 数据边界

| 所在根目录 | 数据 |
|---|---|
| 笔记根 | `blog/` 内的页面和附件、`chats/` 内的对话与自动化、用户的 `apps/`、`app-data/`、`app-packages/`、`.retainnote-settings.json`。 |
| 笔记根的 `.retainnote-cache/` | 任务历史 `tasks.json`、文本索引 `text-index.json`、附件文字 `file-text/`、语义索引 `semantic-index.sqlite`、对话文件夹快照 `conversation-checkpoints/`、页面错误、协同状态 `collab/`、远程 TLS 材料 `remote/`、AI 进程发现文件 `agent-host.json` 与日志、能力审计 `capability-audit.jsonl`、MCP 幂等账本 `mcp-idempotency.json` 与审计 `mcp-audit.jsonl`。 |
| 代码根的 `.retainnote-cache/` | 主服务发现文件 `server.json`、客户端构建、文章轮次快照 `turn-checkpoints/`、应用代码检查点 `app-checkpoints/`、ACP 目录安装的适配器 `acp-agents/`、通知投递记录 `notify-sent.json`、启动恢复记录 `last-good.json` 与检出目录 `rescue/`。 |

笔记根由 [notes-root.mjs](../../src/retainnote/server/notes-root.mjs) 决定。两处缓存由领域组装时的根目录参数区分，隔离测试使用临时数据目录。本表是两个 `.retainnote-cache/` 的权威划分，各领域文档只列与本域相关的条目。

## 实时协同与启动恢复

| 能力 | 状态 | 入口、数据与验证 |
|---|---|---|
| 实时协同（试验） | 部分 | 「设置 › 通用」默认关闭。启用后，`wiring/live-collab.ts` 与 `server/collab/live-articles.mjs` 经 Hocuspocus WebSocket 共享每篇打开文章的 Yjs 正文。Markdown 文件仍是唯一正文：由其中一页（作者最后用的那页）在停手约 2 秒、最多约 10 秒后写回，属性继续各自走文件；开着协同的页面上，AI 在编辑器里的改动和恢复历史版本直接生效、不逐处审阅（详见 [保存、历史与撤销](content/change-safety.md)）。笔记根 `.retainnote-cache/collab/` 保存 Yjs 状态与版本。AI 或终端改了文件时，服务器丢掉保存的 Yjs 状态、按文件重新填充，由写回的那页照常合进编辑器；服务器侧直接合并两者未实现。长文章分段打开时不用协同。[协同服务](../../src/retainnote/server/collab/collab-server.test.mjs)、[多窗口和配对设备模拟](../../tests/e2e/collab.spec.ts) |
| 安全模式与上次能启动的版本 | 已有 | `safe-mode.ts` 记录本浏览器最近启动状态，可跳过 UI 插件；页面成功启动时，`routes/settings.mjs` 和 `system/last-good.mjs` 在代码根 `.retainnote-cache/last-good.json` 记录代码与 Git 提交一致时成功启动的版本。桌面宿主可将该提交检出到代码根 `.retainnote-cache/rescue/` 并以恢复模式打开。[提交记录](../../src/retainnote/server/system/last-good.test.mjs)、[最小启动和诊断](../../tests/e2e/safe-start.spec.ts)、[桌面恢复逻辑和用例](../../tools/retainnote-app/src/main.rs) |

安全模式、救援和原生宿主行为分开验证。桌面宿主检出旧提交并以恢复模式打开的实机流程：未验证。

## 延伸阅读

- [开发与测试约定](../development.md)
- [外部工具接口](integrations/README.md)
- [测试与运行验证](validation.md)
