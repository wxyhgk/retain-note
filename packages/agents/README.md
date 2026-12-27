# @blog/agents

服务器上 AI 对话的核心：AI 面板里的对话（Claude Code、Codex、pi，经 Agent Client Protocol 和它们的适配器说话，一段对话一个适配器进程），对话记进 `chats/`、重启后接着说，每一轮前后的笔记快照（这一轮改了什么、能退回去），换 AI 时交接，编辑器里的 AI，对话旁边的「问问」，AI 自己不能做的命令。

对话的条目、事件和摘要共用 [`@blog/agent-protocol`](../agent-protocol/README.md) 的类型。`conversation-events.ts` 负责构造和发送会话事件：每个事件带编号（`<epoch>.<seq>`，读回一次对话或服务器重启就换 epoch），最近的事件（2000 条、一百万字符以内）按发出时的样子留着；跟随者断线回来时带上它最后收到的编号（`subscribe(listener, { since })`），只补发漏掉的再发 `resumed`，补不上（换了 epoch、太旧）就照旧发 `all`。`transcript.mjs` 用 `@ts-check` 检查从 ACP 更新生成的条目和流式事件。

| 文件 | 内容 |
|---|---|
| `agent-sessions.mjs` | `AgentSessions`：开始、接着说（`wake`）、预先备好（`prepare`）、列出、找回 `chats/` 里的对话，闲着的适配器停掉（后台还有活的不停，最多 4 小时）；`goOnAfterRestart`：重启后接着做被打断的一轮、额度用完的到点接着做（要宿主给 `awake`）。学 t3code（MIT） |
| `agent-session.mjs` | 每段对话（`AgentSession`）：开适配器、说话、问许可、问表单、插话、重试、回退、另开、换 AI、存盘 |
| `session-record.mjs` | 对话在 `chats/` 里怎么存、怎么读回：还在跑的条目标成被打断、列表里怎么说它（`summaryOf`）、谁起的标题、它的目标 |
| `going-on.mjs` | 接着做：重试、继续、重启后、额度恢复后，去掉说它出错的条目，告诉 AI 的话和对话里的提示 |
| `attachments.mjs` | 作者随话给的图片和文件，放在对话页旁边（`ai/pictures/`、`ai/files/`），发出去时读回 |
| `transcript.mjs` | `Transcript`：一段对话的条目（按顺序、按 id 找），把 ACP 的更新（话、思考、工具调用、计划、提示、压缩上下文）变成条目，每次变化告诉跟随它的页面 |
| `item-text.mjs` | 条目的文字，不用开对话就能算：`titleFrom`（对话的标题）、`trimmedDiff`（文件的改动只留改的几行）、`passageOf`（搜到的词前后一段） |
| `usage-meter.mjs` | `UsageMeter`：一段对话用了多少（每一轮的 token、AI 说的累计花费涨了多少），交给宿主的用量记录；`addTurnUsage`：一轮用了多少，记在这一轮上（`turn.usage`） |
| `telling.mjs` | 除了作者的话，还告诉 AI 什么、怎么说：`Tell`（宿主注入的说法）、默认的 `plainTell`、`withContext`；`saidWhole`（作者说的整句：引用在前、长贴在后） |
| `chat-store.mjs` | `ChatStore`：对话存在 `chats/<id>/`：`ai/conversation.json` 是全部，`index.md` 是能当页面看的记录，格式由宿主注入（`ChatPage`），默认 `plainPage`。`heads()` 给列表用，不含说过的话，文件没变就不重读；`list()` 读全文 |
| `conversation-record.ts` | 生成当前存盘格式，并统一可选元数据的省略规则 |
| `conversation-validation.ts` | 运行时校验存盘记录、外部导入结果和转换后的会话条目；保留未知字段 |
| `turn-checkpoints.mjs` | `TurnCheckpoints`：每一轮前后笔记的快照（RetainNote 缓存里一个自己的 git 仓库），列出改了哪些文件、放回去；对话自己的文件夹也这样记，多几条限制（`Limits`：密钥不读、新存的字节数、文件数） |
| `goal.mjs` | 对话的目标（`/goal`）：`parseGoalCommand`（`/goal` 后面的话是什么命令）、`goalAfter`（设定、暂停、继续、清除后的目标）、`goalSaid`（每一轮怎么告诉 AI：`tell.context` 的 standing 部分）。改自 ReinAgent（MIT） |
| `handoff.mjs` | `handoffOf`：换了一个 AI（或接不上原来的会话）时，告诉新 AI 之前说了什么的要点 |
| `inline-ai.mjs` | `InlineAi`：编辑器里的 AI（选中改写、空行写），每次一问，会话预先备好；`promptFor`（第一行由 `tell.editing` 说）；`once`：宿主自己一次性问一句（只读的会话，用完就关；欢迎页的建议） |
| `ai-aside.mjs` | `Asides`：对话旁边的问问小窗，各用一个自己的会话；`asidePrompt`；让另一个 AI 看看（`kind: 'opinion'`，只读的会话，`opinionPrompt`，下一句话告诉主 AI：`telling.mjs` 的 `opinionsSaid`） |
| `risky-commands.mjs` | `noPushEnv`（AI 的程序里 git 推不出去，推到宿主给的 remote helper）、`riskOf`（删文件夹、丢掉改动、起开发服务器、kill 这类要先问作者的命令） |
| `context-budget.mjs` | pi 能用多少上下文、什么算超了（`withinBudget`、`tooLong`……） |
| `pi-messages.mjs` | `plainTextAfterCalls`：pi 发给模型的话里，有的服务不收的地方改掉 |
| `memory-gate.mjs` | `skipReason`：一轮说完，值不值得问模型「作者有没有说以后都要这样的话」（太短、闲聊、同一句问过、离上次太近、正有一个在问，都不问）；改编自 ReinAgent 的 `gating.ts`（MIT） |
| `quiet.mjs` | `QUIET_MARKER`、`splitQuiet`：后台做的事（定时任务）没什么要告诉作者时，回答以 `[quiet]` 开头；改编自 OpenMuse 的 `prompts.py`（MIT） |
| `background-work.mjs` | `leftRunning`：AI 的适配器进程组里、或它下面，除了 AI 自己（node、claude、codex、pi、MCP 服务）以外还在跑的程序；`listProcesses`（`ps`）。思路学 t3code（MIT） |
| `usage-limits.mjs` | `usageLimitOf`：错误或回答是不是额度用完（Claude Code、Codex 的说法，配额的 429），几点恢复；`dueToGoOn`：到点该不该接着做。改编自 t3code（MIT），文件开头有出处 |
| `redact.mjs` | `redacted`：AI 说的错误里的钥匙、登录地址遮掉，主目录写成 `~`，留最后 4 KB。改编自 t3code 的 `stderr.ts`（MIT） |
| `atomic-write.mjs` | `atomicWriteText`：整个写进去或者不写（先写旁边的文件再换过去） |
| `session-importers.mjs` | 读别的 AI 在这台电脑上留下的会话：Claude Code（`~/.claude/projects`）、Codex（`~/.codex/sessions`，大文件只读头尾）、pi（`~/.pi/agent/sessions`，只取会话现在所在的分支）、OpenCode（老的文件夹和 SQLite）。改编自 ReinAgent（MIT），文件开头有出处 |
| `session-import.mjs` | 「导入其他 AI 的对话」：`sessionRoots`（各家会话在哪）、`scanSessions`、`chatItemsOf`（读出的会话变成对话的条目：说的话、回答、工具调用作为步骤）、`importedChatId`（由来源算出的 id，再导一次还是同一个）、`SessionImport`（列出、导入进 `ChatStore`；pi、Claude Code、Codex 的接上它们自己的会话，在原来的文件夹里接着说，接不上就交接要点） |

## 怎么组装

```js
const conversations = new AgentSessions({
	binFolder,       // 适配器在哪（node_modules/.bin），放在它们 PATH 的最前面
	store,           // new ChatStore(chats 文件夹)；不给就不存，服务器停了就没了
	checkpoints,     // new TurnCheckpoints(笔记文件夹, 快照放哪)；不给就不记每一轮改了什么
	workspaceCheckpoints, // 可选：(cwd) => TurnCheckpoints | null，对话自己的文件夹也记（RetainNote 只记对话的空文件夹）
	inProcess,       // 可选：(env) => { stream, stop }，命令是 `pi-acp` 的 AI 改在这个进程里跑
	tell,            // 可选：怎么告诉 AI 作者在哪里（Tell）；不给就是 plainTell
});
const store = new ChatStore(chats 文件夹, { page });   // page 可选：对话写成页面的格式（ChatPage）；不给就是 plainPage
const inline = new InlineAi({ sessions, cwd, start }); // 可选 tell，不给用 sessions.tell
noPushEnv(env, { helper });                              // helper 可选：推送去的 remote helper 的名字
// AgentSessions 还可以给 afterTurn：(session, turn) => void，面板里的对话每一轮正常说完时告诉宿主（turn 是这一轮的条目，从作者的话起）；
// 宿主可以用 session.addItem / putItem / removeItem 在对话里放自己的条目（不告诉 AI），比如 RetainNote 的「记住这条？」（memory 条目）
// beforeTurn：(session) => 要多告诉 AI 的（PromptContext 的字段，比如 memory），每一轮开头问一次；turnOver：(session) => void，每一轮结束（不管怎么结束）告诉宿主。
// RetainNote 用这两个做「记忆」（src/retainnote/server/ai/agent-memory.mjs）：开头把记忆的目录带给 AI（自己留着会话的 AI 只说一次，变了再说），结束时看这一轮往记忆里写了什么（remembered 条目，能撤销）
// changed：(session, event) => void，面板里的对话每一个变化（和跟随它的页面收到的一样，第一个 all 除外）告诉宿主；RetainNote 用它在作者不在电脑前时说 AI 在等他（src/retainnote/server/notify/session-notices.mjs）
```

- `inProcess`：RetainNote 在 `src/plugins/retainnote-dev.mjs` 里传 `src/retainnote/server/ai/pi-agent.mjs` 的 `piInProcess`（用到时才载入 pi 的 SDK）。不传的话 `pi-acp` 和别的适配器一样起一个进程，进程内的 pi 才有的东西（`_retainnote/steer` 插话、「作者在看什么」放进系统提示）就没有了。pi-agent.mjs 留在 RetainNote：它给 pi 的工具是 RetainNote 的页面操作（`src/retainnote/ops`），还有文章保护（article-guard.mjs）、模型服务（ai-services.mjs：「设置 › AI › 服务」里的服务注册成 pi 的 provider）、子代理（pi-child.mjs）。
- 要用 `@blog/agents/<文件>.mjs` 引用；RetainNote 的接口在 `src/retainnote/server/routes/conversations.mjs`。

## 规矩

- 只引用 `node:*`、`@blog/agent-protocol`（类型）、`@blog/i18n`、`@blog/process`、`@agentclientprotocol/sdk` 和 pi 的包。要 RetainNote 的东西，从构造参数传进来。
- `atomic-write.mjs` 是 `src/retainnote/server/files/atomic-write.mjs` 的一份拷贝，只有 `atomicWriteText`，没有 `watchWrites`：那些监听者（disk-backups.mjs）只管 `blog/` 里的写入，`chats/` 从来不在 `blog/` 里（`chatsRootOf`），所以对话的写入不用告诉它们。

## 宿主注入什么

包里不认识 RetainNote 的笔记约定（文章的写作要求在 `ai/brief.md`、标题用《》括起来变成链接、对话页面是文章草稿、` ```ask ` 块、`blog/AGENTS.md`）。这些由宿主从构造参数传进来；不传就用包里的默认，没有任何宿主的约定。RetainNote 的那一份在 `src/retainnote/server/ai/retainnote-agents.mjs`，在 `src/plugins/retainnote-dev.mjs`（`tell`、`page`）和 `src/retainnote/server/routes/conversations.mjs`（`helper`）传进来。

| 注入点 | 接口 | 默认 | RetainNote 的 |
|---|---|---|---|
| `AgentSessions` 的 `tell` | `context(where, part)`：作者在哪里（打开的文章、选中的行、@ 的文章、附的文件、之前的对话在哪、交接的要点），说成一段话，放在作者的话后面（`part` 为 `all`）；进程内的 pi 分两段：`standing` 进系统提示，`message` 跟着这句话。没有要说的给空字符串。`untold(text)`：AI 拿说给它的话起的标题，去掉 `context` 加的部分。`editing(article)`：编辑器里的 AI 的提示词第一行（改的是什么） | `plainTell`：`<context>…</context>` 里平铺直叙（打开的文件、选中的行、提到的文件、附上的文件、交接的要点或之前的话在哪） | `retainnoteTell`：`<retainnote-context>`，文章的标题和文件、`ai/brief.md`、《》链接、交互模块的状态；RetainNote 笔记的实际标题和路径，以及 blog/AGENTS.md 写作约定 |
| `ChatStore` 的 `page` | `front(record)`：页面开头的 YAML 头，要有 `title:` 一行（还没标题时写 `"新对话"`，有了由包换掉；改名也由包改这一行）；`said(items)`：一轮（或全部）说的话写成 Markdown 块 | `plainPage`：`title`、`created`；作者的话用 `>` 引起来，回答原样 | `retainnoteChatPage`：文章草稿（`pubDate`、`draft: true`），作者的话在 ` ```ask ` 块里，RetainNote 能把它当页面打开 |
| `noPushEnv` 的 `helper` | git 的 remote helper 名字：推送都改去 `<helper>::`，git 找 PATH 上的 `git-remote-<helper>` | `ai-may-not-push`：PATH 上没有，git 找不到 helper，照样推不出去（只是说不清为什么） | `retainnote-ai-may-not-push`：仓库 `bin/` 里的脚本，说明推送由作者做（`bin/` 在 AI 程序的 PATH 上） |

留在包里的、是通用的：

- `saidWhole`（`telling.mjs`）：作者说的整句（引用的对话在前、长贴的在后，各用 ```text 围起来）。它是包自己告诉 AI 的东西（对话、重试、问问都用），页面格式也用它，所以属于包，不属于页面格式。
- `handoff.mjs` 的交接说明：只说之前的对话有什么（最近几轮、没做完的计划、改过的文件、最后的命令），完整记录在哪由包算出（对话页面相对于对话目录的路径），不提宿主的约定。
- `ai-aside.mjs` 的问问提示词：只说「这是一段对话、选中了哪几个字、作者问什么、简短回答、不用工具」，不提文章、链接或 RetainNote 的写法。
- `risky-commands.mjs` 的 `riskOf`：哪些命令要先问作者（推送、删文件夹、丢掉改动、起开发服务器、kill），规则是通用的。
- 进程内的 pi 用的协议扩展名（`_meta.retainnoteContext`、`_retainnote/again`、`_retainnote/steer`）：这是 `AgentSessions` 和 `inProcess` 之间的约定，名字带 retainnote，但内容是 `tell.context(where, 'standing')`，不是 RetainNote 的写法。

## 测试

`test/`，`npm run test:server` 会跑。对话、编辑器里的 AI、问问的测试用浏览器测试的假 AI（`tests/e2e/fake-agents/claude-agent-acp`，按相对路径引用）：它也是 Playwright 配置（`RETAINNOTE_TERMINAL_AGENT_DIR`）和 pdf-ocr 测试要用的，所以留在原处，不搬进包里。pi 在进程里跑的测试在 RetainNote 那边（`src/retainnote/server/ai/pi-agent.test.mjs`），它自己传 `inProcess`。包里的测试用假的 `tell`、`page` 和默认的；RetainNote 那一份的文字（给 AI 的话、页面格式、推送 helper）在 `src/retainnote/server/ai/retainnote-agents.test.mjs` 里测。

导入其他 AI 的对话的测试用 `test/fixtures/session-home`（编出来的会话，来自 ReinAgent 的测试）当作家目录；浏览器测试的服务器也用它（`tests/e2e/server.mjs` 设 `RETAINNOTE_SESSIONS_HOME`），测试不读真的 `~/.claude` 这些。pi 的会话导入后接着说（pi 自己载入原来的会话）在 RetainNote 那边测（`src/retainnote/server/ai/session-import.test.mjs`）。
