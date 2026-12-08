# 页面、编辑器与资料

| 子系统 | 状态 | 记录 |
|---|---|---|
| 页面树、Markdown 编辑器和数据库视图 | 已有 | [pages-and-editor.md](pages-and-editor.md)；页面「归档」未实现，删除走回收站 |
| 搜索、资料库、附件、网页剪藏和 Notion | 已有 | [search-and-files.md](search-and-files.md)；其中 Notion 导入与发送为部分，语义搜索需先配向量模型 |
| 保存、历史、审阅、撤销和导出 | 已有 | [change-safety.md](change-safety.md)；其中 AI 轮次快照、设置撤销、实时协同为部分 |

RetainNote 的页面正文仍是 Markdown。属性、页面树、文件和历史机制围绕 Markdown 页面扩展，数据库视图使用文章属性与列定义组织记录。

## 数据放在哪

只写相对结构，不写本机路径。「笔记文件夹」是作者为 RetainNote 配置的笔记根（`blog/` 的上一级），「代码目录」是本仓库；两个 `.retainnote-cache/` 的全量划分以 [架构 › 数据边界](../architecture.md#数据边界) 为准，本表只列内容域。

| 数据 | 位置 |
|---|---|
| 页面正文与属性 | 笔记文件夹 `blog/<页面文件夹>/index.md`（YAML frontmatter + Markdown） |
| 页面的图片与附件 | 页面目录下（`server/files/file-repository.mjs` 管理） |
| 页面历史版本 | 页面目录的 `ai/history/`（不进 git、不发布） |
| 页面文件的历史版本 | 页面目录的 `ai/history/files/`，每个文件留最近 20 份 |
| 回收站 | 笔记文件夹 `.retainnote-trash/`（与 `blog/` 并列），保留 30 天；资料库有自己的回收站 |
| 文本索引、语义索引 | 笔记文件夹 `.retainnote-cache/text-index.json`、`.retainnote-cache/semantic-index.sqlite` |
| AI 轮次快照（笔记） | **代码目录** `.retainnote-cache/turn-checkpoints/`（每个笔记根一个 git 仓库） |
| AI 轮次快照（对话文件夹） | 笔记文件夹 `.retainnote-cache/conversation-checkpoints/` |
| 小程序代码检查点 | **代码目录** `.retainnote-cache/app-checkpoints/` |
| 实时协同的 Yjs 状态 | 笔记文件夹 `.retainnote-cache/collab/`（只在打开「实时协同（试验）」后） |
