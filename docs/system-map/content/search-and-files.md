# 搜索、资料库、附件与网页

## 已有能力

- 页面标题、正文索引和按词段落搜索。
- 基于 embedding 的语义搜索覆盖页面、资料库和 AI 对话等已接入数据源。
- 资料库可建立文本索引，搜索并把引用内容交给 AI。
- 页面图片与附件按文章目录管理，支持上传、预览、下载、历史版本和回收站。
- 对话附件支持持久化、恢复、打开或下载。支持的预览类型由 `file-preview.ts` 控制。
- 网页剪藏转 Markdown，`web_fetch` 和 `web_search` 会拒绝本机及内网地址。
- 可导入、导出 Notion 页面及相关 Markdown 内容，取决于连接配置和支持的块类型。

## 模块入口

- 搜索：`src/retainnote/server/articles/text-index.mjs`、`passage-search.mjs`、`src/retainnote/server/semantic/`
- 资料库：`src/retainnote/server/drive/`、`src/retainnote/files/drive/`
- 页面文件：`src/retainnote/server/files/`、`src/retainnote/server/articles/article-files.mjs`
- 对话附件和预览：`packages/agents/attachments.mjs`、`src/retainnote/files/file-preview.ts`
- Web：`src/retainnote/server/web/`、`src/retainnote/server/routes/web.mjs`
- Notion：`src/retainnote/server/notion/`

## 验证入口

- `src/retainnote/server/articles/text-index.test.mjs`
- `src/retainnote/server/articles/passage-search.test.mjs`
- `src/retainnote/server/drive/drive.test.mjs`
- `src/retainnote/server/files/file-repository.test.mjs`
- `src/retainnote/server/notion/notion.test.mjs`
- `src/retainnote/server/web/` 下的测试

## 当前边界

- 语义搜索需要配置兼容 embeddings 的模型服务；单元测试使用假 embedding。
- Notion 转换不保证覆盖 Notion 的所有块和属性。
- 浏览器中可显示的文件格式与 AI 模型能理解的媒体格式是两套限制。
- 大型 AI 工具输出还没有通用的“保存成产物并由 AI 按引用继续读取”流程。
