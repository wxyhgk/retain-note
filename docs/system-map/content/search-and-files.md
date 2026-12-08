# 搜索、资料库、附件与网页

## 能力与状态

| 能力 | 状态 | 前端入口 | 后端模块 | 持久化 | 验证 |
|---|---|---|---|---|---|
| 按字搜页面标题与正文（每个词都要命中，给出片段） | 已有 | ⌘K（`shell/dialogs/QuickFindDialog.tsx`） | `server/articles/text-index.mjs`、`routes/articles.mjs`（`GET /search`） | 笔记文件夹 `.retainnote-cache/text-index.json`（按大小与时间增量更新） | `text-index.test.mjs` |
| 按词找段落（BM25，中文按双字切分，不需要模型），供 AI 的 `search_passages` | 已有 | AI 工具，无独立界面 | `server/articles/passage-search.mjs`、`ops/operations.mjs` | — | `passage-search.test.mjs`、`tests/retainnote-ops.test.ts` |
| 搜页面附件和资料库里的文字（Word、PowerPoint、Excel、PDF、文本） | 已有：未读完时提示「结果可能不全」 | ⌘K | `server/articles/article-files-text.mjs`、`server/drive/drive-text.mjs`、`routes/articles.mjs`（`/search/files`）、`routes/drive.mjs`（`/drive/search`） | 页面附件的文字缓存在笔记文件夹 `.retainnote-cache/file-text/`；资料库文字默认缓存在资料库文件夹里的 `.retainnote-text/` | `article-files-text.test.mjs`、`drive-text.test.mjs`；e2e `drive.spec.ts` |
| 按意思搜（embedding）：索引笔记页面、资料库文字和 AI 对话；**默认只搜笔记与资料库**，对话要明确传 `kinds: ["chat"]` | 已有：要先在设置里配向量模型 | ⌘K 按 Tab 切「按意思」、设置 › AI › 按意思搜 | `server/semantic/`（`semantic-index.mjs`、`semantic-store.mjs`、`embedding-client.mjs`）、`routes/semantic.mjs` | 笔记文件夹 `.retainnote-cache/semantic-index.sqlite` | `semantic-index.test.mjs`（建索引、按来源搜、不传范围时只返回 page 与 drive、增量、未配置、命令行只读索引）、`tests/semantic-chunks.test.ts`；e2e `semantic-search.spec.ts`。路由层把空的 `kinds` 交给默认值这一步只有代码依据（`routes/semantic.mjs`、`ops/operations.mjs`）。真实 embedding 服务：未验证 |
| 资料库：选一个本机文件夹，浏览、预览、上传、新建文件夹、移动、删到资料库自己的回收站再放回；插入到当前页；问 AI | 已有 | 左栏 ⊞ 菜单、右栏标签（`files/drive/DriveBrowser.tsx`） | `server/drive/drive.mjs`、`routes/drive.mjs` | 资料库根写在设置文件；文件就在所选文件夹 | `drive.test.mjs`；e2e `drive.spec.ts` |
| 页面图片与附件：上传、预览（图片、PDF、表格、音视频、Office）、下载、改名移动删除、历史版本、回收站 | 已有 | 文件面板（`files/file-panel.ts`、`files/file-preview.ts`） | `server/files/file-repository.mjs`、`server/articles/article-files.mjs`、`routes/article-files.mjs` | 页面目录；历史见 [change-safety.md](change-safety.md) | `file-repository.test.mjs`、`article-files.test.mjs`；e2e `files.spec.ts`、`file-preview.spec.ts` |
| 对话附件与对话里的文件：持久化、恢复、预览、下载、在 Finder 显示；远程设备与密钥类文件不给 | 已有 | AI 面板附件、文件预览（`ai/panel/FileView.tsx`、`files/file-preview.ts`） | `packages/agents/attachments.mjs`、`server/ai/chat-file-view.mjs`、`routes/chat-files.mjs`、`routes/conversations.mjs`（`/attachments/:item/:name`） | `chats/<id>/` | `chat-file-view.test.mjs`（密钥类文件不显示、远程请求笔记外文件 403）、`tests/chat-file-view.test.ts`；e2e `chat-attachment.spec.ts`、`chat-file-view.spec.ts` |
| 网页剪藏转 Markdown 页面；AI 的 `web_fetch`、`web_search`、`clip_url`；拒绝本机与内网地址 | 已有 | 工作区菜单或页面 ⋯「剪藏网页…」 | `server/web/`（`web-clip.mjs`、`web-article.mjs`、`web-fetch.mjs`、`web-search.mjs`）、`routes/web.mjs`、`ops/operations.mjs` | 剪藏成新页面 | `server/web/web.test.mjs`（转 Markdown、地址防护、`web_fetch`、搜索、`clip_url`）；e2e `web-clip.spec.ts` |
| Notion 导入：子页面、数据库（每行一页）、图片和附件一起带过来 | 部分：块与属性覆盖有限 | 工作区菜单或页面 ⋯「从 Notion 导入…」（`shell/dialogs/NotionDialog.tsx`） | `server/notion/notion-connector.mjs`、`notion-markdown.mjs`、`notion-api.mjs`、`routes/notion.mjs` | 导入成页面；Notion 令牌写在设置文件 | `notion.test.mjs`（用 `fake-notion.mjs`）；e2e `notion.spec.ts`。真实 Notion 工作区：未验证 |
| 发送到 Notion：只发这一页，再发即更新，对方改过会先问 | 部分：数据库还不能发送 | 页面 ⋯「发送到 Notion」 | `server/notion/markdown-notion.mjs`、`routes/notion.mjs`（`POST /articles/:slug/notion`） | 同上 | 同上 |

## 模块入口

- 搜索：`src/retainnote/server/articles/text-index.mjs`、`src/retainnote/server/articles/passage-search.mjs`、`src/retainnote/server/articles/article-files-text.mjs`、`src/retainnote/server/semantic/`
- 资料库：`src/retainnote/server/drive/`、`src/retainnote/files/drive/`
- 页面文件：`src/retainnote/server/files/`、`src/retainnote/server/articles/article-files.mjs`
- 对话附件和预览：`packages/agents/attachments.mjs`、`src/retainnote/server/ai/chat-file-view.mjs`、`src/retainnote/files/file-preview.ts`
- Web：`src/retainnote/server/web/`、`src/retainnote/server/routes/web.mjs`
- Notion：`src/retainnote/server/notion/`、`src/retainnote/server/routes/notion.mjs`

## 接口契约

- `GET /semantic/search?q=&kinds=&limit=`：`kinds` 只认 `page`、`drive`、`chat`，不传时为 `page,drive`；没配模型时搜索直接说明未配置。`retainnote` 命令只搜服务器已经建好的索引，自己不建索引。
- `web_fetch` 单页最多 5 MB、网址最长 2000 字符；`localhost`、`*.local`、`*.internal`、单段主机名和私有/保留网段一律拒绝。

## 验证入口

- `src/retainnote/server/articles/text-index.test.mjs`、`passage-search.test.mjs`、`article-files-text.test.mjs`、`article-files.test.mjs`
- `src/retainnote/server/semantic/semantic-index.test.mjs`
- `src/retainnote/server/drive/drive.test.mjs`、`drive-text.test.mjs`
- `src/retainnote/server/files/file-repository.test.mjs`
- `src/retainnote/server/notion/notion.test.mjs`
- `src/retainnote/server/web/web.test.mjs`
- e2e：`tests/e2e/semantic-search.spec.ts`、`drive.spec.ts`、`notion.spec.ts`、`web-clip.spec.ts`、`chat-attachment.spec.ts`（需隔离测试服务器，本次未跑）

## 当前边界

- 语义搜索需要配置兼容 embeddings 的模型服务；单元测试使用假 embedding（`fake-embeddings.mjs`）。单个来源最多索引前 300,000 字符。
- Notion 转换不保证覆盖 Notion 的所有块和属性；发送不支持数据库。
- 浏览器中可显示的文件格式与 AI 模型能理解的媒体格式是两套限制。
- 大型 AI 工具输出**未实现**通用的「保存成产物并由 AI 按引用继续读取」流程（见 [context-and-safety.md](../ai/context-and-safety.md)）。
