# Windows 安装版的 AI 无法写笔记

## 怎么重现

用 v2026.12.26.2 的 Windows 安装向导装到独立目录。设置临时笔记库和独立的服务地址，用内置 Node 调用 `retainnote page-tree` 或用面板 MCP 调用 `read_page`。出现 `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`，常见文件为 `@blog/document/parse.ts` 或 `frontmatter.ts`。在打包前的目录内可能正常。

## 为什么发生

Windows 安装时会把工作区链接展开为普通文件。CLI 和 MCP 原先直接加载源码，Node 拒绝剥离 `node_modules` 内的 TypeScript 类型。只编译两个入口后，化学与结构对比插件在预览时仍会报同类错误，尽管命令返回了成功。交互模块检查用的 `playwright-core` 也被提前删除了。面板只读权限符合设计。

## 改了哪里

提交 `25802d06` 在[生产构建](../../tools/desktop-build/stage-bundled.mjs)里一起编译 CLI、MCP 和内置插件入口，保留浏览器驱动。AI 进程版本纳入工具代码，避免切换后继续使用旧路径。保留原面板的只读范围和命令行写入方式。

## 如何验证

2026-12-26 在同版本安装目录复现，替换测试副本里的生产模块后运行[安装后验证](../../tools/desktop-build/verify-tools.mjs)。用独立的中文路径和测试正文实测创建、批改、检查、预览、模板、通知预览、只读 MCP 回读和浏览器组件渲染。21 项相关测试通过。Windows 安装后及其他两端的构建机都会再执行工具验收。
