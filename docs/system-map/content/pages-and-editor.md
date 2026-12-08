# 页面、页面树与编辑器

## 已有能力

- 页面以 Markdown 文件保存，支持页面树、父子页面、排序、标题、标签和扩展属性。
- 创建、移动、重命名、复制、归档、回收站和模板操作集中在文章服务。
- 编辑器基于 Milkdown fork，支持普通 Markdown、公式、代码块、图片、表格和插件块。
- 页面内可嵌入数据库视图、交互小程序块、分子与计算结果块。
- 全部页面数据库可显示系统列和自定义属性，支持属性编辑和视图筛选。
- 页面大纲会扫描标题并提供跳转。长列表有显示高度约束，标题展示有截断策略。
- 页面布局支持主窗口、侧栏、悬浮和独立窗口等宿主模式。

## 模块入口

- 文章和树：`src/retainnote/server/articles/article-repository.mjs`、`src/articles/`
- 页面 UI：`src/retainnote/pages/`、`src/retainnote/editor/`
- 数据库视图：`src/retainnote/editor/database/`、`src/retainnote/server/articles/databases.mjs`
- 编辑器状态：`src/retainnote/state/`
- Milkdown fork：`third_party/milkdown/`
- 页面路由/API：`src/retainnote/server/routes/articles.mjs`

## 验证入口

- `src/retainnote/server/articles/article-repository.test.mjs`
- `src/retainnote/server/articles/databases.test.mjs`
- `src/retainnote/server/articles/templates.test.mjs`
- `tests/e2e/` 中的页面树、编辑器和数据库测试

## 当前边界

- 文章属性的有效列和值校验属于后端数据契约，不能只依赖编辑器校验。
- Milkdown 的子模块升级需在其独立仓库处理，再更新本仓库记录的 submodule commit。
- 长文章性能和 WebKit 行为有专门注意事项，见 [long-articles.md](../../long-articles.md)。
