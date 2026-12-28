# @blog/document

文章的 Markdown 在 RetainNote 里怎么拆、怎么写回：开头的属性（frontmatter）和正文分开，正文切成一块块，每块记着在文件里的位置；编辑器交回来的正文只替换改过的块，没改的地方原样保留。编辑器、文章的打开和保存、RetainNote 的后端、给 AI 用的工具都用这一份。

| 文件 | 内容 |
|---|---|
| `index.ts` | 对外的入口：`parseRetainNoteDocument`、`mergeMarkdownBody`、`serializeRetainNoteDocument`、`updateRetainNoteFrontmatter`… |
| `parse.ts` | 拆开：属性一段，正文按块切，各带行号和偏移 |
| `merge.ts` | 合并：编辑器给的新正文和原文逐块对齐，只换改动附近的块 |
| `serialize.ts` | 写回：属性和正文拼成文件，换正文时属性一个字不动 |
| `frontmatter.ts` | 改属性：页头改了标题、标签、图标…，只改 YAML 里对应的几行 |
| `yaml-fields.ts` | 每个顶层属性在 YAML 里从哪到哪（按 YAML 的规则找结尾，键可以是任何写法），`frontmatter.ts` 靠它只换一项 |
| `three-way-merge.ts` | 三方合并：文章打开时磁盘上被改了（AI、终端），以上次载入或保存的版本为底，把作者没保存的改动和磁盘上的合在一起；按 Markdown 块合（代码块、公式块、表格整块，列表按项），两边改了同一块才要作者选（改写自 ArcMD） |
| `text-diff.ts` | 逐行、逐字的差异（中文、emoji、韩文按字算），合并冲突和历史版本里标出不同的地方（改写自 ArcMD） |
| `html-blocks.ts` | 折叠块、分栏在文件里是夹着 Markdown 的 HTML，这里把它们各合成一块；编辑器和 `block-tree.ts` 用同一份 |
| `toggle-title.ts` | 折叠块标题里的格式和 `<summary>` 里的 HTML 互换；认不了的不碰，整块留作 HTML |
| `block-tree.ts` | 正文读成一棵块树：每块的类型、自己的起止（不含后面的空行）、里面的块；`ownText` 去掉外层引用和列表的前缀 |
| `block-ids.ts` | 块的临时编号：读取时给出，页面改过以后按内容、标题、邻居、小节找回；认不准就拒绝并给候选（`BlockEditError`） |
| `block-edits.ts` | 按块改正文：`editBlocks`（插入、移动、替换、改几个字、删除，一次几处）、`setTableCell`（表格一格）、`viewBlock`（读给 AI）。只换那几段字，写之前重新解析核对别的块没变 |
| `block-moves.ts` | 把块搬到另一页要用的文字：`moveBlocksToPage` 算两页的新正文，带走用到的脚注和链接定义，重名的改名；`takeBlocks` 给拆页用，`withDefinitionsFor` 给并入用 |
| `page-links.ts` | 子页面的链接块：放进去、去掉、换成那一页的正文、拆出一节；代码块里的示例不算 |
| `source-lines.ts` | 选中的内容在文件的第几行到第几行（`sourceLinesOf`），告诉终端里或面板里的 AI 看哪里 |
| `empty-lines.ts` | 文末空行的处理 |
| `page-names.ts` | 页面的文件夹名：新页面的 `note-日期-时间`、发布时从标题读出的拼音名、重名时加编号 |
| `files-named.ts` | 一段 Markdown 里提到的文章自己的文件（`./img/…`、`./assets/…`），转成子页面时跟着搬 |
| `note-citations.ts` | AI 回答里的出处 `[文件夹名#L12-L18]`：找出来、说出那几行和所在的标题（改写自 ArcMD） |
| `file-url.mjs` | RetainNote 给文章的文件的地址（`/api/retainnote/articles/<文件夹名>/files/…`） |
| `types.ts` | 类型；`ArticleProperties` 是页头的属性 |

测试在 `test/`：`node --experimental-strip-types --test packages/document/test/*.test.ts`（仓库根目录的 `npm test` 会一起跑）。仓库根目录的 `tests/incremental-sync.test.ts` 也测它（用 `tests/fixtures/articles` 的示例文章，还对照 RetainNote 的 `referenced-files.ts`），`tests/article-store.test.ts` 测 RetainNote 怎么拿着打开的文章。
