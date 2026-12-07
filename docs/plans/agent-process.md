# AI 进程：把 AI 会话从主服务器拆出去

## 要做什么、为什么

RetainNote 现在是一个 Node 进程（`src/retainnote/serve.mjs`）。Vite、页面、全部接口、笔记读写和 AI 会话的管理都在里面。
Claude Code、Codex 这些 AI 本身已经是子进程（ACP 适配器），但管它们的 `AgentSessions` 在主进程里，主进程一停它们全停。

要把 AI 这一块挪到一个单独的进程（下称 **AI 进程**），留下的叫 **主进程**。图的是：

1. **重启主进程不打断 AI**：合并后端改动、重启服务器时，正在回答的对话不断。现在只能靠 `goOnAfterRestart`（`packages/agents/agent-sessions.mjs`）在重启后补着做。
2. **一处崩了不全挂**：Vite、文件监视（EMFILE）、某个接口的异常，不再把对话一起拖垮。
3. 以后量出卡顿时，重活放进工作线程（第 3 期）。

不做的：Vite 单独拆（只在开发时有用）；照 Kettu 拆成五六个进程。

## 现在的样子（拆之前）

- 组装：`src/plugins/retainnote-dev.mjs` 把所有部件造出来；AI 那块是 `server/ai/assemble.mjs` 的 `assembleAi`，提醒那块是 `server/notify/assemble.mjs`，由主进程注入进 AI。
- 路由：`server/routes/index.mjs` 把一个大对象（`RetainNote`）交给各路由，每个路由用 `Pick<RetainNote, …>` 写明自己用哪些属性。下面的划分就是按这些 `Pick` 做的。
- AI 调 RetainNote 的工具（「能力」，`server/capabilities/registry.mjs`）有两条路：
  - Codex、Claude Code 等：MCP 子进程 `bin/retainnote-mcp.mjs` → HTTP 打 `RETAINNOTE_URL` 的 `/control-tree/*`。**已经是跨进程的**，拆了不用改。
  - pi（`server/ai/pi-agent.mjs`，跑在本进程里）：`capabilityTools(registry)` 直接调注册表的函数。**拆了要改**。
- 其他设备：`server/remote/remote-access.mjs` 开一扇门，把请求转到主进程端口，并加上 `x-retainnote-remote: 1`（还有 `x-retainnote-device`）。路由靠这个头判断「只能在这台电脑上做」的事（如 `routes/conversations.mjs` 的委派、同意、接入 AI）。

## 划分

### 归 AI 进程

- `packages/agents/` 全部：`AgentSessions`、`ChatStore`、委派（`delegation-*`）、群聊（`group-chat-*`）、`TurnCheckpoints`、inline AI。
- `server/ai/` 里除下面「留在主进程」点名的以外全部：会话、记忆、对话整理（filing、digest、library、settled）、用量、服务、ACP 目录与安装、定时任务（`automations`）、计时工具、委派工具。
- `server/notify/` 全部：消息（`notice-inbox`）、QQ、Telegram、助手、每天简报、论文推荐、`scheduled-run`、`session-notices`。它们被告知对话的进展，助手还会开对话，跟 AI 拆不开。
- 路由（整文件搬）：`conversations`、`agent-delegation`、`chat-model-setup`、`chat-files`、`welcome`、`cheap-model`、`memory`、`library`、`chat-tidy`、`digest`、`answer-folds`、`notify`、`assistant`、`qq`、`telegram`、`reach`、`automations`。
- `routes/ai.mjs` 里的 `/ai/settings`、`/ai/usage`。

### 留在主进程

- Vite、页面、`/retainnote-apps/*`、`/article-assets/*`。
- 笔记：`server/articles/*`（含 `to-review`、`disk-backups`、`databases`、`ai-columns`）、`files/*`、`drive/*`、`collab/*`、`semantic/*`、`notion`、`repos`。
- 小程序、改装（`mods`）、插件内核（`packages/kernel`）、后台任务（`Tasks`）、终端、其他设备的门、设置页。
- `routes/ai.mjs` 里的 `/terminal`、`/articles/:slug/ocr`、`/recognize`、`/below-image`：主要读写页面和文件，只读 AI 设置。
- **能力注册表**（`CapabilityRegistry`）：留主进程。理由：大部分能力是主进程的（页面、小程序、改装、插件、浏览器、运行状态、规则扩展），MCP 也本来就打主进程。AI 进程自己的三项能力（设置里的模型配置 `createSettingsCapability`、ACP 目录 `acpCatalog`、对话文件 `conversationFilesCapability`）以「远程包」注册进去：定义在主进程，执行时转给 AI 进程。
- `cheap-model.mjs` 的 `askCheap`：是个模块函数，两边各用各的（主进程给 AI 列用，AI 进程给对话整理用），不用跨进程。

## 跨界调用清单

### AI 进程 → 主进程

| # | 现在怎么调 | 在哪 | 拆了以后 |
|---|---|---|---|
| A1 | pi 直接调能力注册表（`list`、`listControls`、`controlStateOperations`、`readControl`、`writeControl`、`invoke`） | `ai/capability-tools.mjs`、`ai/assemble.mjs` 的 `inProcess` | 一个同样接口的 HTTP 客户端，打主进程 `/control-tree/*`（MCP 已经在用的那套） |
| A2 | 一轮改了哪些页面：`toReview.touched`、`toReview.undone` | `ai/assemble.mjs` `afterTurn` | HTTP 告诉主进程（`to-review` 还被页面路由、`DiskBackups` 用，留主进程） |
| A3 | 回答里的宏、页面链接：`articles.list()`、`articles.readMacros()` | `ai/answer-rendering.mjs`（主进程造好注入） | `AnswerRendering` 搬到 AI 进程，读页面走 HTTP 或直接只读磁盘 |
| A4 | 会话关联页面：`articles.list()`、`articleFolder()`、`repositories` | `routes/conversations.mjs` | 同 A3 |
| A5 | 页面标题 `articleTitle(slug)` | 主进程注入 | 本来就是读文件，AI 进程自己读 |
| A6 | 程序的环境 `programEnv`（含 `RETAINNOTE_URL`） | 主进程注入 | AI 进程启动时拿到主进程地址，自己拼 |
| A7 | 对话文件的投递：`files`（`FileRepository`）、`drive` | `ai/assemble.mjs` → `conversationFilesCapability`、`panelConversations` | 这两个是读写磁盘的类，没有进程内的状态或缓存（已核对），AI 进程自己造一份 |
| A8 | 设置：`AgentSettings`、`AiSettings`、`LocaleSettings`、`AppearanceSettings`、`PluginSettings`、`EmbeddingSettings` | 主进程造好注入 | AI 进程自己造。这些类每次都读文件、不缓存，可以两边各一份；但写要加跨进程锁（见下「共享的文件」） |

### 主进程 → AI 进程

| # | 现在怎么调 | 在哪 | 拆了以后 |
|---|---|---|---|
| B1 | 上面「归 AI 进程」那些路由 | `routes/index.mjs` | 主进程按路径前缀转发（HTTP 和 SSE 原样转），`x-retainnote-remote`、`x-retainnote-device`、`Origin`、`Sec-Fetch-Site`、`Last-Event-ID` 原样带过去 |
| B2 | 总事件流 `/events` 里的 `chat-digest`、`chat-library`、`conversation-list`、`notice` | `routes/articles.mjs` | AI 进程出一条事件流；主进程订一次，再分给各个页面。前端不改 |
| B3 | 页面变了告诉 AI（`watch_page`）：`watcher.subscribe(ai.pagesChanged)` | `retainnote-dev.mjs` | 主进程转发变化；AI 进程不自己再开文件监视（避免监视数量翻倍、EMFILE） |
| B4 | 插件发提醒：`ai.parts.notifier.send` | `retainnote-dev.mjs` 给 `serverKernel` 的 `notify` | HTTP 给 AI 进程 |
| B5 | 能力要作者批准：注册表的 `approve` → `context.requestApproval`（在对话里放一张批准卡片），`context` 里带着 `session` | `ai/assemble.mjs` | 主进程问 AI 进程「在对话 X 里请作者批准这件事」，等它回答 |
| B6 | 能力调用的对话上下文：从对话 id 和令牌找出 `session`、是不是这台电脑上发起的（`isDesktopTurn`、`markDesktopTurn`、`delegationAccess`） | `routes/control-tree.mjs`、`routes/mods.mjs`、`routes/chat-model-setup.mjs` | AI 进程出一个「这个对话现在能做什么」的查询；`mods` 路由是两边都沾的，拆成主进程的改装部分加这个查询 |
| B7 | 打开页面后开始准备 AI：`onPageStarted` | `routes/settings.mjs` | HTTP 通知 |
| B8 | 启动、关闭：监听后 `ai.start()`，关闭时 `ai.stop()` | `retainnote-dev.mjs` | 换成 AI 进程自己的生命周期（见下） |

另外：语义索引读 `chats/`、存储统计读 `chats/`，都是读磁盘，不用跨进程。

## 共享的文件

- **设置文件**（笔记文件夹里的 `.retainnote-settings.json`）：`packages/kernel/settings-file.mjs` 的 `updateSettings` 是「读 → 改 → 写临时文件 → 改名」，排队只在本进程里排。两个进程同时改，后写的会盖掉先写的改动。`retainnote` 命令本来就是另一个进程，这个问题现在就有，只是少见。**第 1 期先加跨进程锁**（锁文件，`O_EXCL` 建、写完删，进程死了留下的旧锁按 pid 判断清掉）。
- **`chats/` 下的文件**：每个文件只有一边写（已核对）：
  - 主进程：`drafts.json`（`author-prefs`）、`to-review.json`。
  - AI 进程：各对话的 `conversation.json`、`index.md` 和 `order.json`（`ChatStore`），`library.json`、`chat-filing.json`、`delegations.json`、`automations.json`、`notices.json`、`memory-history.json`、`answer-folds.json`、`welcome-suggestions.json`，以及简报、论文推荐、记忆整理各自的文件夹。
  - 简报、论文推荐、记忆整理会读页面（`blog/*/index.md`），但不写页面，不用跨进程。
- **`.retainnote-cache/` 下**：`turn-checkpoints/`、`ai-usage.jsonl`、`acp-agents/`、`answers/` 归 AI 进程；`app-checkpoints/`、`tasks.json`、`remote/`、`collab/` 归主进程。

## AI 进程怎么起、怎么活

- **谁起**：主进程起它，而且是脱离主进程的（`detached`），把 `{ pid, port, token, 代码版本 }` 写进 `.retainnote-cache/agent-host.json`（测试服务器写在自己的测试目录里）。主进程启动时先看这个文件：进程还活着、健康检查通过，就接着用；否则起一个新的。
- **只听本机、要令牌**：AI 进程只监听 `127.0.0.1` 的随机端口，请求要带令牌头，令牌只有主进程知道。其他设备只能进主进程那扇门，经主进程转过来；`api.mjs` 的本机检查、页面来源检查在 AI 进程照做一遍。
- **重启**：
  - 改了主进程的代码：只重启主进程，AI 进程不动，对话不断。
  - 改了 AI 进程的代码：重启 AI 进程（加一个命令），没答完的照旧由 `goOnAfterRestart` 接着做。主进程发现代码版本对不上，在面板上提示「AI 部分有更新，重启后生效」。
- **RetainNote.app 退出**：现在 app 一关（标准输入关掉）服务器就退；AI 进程跟着退（见「已定」）。
- **测试**：`E2E_ISOLATED=1` 的每个测试服务器有自己的 AI 进程，跟着它起、跟着它停；不能找到、更不能接上作者开着的那个。

## 分几期

### 第 1 期：先在一个进程里把边界立起来（不拆进程）

1. 设置文件加跨进程锁，带测试（两个子进程同时改，各自的改动都在）。
2. 给 AI 一侧定一个窄接口 `MainSide`：能力（A1）、待看（A2）、读页面（A3、A4）、页面变化（B3）。`assembleAi` 只通过它用主进程的东西，不再拿 `files`、`drive`、`answerRendering`、`toReview` 这些对象。先用进程内的实现。
3. 给主进程一侧定 `AiSide`：要转发的路由前缀表（B1）、事件订阅（B2）、提醒（B4）、批准（B5）、对话上下文查询（B6）、`onPageStarted`（B7）。`retainnote-dev.mjs` 和主进程的路由只通过它碰 AI。
4. 核对 A7 和 `chats/` 下每个文件的写入方。

**做完的标准**：行为不变，全部测试照旧通过；`ai/`、`notify/`、`packages/agents` 里不再 import 主进程独有的模块，反过来也一样（加一个检查依赖方向的测试）。这一期做完，第 2 期就是把 `MainSide`、`AiSide` 的进程内实现换成 HTTP 实现。

**做到哪了**（分支 `refactor/ai-boundary`，设置文件的锁在 `fix/settings-cross-process-lock`）：

- `MainSide`（`ai/assemble.mjs` 末尾的 typedef）：能力注册表、`programEnv`、只读的页面（`list`、`read`、`readMacros`）、`articleFolder`、代码仓库、待看、资料库。`FileRepository`、回答渲染、页面标题由 AI 自己造。资料库（`drive`）暂时还由主进程造好给过来，第 2 期 AI 进程按同样的设置自己造。
- `AiSide`（`assembleAi` 返回的）：`approveCapability`（B5）、`events`（B2）、`notify`（B4）、`conversation(id)` 和 `turnOf(id, token)`（B6）、`pagesChanged`（B3）、`onPageStarted`（B7）、`start`、`stop`；路由由 `routes/ai-index.mjs` 登记（B1），地址前缀写在 `AI_PREFIXES`。
- **对话句柄**（`ai/conversation-handle.mjs`）：主进程的能力（改装的卡片、规则扩展读 CSV）和路由只经它碰对话：`id`、`page`、`item`、`uploaded`、`addItem`、`putItem`，都是 promise。能力调用的上下文里是 `context.conversation`；`context.session` 只给 AI 自己的能力用（设置、ACP 目录、对话文件）。第 2 期跨进程时，主进程的句柄换成 HTTP 版，AI 的能力按对话 id 在 AI 进程里找回 `session`。
- 守着边界的测试：`server/ai-boundary.test.mjs`（两边互相 import 什么，例外各写了理由）、`routes/ai-index.test.mjs`（地址前缀不混；主进程的路由不拿 AI 的部件）。

### 第 2 期：拆出进程

1. AI 进程的入口：自己造设置、`assembleAi`、自己的 `RetainNoteApi`（只挂 AI 的路由），HTTP 版的 `MainSide`。
2. 主进程：起 AI 进程、接上已有的、HTTP 版的 `AiSide`，按前缀转发、事件流转发；能力注册表里的远程包。
3. 生命周期、令牌、代码版本提示、重启 AI 进程的命令。
4. **测**：
   - 全量后端测试和浏览器测试，在拆开的状态下跑。
   - 新的浏览器测试：一个对话正在回答时重启主进程，回答不断，页面的事件流按序号续上（按序号续接已经合进 main）。
   - 其他设备经门过来的请求，「只能在这台电脑上」的照样被拒。

**做到哪了**（分支 `feat/agent-process`）：

- 通信：`server/rpc.mjs`。两边各自一个只听本机、带令牌的 HTTP 接口：调用 `POST /rpc/<方法>`，流 `POST /rpc-stream/<名字>`（一行一个 JSON）；调用方走了，被调的那边收到 abort；用 node:http，不设超时（批准要等作者）。主进程的接口挂在它自己的端口上（`/rpc/…`），AI 进程的在它自己的随机端口上。
- AI 进程：`src/retainnote/agent-host.mjs`。自己造设置、资料库、`assembleAi`、只挂 AI 路由的 `RetainNoteApi`；`MainSide` 是 HTTP 版的（`ai/main-side-client.mjs`），给主进程调的在 `ai/ai-side-rpc.mjs`。
- 主进程：`server/agent-process/launcher.mjs` 起 AI 进程或接上已有的（`agent-host.json`），每 3 秒看一眼，没了就再起（5 分钟内最多 3 次）；`AI_PREFIXES` 下的请求原样转过去（流式的也是），给 AI 调的方法在 `agent-process/main-side-rpc.mjs`，`AiSide` 是 HTTP 版的（`agent-process/ai-side-client.mjs`）。`RETAINNOTE_AI_PROCESS=0` 时还在一个进程里。
- 能力：注册表在主进程。AI 的三项能力以「远程包」注册（`capabilities/remote-package.mjs`：描述过去，执行和控制节点的映射调回 AI 进程）；为此注册表里映射和 `canWrite` 改成可以是 promise。调用的上下文不过进程：AI 那边留着，主进程拿到的是描述和引用（`ai/remote-registry.mjs` 的 `callContexts`），要批准、要判断还能不能写，凭引用回 AI 进程问。主进程自己起的上下文（改装的 MCP 工具），AI 那边按对话 id 重新造。
- 生命周期：浏览器测试的 AI 进程跟着服务器停；作者的是独立的（`detached`），服务器重启时留着；RetainNote.app 退出时（服务器带 `--desktop-review` 起、标准输入是 App 的管道，管道一关）服务器写下 `agent-host.quit`，AI 进程看到就退；服务器没了又一直不回来，10 分钟后退（有对话在答就一直等）。起初用「`server.json` 还在不在」来分，不行：Vite 收到 SIGTERM 也是正常退出、删掉 `server.json`，重启也被当成了 app 退出（合进 main 后重启 4321 时发现）。代码版本（AI 一侧文件的哈希）对不上时，服务器在日志里说；`npm run retainnote:restart-ai` 重启 AI 进程。
- 测：`agent-process/agent-process.test.mjs`：对话正在回答时把主进程换一个，接上的是同一个 AI 进程、AI 的能力重新注册进新的注册表、回答完整收到、没有「被打断」的提示；最后 AI 进程跟着测试服务器停。`rpc.test.mjs` 测通信。

### 第 3 期：量了再说

主进程和 AI 进程各加事件循环延迟的测量（`perf_hooks.monitorEventLoopDelay`），写进运行状态。真量到卡顿，再把语义索引、回答渲染、文档转文字放进 `worker_threads`；没量到就不做。

- 做了（`server/loop-delay.mjs`、`loop-profile.mjs`、`npm run retainnote:loop-delay`，用法见 docs/development.md）：两个进程各量各的，每分钟一行、每次卡住 ≥100 ms 一行（当时的请求、对话、后台任务）；控制树 `/runtime/event-loop`。`RETAINNOTE_LOOP_PROFILE=1` 时再采 CPU 样，卡顿记到函数和依赖包。
- 量法上踩到的：计时器晚了不一定是循环在忙。机器忙、macOS 推迟后台程序的计时器时，循环闲着也会晚，两个进程同时晚 100–170 ms；按那段时间循环忙的比例分开（≥50% 才算卡顿）。CPU 采样每 1 ms 一次时闲着的进程也有一半时间在忙，改成每 10 ms 一次（还多 10% 左右），所以只在要查时开。
- 测试服务器上量到的（测试笔记、测试用的假 AI）：
  - 起来后闲着：两个进程 p99 都在 20 ms 上下，没有卡顿。
  - 主进程卡在起来后第一次打开页面：Vite 编译前端（vite、rolldown、tailwind，同步读文件），第一分钟循环忙 70–90%，最长一次 1.9–2.9 s；RetainNote 自己的代码几乎不占。这段时间主进程的接口（打开、保存页面）都要等；AI 进程不受影响，正是拆它的原因。
  - 三个假 AI 同时回答：AI 进程没有卡顿。
- 还不能下结论：语义索引、真实 AI 的长回答渲染、Office 文件转文字在测试数据上都没跑出量来。合进去以后在作者的 4321 上量几天，再看 `npm run retainnote:loop-delay` 决定要不要挪进 `worker_threads`、挪哪个。

## 必须遵守的约定

- 一期一个或几个分支，各在自己的 worktree 里做；作者说「合」才合。
- 测试只用独立的测试服务器，不碰作者开着的 4321，不碰作者的笔记。
- 前端尽量不改：路径、事件名、返回的数据都保持原样。要改的话，只做最小的接线，并在交接里说明给前端那边。

## 已定

1. **app 退出时 AI 进程跟着退**：关 app 本来就该停；只有「重启服务器」这种明确的重启，AI 进程才留着。（作者 2026-12-07 定）
2. **能力注册表放主进程**：AI 进程的三项能力做远程包，pi 改用 HTTP 版的注册表客户端。（作者 2026-12-07 定）

## 问题

（做的时候遇到计划里没想到的，记在这里。）
