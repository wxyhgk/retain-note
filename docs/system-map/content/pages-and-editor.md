# 页面、页面树与编辑器

## 能力与状态

| 能力 | 状态 | 前端入口 | 后端模块 | 持久化 | 验证 |
|---|---|---|---|---|---|
| 页面以 Markdown 文件保存，支持页面树、父子页面、排序、标题、标签和扩展属性 | 已有 | 左栏页面树（`pages/tree/PageTree.tsx`）、页头（`pages/page-header.ts`） | `server/articles/article-repository.mjs`、`src/articles/`（`page-family.mjs`、`page-order.mjs`、`schemas.mjs`） | `blog/<页面文件夹>/index.md` 的 frontmatter 与正文 | `article-repository.test.mjs`、`src/articles/*.test.mjs`、`tests/page-tree.test.ts`；e2e `page-tree.spec.ts` |
| 新建、移动、重命名、复制一份、并入上级页面、一节转成子页面 | 已有 | 页面树右键与页面 ⋯ 菜单（`pages/article-actions.ts`、`wiring/pages.ts`） | `article-repository.mjs`、`routes/articles.mjs`（`/parent`、`/rename`、`/duplicate`、`/merge`） | 同上；并入上级前的样子存进上级的历史版本 | `article-repository.test.mjs`；e2e `articles.spec.ts`、`split-page.spec.ts`、`tests/split-section.test.ts` |
| 删除进回收站，可撤销、恢复、彻底删除，保留 30 天 | 已有 | 提示条「撤销」、工作区菜单「回收站」（`shell/dialogs/TrashDialog.tsx`） | `server/files/file-manager.mjs`（`trashArticle`、`restoreArticle`、`purge`、`TRASH_DAYS`） | 笔记文件夹 `.retainnote-trash/` | `file-manager.test.mjs`；e2e `articles.spec.ts`、`navigation.spec.ts` |
| 页面「归档」 | 未实现：只有对话有归档，页面只有回收站 | — | — | — | — |
| 模板：从模板新建、存为模板、插入模板，含内置模板 | 已有 | `shell/dialogs/TemplatePicker.tsx`、`wiring/templates.ts` | `server/articles/templates.mjs`、`server/articles/builtin-templates/` | 笔记文件夹 `templates/<id>.md`（进 git）；内置模板只读，复制后才能改 | `templates.test.mjs`；e2e `templates.spec.ts`、`template-picker.spec.ts` |
| 编辑器基于 Milkdown fork：Markdown 快捷输入、公式、代码块、图片、表格、提示块、折叠块、分栏、插件块 | 已有 | `editor/retainnote-editor.ts` 等 | `third_party/milkdown`（子模块）、`packages/editor-kit/` | 正文 Markdown | e2e `page-block.spec.ts`、`paste-files.spec.ts`、`find-replace.spec.ts` 等（逐项见 [docs/features/editor.md](../../features/editor.md)） |
| 数据库：一个 `type: database` 的页面，行是它下面的子页面，行值在子页面的 `props:`，列与视图在 ```` ```database ```` 块；表格、看板、画廊、关联视图；可嵌到别的页面；AI 列 | 已有 | `editor/database/`（`DatabaseTable.tsx`、`DatabaseBoard.tsx`、`DatabaseGallery.tsx`、`DatabaseLinked.tsx`） | `server/articles/databases.mjs`、`server/articles/ai-columns.mjs`、`packages/database/`、`routes/articles.mjs`（`/databases/*`） | 数据库页与行页面的 frontmatter | `databases.test.mjs`、`ai-columns.test.mjs`、`tests/database-changes.test.ts`；e2e `database.spec.ts`、`database-block.spec.ts`、`database-ai-column.spec.ts` |
| 全部页面：所有页面一张表或按状态/类型分组的看板，可筛选 | 已有 | `pages/article-table.ts`、`pages/table-model.ts` | `routes/articles.mjs`（`GET /articles`） | — | 只有 e2e：`database.spec.ts`（本次未跑） |
| 页面内嵌小程序块、分子与计算结果块 | 已有：由插件提供，见 [extensions](../extensions/README.md) | 编辑器里的块 | `plugins/` | 块内容在 Markdown fence 里 | 见扩展领域 |
| 页面右边的目录：扫描标题并跳转 | 已有 | `pages/outline.ts`、`pages/OutlineTree.tsx` | — | — | e2e `layout.spec.ts`、`outline-drag.spec.ts` |
| 反向链接 | 已有 | `pages/backlinks.ts` | `article-repository.mjs`（`backlinks`）、`routes/articles.mjs`（`/backlinks`） | — | `tests/retainnote-ops.test.ts`；e2e `database.spec.ts` |
| 导入 Markdown、导出 Markdown（单篇或连同子页面，带文件时为 zip） | 已有 | 工作区菜单、页面 ⋯ | `server/articles/article-import.mjs`、`article-export.mjs` | — | `article-import.test.mjs`、`article-export.test.mjs`；e2e `export-import.spec.ts` |
| 只提交这一篇到 git（不推送） | 已有 | 页面树右键「提交到 git…」 | `server/articles/article-git.mjs`、`routes/articles.mjs`（`/git`、`/commit`） | 笔记文件夹自己的 git | `article-git.test.mjs`；e2e `articles.spec.ts` |
| 发布到博客前检查 | 已有 | 页面 ⋯「发布到博客…」 | `server/articles/article-check.mjs` | frontmatter 发布状态 | `article-check.test.mjs`；e2e `blog-preview.spec.ts` |
| 显示方式：侧栏、悬浮、全屏、独立窗口，在旁边打开另一页 | 已有 | `common/layout-menu.ts`、`windows/`、`wiring/side-article.ts` | — | 本机设置 | `tests/layout-menu.test.ts`；e2e `side-article.spec.ts`、`chat-page.spec.ts`。WKWebView 独立窗口真机行为：未验证 |

## 模块入口

- 文章和树：`src/retainnote/server/articles/article-repository.mjs`、`src/articles/`
- 删除与回收站：`src/retainnote/server/files/file-manager.mjs`
- 页面 UI：`src/retainnote/pages/`、`src/retainnote/editor/`、`src/retainnote/wiring/pages.ts`
- 数据库：`src/retainnote/editor/database/`、`src/retainnote/server/articles/databases.mjs`、`packages/database/`
- 模板：`src/retainnote/server/articles/templates.mjs`
- 编辑器状态：`src/retainnote/state/`
- Milkdown fork：`third_party/milkdown/`
- 页面路由/API：`src/retainnote/server/routes/articles.mjs`

## 接口契约

- `PUT /articles/:slug` 带 `expectedRevision`：与磁盘上的修订号不符时后端拒绝保存（冲突错误「文件已被其他程序修改」），由前端读回磁盘版本做块级合并或冲突处理（见 [change-safety.md](change-safety.md)）；内容与磁盘相同的重发视为同一次保存。保存前把当前版本交给历史版本模块。
- `DELETE /articles/:slug` 把页面移进回收站，`POST /restored-articles` 恢复；不是硬删除。
- 文章属性的有效列和值校验在后端（`src/articles/schemas.mjs`），不能只依赖编辑器校验。

## 验证入口

- `src/retainnote/server/articles/article-repository.test.mjs`、`databases.test.mjs`、`templates.test.mjs`、`article-import.test.mjs`、`article-export.test.mjs`、`article-git.test.mjs`
- `src/retainnote/server/files/file-manager.test.mjs`、`src/articles/*.test.mjs`
- e2e：`tests/e2e/page-tree.spec.ts`、`articles.spec.ts`、`database.spec.ts`、`split-page.spec.ts`、`templates.spec.ts`（需隔离测试服务器，本次未跑）

## 当前边界

- Milkdown 的子模块升级需在其独立仓库处理，再更新本仓库记录的 submodule commit。
- 长文章性能和 WebKit 行为有专门注意事项，见 [long-articles.md](../../long-articles.md)；Chromium 测试不能代替 WKWebView 真机，长文章性能：未验证。
- 编辑器逐项功能不在本页展开，以 [docs/features/editor.md](../../features/editor.md) 为准。
