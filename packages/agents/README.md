# @blog/agents

服务器上 AI 对话的核心：AI 面板里的对话（Claude Code、Codex、pi，经 Agent Client Protocol 和它们的适配器说话，一段对话一个适配器进程），对话记进 `chats/`、重启后接着说，每一轮前后的笔记快照（这一轮改了什么、能退回去），换 AI 时交接，编辑器里的 AI，对话旁边的「问问」，AI 自己不能做的命令。

对话的数据长什么样（条目、事件、对话的摘要）见 [`@blog/agent-protocol`](../agent-protocol/README.md)；这里是 `.mjs`，不做类型检查，发出去的东西要自己对着那里的类型。

| 文件 | 内容 |
|---|---|
| `agent-sessions.mjs` | `AgentSessions`：开始、接着说（`wake`）、预先备好（`prepare`）、列出、找回 `chats/` 里的对话，闲着的适配器停掉；每段对话（`AgentSession`）收 ACP 的更新记成条目、发给跟随它的页面，问许可、问表单、插话、重试、回退、另开、换 AI。另有 `withContext` / `contextBlock`（告诉 AI 作者在看什么）、`titleFrom`、`trimmedDiff`、`passageOf` |
| `chat-store.mjs` | `ChatStore`：对话存在 `chats/<id>/`：`ai/conversation.json` 是全部，`index.md` 是能当页面看的记录；`saidWhole`、`turnMarkdown`、`chatFront` |
| `turn-checkpoints.mjs` | `TurnCheckpoints`：每一轮前后笔记的快照（Studio 缓存里一个自己的 git 仓库），列出改了哪些文件、放回去 |
| `handoff.mjs` | `handoffOf`：换了一个 AI（或接不上原来的会话）时，告诉新 AI 之前说了什么的要点 |
| `inline-ai.mjs` | `InlineAi`：编辑器里的 AI（选中改写、空行写），每次一问，会话预先备好；`promptFor` |
| `ai-aside.mjs` | `Asides`：对话旁边的问问小窗，各用一个自己的会话；`asidePrompt` |
| `risky-commands.mjs` | `noPushEnv`（AI 的程序里 git 推不出去）、`riskOf`（删文件夹、丢掉改动、起开发服务器、kill 这类要先问作者的命令） |
| `context-budget.mjs` | pi 能用多少上下文、什么算超了（`withinBudget`、`tooLong`……） |
| `pi-messages.mjs` | `plainTextAfterCalls`：pi 发给模型的话里，有的服务不收的地方改掉 |
| `atomic-write.mjs` | `atomicWriteText`：整个写进去或者不写（先写旁边的文件再换过去） |

## 怎么组装

```js
const conversations = new AgentSessions({
	binFolder,       // 适配器在哪（node_modules/.bin），放在它们 PATH 的最前面
	store,           // new ChatStore(chats 文件夹)；不给就不存，服务器停了就没了
	checkpoints,     // new TurnCheckpoints(笔记文件夹, 快照放哪)；不给就不记每一轮改了什么
	inProcess,       // 可选：(env) => { stream, stop }，命令是 `pi-acp` 的 AI 改在这个进程里跑
});
```

- `inProcess`：Studio 在 `src/plugins/studio-dev.mjs` 里传 `src/studio/server/ai/pi-agent.mjs` 的 `piInProcess`（用到时才载入 pi 的 SDK）。不传的话 `pi-acp` 和别的适配器一样起一个进程，进程内的 pi 才有的东西（`_studio/steer` 插话、「作者在看什么」放进系统提示）就没有了。pi-agent.mjs 留在 Studio：它给 pi 的工具是 Studio 的页面操作（`src/studio/ops`），还有文章保护（article-guard.mjs）、模型服务（panel-models.mjs）、子代理（pi-child.mjs）。
- 要用 `@blog/agents/<文件>.mjs` 引用；Studio 的接口在 `src/studio/server/routes/conversations.mjs`。

## 规矩

- 只引用 `node:*`、`@blog/i18n`、`@blog/process`、`@agentclientprotocol/sdk` 和 pi 的包，**不引用 `src/studio`**。要 Studio 的东西，从构造参数传进来。
- `atomic-write.mjs` 是 `src/studio/server/files/atomic-write.mjs` 的一份拷贝，只有 `atomicWriteText`，没有 `watchWrites`：那些监听者（disk-backups.mjs）只管 `blog/` 里的写入，`chats/` 从来不在 `blog/` 里（`chatsRootOf`），所以对话的写入不用告诉它们。

## 还带着 Studio 的约定（下一步要改成注入）

这些先原样搬过来了，换一个宿主用这个包之前要改成构造参数：

- `agent-sessions.mjs` 的 `contextBlock` / `briefOf`：告诉 AI 的话写死了 Studio 的约定：文章的写作要求在 `ai/brief.md`、提到文章要用《》括起来（Studio 会变成链接）、`<studio-context>` 标签。`AgentSession` 有三处调用 `withContext`，要改成 `AgentSessions` 收一个 `context(where, part)` 再交给每段对话。
- `inline-ai.mjs` 的 `promptFor` 写着「博客『计算化学手记』，写法见 blog/AGENTS.md」。
- `chat-store.mjs` 把对话写成 Studio 文章草稿格式的 `index.md`（YAML 头、`draft: true`、作者的话放在 ` ```ask ` 块里），这样 Studio 能把它当页面打开。
- `risky-commands.mjs` 的 `noPushEnv` 把推送指到 `studio-ai-may-not-push::`，靠 Studio 仓库 `bin/` 里的 `git-remote-studio-ai-may-not-push`（Studio 把 `bin/` 放进 AI 程序的 PATH）。

## 测试

`test/`，`npm run test:server` 会跑。对话、编辑器里的 AI、问问的测试用浏览器测试的假 AI（`tests/e2e/fake-agents/claude-agent-acp`，按相对路径引用）：它也是 Playwright 配置（`STUDIO_TERMINAL_AGENT_DIR`）和 pdf-ocr 测试要用的，所以留在原处，不搬进包里。pi 在进程里跑的测试在 Studio 那边（`src/studio/server/ai/pi-agent.test.mjs`），它自己传 `inProcess`。
