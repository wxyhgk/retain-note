# @blog/kernel

插件内核：Cordis（`@deepseek-ai/cordis`，DeepSeek Harness 的插件框架）加上我们每个环境都要的几个服务。怎么写插件见 `plugins/README.md`。

| 文件 | 内容 |
|---|---|
| `index.mjs` | 对外的 `Context`、`Service`；`applyPlugins`（一个个启动，一个失败不影响别的）、`pluginProblems`（谁在等服务、谁没启动起来）；`syncPlugins`（热插拔：只把变了的、新的、删掉的插件撤下或装上） |
| `blocks.mjs` | `ctx.blocks`：代码块按语言归插件，一种只能归一个；构建时 `remark`、`rehype`，RetainNote 里的字段见 `retainnote.ts` 的 `RetainNoteBlock` |
| `routes.mjs` | `ctx.routes`：开发服务器上插件的接口；`created`、`readAnswer` |
| `node.mjs` | Node 里的加载：`buildKernel(root)`（博客构建）、`serverKernel(root, server)`（开发服务器）；读 `plugins/*/build.mjs`、`server.mjs` |
| `page.ts` | 博客页面：`ctx.page`（文章名、文件地址、存的块视角）、`startPage` |
| `retainnote.ts` | RetainNote：`ctx.retainnote`、`ctx.molecules`（分子编辑器接缝）、`ctx.sheetTabs`（弹窗页签插槽）、事件；`provideRetainNote`（各服务，也包括 `theme.ts`、`ui.ts` 的）、`retainnotePluginList` |
| `theme.ts` | 外观：`ctx.theme`（设计变量 `DESIGN_TOKENS`，只认清单里的名字）、`ctx.styles`（插件自己的 CSS） |
| `ui.ts` | RetainNote 界面：`ctx.panels`（右栏页签）、`ctx.commands`（命令：快捷键、斜杠菜单、⋯ 菜单、左栏；`RESERVED_KEYS` 是不给插件的键）。RetainNote 在 `src/retainnote/plugin-ui.ts` 和 `panels/side-panel.ts` 画它们 |
| `slots.ts`、`slots-list.mjs` | 界面上的位置：`ctx.ui`（`add`、`replace`、`hide`、`text`；插件和改装用），位置和 RetainNote 自己的 id 的清单。RetainNote 在 `src/retainnote/slots/` 画它们 |
| `server.d.mts` | 开发服务器上的 `ctx.server` 是什么 |
| `testing.mjs` | 测试用：`buildBlocks(...插件)` |

浏览器两边（`page.ts`、`retainnote.ts`）由 `import.meta.glob('/plugins/*/…')` 找插件：页面在 `src/components/Plugins.astro`，RetainNote 在 `src/retainnote/plugin-modules.ts`。RetainNote 的 `src/retainnote/plugins.ts` 接收它的新版本，用 `syncPlugins` 热插拔；开发服务器（`src/plugins/retainnote-dev.mjs`）保证删掉又重建的插件文件不会让页面整页刷新。

插件只从这里拿 Cordis 的东西，换框架只改这一层。
