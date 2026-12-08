# 保存、历史、审阅与撤销

## 能力与状态

| 能力 | 状态 | 前端入口 | 后端模块 | 持久化 | 验证 |
|---|---|---|---|---|---|
| 停下打字自动保存，⌘S 立刻保存；切页、切窗口、关页前先存 | 已有 | 顶栏保存状态 | `state/autosave.ts`、`state/article-session.ts`、`routes/articles.mjs`（`PUT /articles/:slug`） | `index.md` | `tests/retainnote-autosave.test.ts`；e2e `autosave.spec.ts` |
| 编辑器撤销：每篇自己的撤销栈，切页再回来还在 | 已有 | 编辑器 ⌘Z | `editor/undo.ts`、`editor/retainnote-editor.ts`（`KEPT_STATES`）、`packages/editor-kit/undo-boundary.ts` | 内存 | 只有 e2e：`article-undo.spec.ts`、`switch-articles.spec.ts`（本次未跑） |
| 磁盘变更监听：外部修改自动合进编辑器；两边改了同一块时逐块选「你的」或「磁盘上的」 | 已有 | 审阅条（`pages/review-bar.ts`、`pages/merge-review.ts`） | `server/articles/blog-watcher.mjs`、`wiring/disk-changes.ts`、`packages/document/three-way-merge.ts` | — | `blog-watcher.test.mjs`、`packages/document/test/three-way-merge.test.ts`；e2e `disk.spec.ts` |
| AI 改了正打开的文章：这一轮做完后逐处标出，接受或拒绝 | 已有 | `wiring/ai-chat.ts`（`heldChanges`） | — | — | 只有 e2e：`ai-panel.spec.ts`、`chat-page.spec.ts`（本次未跑） |
| 页面历史版本：写作中至多每 10 分钟一份（`edit`），外部改动前（`before-change`）、外部改动时未保存的编辑（`unsaved`）、恢复旧版本前（`before-restore`）各一份；对比后逐处恢复 | 已有 | 页面 ⋯「历史版本…」（`shell/dialogs/HistoryDialog.tsx`） | `server/articles/article-history.mjs`（`EDIT_EVERY`、`HISTORY_LIMIT`）、`server/articles/disk-backups.mjs` | 页面目录 `ai/history/`；前三类留最近 50 份，写作中的版本留最近一天全部、一个月内每天最后一份，另有总字节上限 | `article-history.test.mjs`、`disk-backups.test.mjs`；e2e `history.spec.ts` |
| 页面文件被覆盖前留旧版，可恢复 | 已有 | 文件弹窗「历史版本」（`files/file-history-view.ts`） | `server/files/file-history.mjs` | 页面目录 `ai/history/files/`，每个文件最近 20 份，太大的不存 | `file-history.test.mjs`；e2e `file-editor.spec.ts`、`file-preview.spec.ts` |
| 删除进回收站，30 天内可恢复 | 已有 | 「回收站」 | `server/files/file-manager.mjs` | 笔记文件夹 `.retainnote-trash/` | `file-manager.test.mjs` |
| AI 每轮前后为笔记建快照，列出改动，可按文件撤销或回到某一轮 | 部分：图片、音视频、PDF、压缩包、Office 文件和超过 1 MB 的文件只记大小与时间，不能放回 | 对话里的改动卡（`ai/panel/Changes.tsx`） | `packages/agents/turn-checkpoints.mjs`、`agent-session.mjs`（`undo`、`rewind`）、`routes/conversations.mjs`（`/changes/:item/undo`、`/rewind`） | **代码目录** `.retainnote-cache/turn-checkpoints/`（每个笔记根一个 git 仓库） | `turn-checkpoints.test.mjs` |
| 对话自己的文件夹也建快照：密钥类文件只记不读，跳过虚拟环境，每轮新增最多 32 MB，超过 2 万个文件不记 | 部分：有上限，密钥类文件不复制 | 同上，「对话文件夹」一栏 | `server/ai/workspace-checkpoints.mjs`（`WORKSPACE_LIMITS`）、`server/ai/chat-workspaces.mjs` | 笔记文件夹 `.retainnote-cache/conversation-checkpoints/`，随最后一个使用它的对话删除 | `chat-workspaces.test.mjs`、`turn-checkpoints.test.mjs` |
| 实时协同（试验，默认关）：同一页在几个窗口或配对设备上共用一份 Yjs 正文，由一页负责写回 Markdown；开着协同的页面上，AI 在编辑器里的改动和恢复历史版本直接生效、不逐处审阅，⌘Z 换成 Yjs 的撤销、只撤自己打的 | 部分：只共享正文、属性仍各自保存；外部改动由写回的那页合进来，服务器侧合并未实现；分段打开的长文章不用 | 「设置 › 通用 › 编辑」开关；`wiring/live-collab.ts`、`collab/live-page.ts`、`editor/collab-binding.ts` | `server/collab/live-articles.mjs`、`state/article-session.ts`（`setCollab`） | 笔记文件夹 `.retainnote-cache/collab/`（Yjs 状态与写回时的修订号） | `collab-server.test.mjs`（共享、写回者交接、外部改动后重新填充、配对设备接入）；e2e `collab.spec.ts`（本次未跑）。「⌘Z 只撤自己打的」只有 e2e（`collab.spec.ts`，本次未跑）；「AI 改动与恢复历史版本不逐处审阅」只有代码与功能说明依据，没有测试。进程与磁盘边界以 [架构](../architecture.md#实时协同与启动恢复) 为准 |
| AI 新建或改过、作者还没看的页面列在「待看」 | 已有 | `shell/ToReview.tsx` | `server/articles/to-review.mjs`、`server/articles/last-writers.mjs` | — | `to-review.test.mjs`、`last-writers.test.mjs`；e2e `to-review.spec.ts` |
| AI 改设置后可从消息盒撤销：记下旧值与新值，外观按字段修订号、语言按期望值防止覆盖之后的修改 | 部分：撤销记录只在 AI 进程内存里，最多 200 条，AI 进程重启后不可撤销 | 消息盒「助手」 | `server/capabilities/settings.mjs`（`undo`、`MAX_UNDO`） | 设置本身写设置文件；撤销记录不落盘 | `settings.test.mjs` |
| 规则扩展按内容摘要批准，启动时只装载摘要和签名都对得上的包 | 已有 | `RuleExtensionSettings.tsx` | `server/capabilities/rule-extensions.mjs` | 笔记文件夹 `.retainnote-rule-extensions/` | `rule-extensions.test.mjs` |
| 小程序代码在 AI 修改前或作者要求时建检查点，一键回退（回退本身也可撤销） | 已有 | 小程序窗口 | `server/apps/app-checkpoints.mjs` | **代码目录** `.retainnote-cache/app-checkpoints/`，每个应用留最近几份 | `app-checkpoints.test.mjs` |

## 模块入口

- 前端保存与合并：`src/retainnote/state/`、`src/retainnote/wiring/disk-changes.ts`、`packages/document/three-way-merge.ts`
- 磁盘监视：`src/retainnote/server/articles/blog-watcher.mjs`、`src/retainnote/server/articles/disk-backups.mjs`、`src/retainnote/server/articles/last-writers.mjs`
- 文章历史：`src/retainnote/server/articles/article-history.mjs`；文件历史：`src/retainnote/server/files/file-history.mjs`
- AI 轮次快照：`packages/agents/turn-checkpoints.mjs`、`src/retainnote/server/ai/workspace-checkpoints.mjs`
- 控制设置撤销：`src/retainnote/server/capabilities/settings.mjs`
- 规则扩展：`src/retainnote/server/capabilities/rule-extensions.mjs`
- 应用检查点：`src/retainnote/server/apps/app-checkpoints.mjs`
- 实时协同：`src/retainnote/server/collab/live-articles.mjs`、`src/retainnote/wiring/live-collab.ts`、`src/retainnote/editor/collab-binding.ts`

## 验证入口

- `src/retainnote/server/articles/article-history.test.mjs`、`blog-watcher.test.mjs`、`disk-backups.test.mjs`、`last-writers.test.mjs`、`to-review.test.mjs`
- `src/retainnote/server/files/file-history.test.mjs`、`file-manager.test.mjs`
- `packages/agents/test/turn-checkpoints.test.mjs`、`src/retainnote/server/ai/chat-workspaces.test.mjs`
- `src/retainnote/server/capabilities/settings.test.mjs`、`rule-extensions.test.mjs`、`src/retainnote/server/apps/app-checkpoints.test.mjs`
- `packages/document/test/three-way-merge.test.ts`、`tests/retainnote-autosave.test.ts`
- `src/retainnote/server/collab/collab-server.test.mjs`
- e2e：`tests/e2e/autosave.spec.ts`、`disk.spec.ts`、`history.spec.ts`、`article-undo.spec.ts`、`collab.spec.ts`（需隔离测试服务器，本次未跑）

## 撤销范围

撤销能力必须按对象说明：

- 文本快照不等于附件二进制可恢复：AI 轮次快照不复制图片、PDF、Office 等文件，页面文件历史对太大的文件也不存。
- 自动保存历史不等于所有应用数据都有版本：小程序有代码检查点，`app-data/` 里的数据没有。
- 设置撤销不等于持久快照：撤销记录随 AI 进程消失。
- 开着实时协同的页面不走逐处审阅：AI 的改动和恢复历史版本直接落到共享正文，只能靠 ⌘Z 或历史版本找回。
- 任务取消不等于撤销任务已经造成的外部副作用。
