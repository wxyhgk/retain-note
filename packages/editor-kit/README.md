# @blog/editor-kit

RetainNote 里 Milkdown 编辑器的部件里，**不认识 RetainNote 的那些**：不调后端、不碰打开的文章、不引用 `src/retainnote`。文章编辑器和 AI 面板的输入框都用这一份，所以公式在两处一样好打，同样的 Markdown 在两处读出来一样。

| 文件 | 内容 |
|---|---|
| `math/inline-math.ts` | 行内公式：光标在 `$…$` 里时公式照样画在行里，源码在它下面浮着的一条里写（胶囊，照 ArcMD），离开就画成公式；打 `$` 自带收尾的 `$`；`formulaTakesEnter` 说回车该不该归公式。这个文件只把下面 `math/inline/` 的几块接进编辑器，别的文件要用的名字都从这里导出 |

| `math/inline/` | 行内公式的各块：`state.ts`（插件状态、两种 mark 的名字）、`schema.ts`（两种 mark）、`source.ts`（从文字里读出公式：哪些 `$` 算数、光标所在的公式）、`typing.ts`（打字时怎么办，只算计划不碰视图）、`keys.ts`（输入和按键）、`paste.ts`（粘贴的文字里的公式）、`edits.ts`（画成公式、展开成源码这些步骤）、`capsule.ts`（胶囊：行里的公式、下面写源码的那条，行高和基线不动）、`view.ts`（画好的公式）、`completion.ts`（命令补全的接线） |
| `math/backslashes.ts` | `backslashesBefore`：某处前面有几个反斜杠（奇数个就是转义）。公式代码里数反斜杠都用它 |
| `math/display-math.ts` | 行间公式：画在原处，点开和下面的源码连成一张卡片改；回车两次、Tab、打 `$$` 离开 |
| `math/display-fence.ts` | `$$` 行变成行间公式（`$$` 回车、打完 `$$ x $$`、`$$ x $$` 回车），刚变完时 ⌫ 或 Esc 还原成那一行；离开公式的几个键 |
| `math/formula-typing.ts` | 边打边画：画不出来时留着上一次画好的，停手一秒才报错 |
| `math/formula-marks.ts` | 正在写的公式像 MathLive 那样画：光标画在公式里、光标所在的一层有浅底、空位是虚线方框（只给画用的 LaTeX 加 `\htmlClass{pm-math-…}`，源码不动） |
| `math/latex-assist.ts`、`math/latex-completion-menu.ts` | 命令补全（`\fr` → `\frac{}{}`）和括号自动配对 |
| `math/equation-numbers.ts` | 作者写的 `\tag{…}` 编号 |
| `math/math-brackets.ts` | `\(…\)`、`\[…\]` 写法也当公式（用 `@blog/math` 的 remark 插件） |
| `math/formula-block.ts` | 哪些代码块算公式（`$$` 块、```math） |
| `math/formula-copy.ts` | 复制出去的 HTML 里公式是 MathML（`@blog/math/mathml.ts`），贴进 Word 是能编辑的公式；纯文本还是 Markdown。公式块是 `<div data-formula-block>`，贴回编辑器时由 `formula-paste.ts` 还原成公式块 |
| `math/formula-paste.ts` | 贴进来的公式（编辑器里复制的、网页上 KaTeX / MathJax / 维基百科的）变回 `$…$`、`$$…$$` 和公式块；文章和 AI 输入框都用 |
| `text-paste.ts` | 贴进来的纯文本：一列列用 Tab 隔开的成表格；聊天软件当 HTML 复制出来的 Markdown 按 Markdown 读 |
| `word-paste.ts` | 从 Word 复制的编号、项目符号列表还是列表（Word 给的是一段段带 `mso-list` 的段落） |
| `blocks/caret-past-pasted.ts` | 贴进来的公式块、分子块：光标放在它后面，不打开它的编辑框 |
| `math/source-popup.ts` | 行间公式的源码弹窗 |
| `math/math.css` | 上面这些的样式。在编辑器外面那个元素上加 `math-editor` 类才生效；用网站的颜色变量 |
| `syntax.ts` | 文章的 Markdown 语法给编辑器用（和 `@blog/markdown/syntax.mjs` 一致）：`syntaxPlugins`（`\(…\)` 公式、中文标点旁的 `**粗体**`、`<sub>` `<mark>` 这类行内标记）、`tableBreaksRemark`（表格单元格里的 `<br>`，最后加）、`setArticleSyntax(ctx)`（GFM 选项）。每个编辑器都用它，不要自己再拼一份 |
| `typing/smart-typing.ts` | 打字时的帮手（照 ArcMD）：`**粗**` `*斜*` `***都***` `~~删~~` `` `码` `` 打完收尾就变，`--` 变 —（贴着英文字母、数字的不变，`--gfn` 变回来），`...` 变 …，单独一行 `---` 分割线；括号、引号（中文的也算）自动配对，光标所在的一对画成浅色胶囊、右上角 ⇥，Tab 跳出；刚变完（含别的输入规则 `# ` `- `）按 ⌫ 变回原来打的字。规则在 `typing/smart-input.ts`（只算字符串），管道行回车变表格在 `typing/pipe-table.ts`。样式在 `blocks/blocks.css` |
| `inline-marks.ts` | 高亮、下划线、上标、下标、按键、文字颜色：写成 HTML 标签的行内标记，它们的快捷键和选中文字工具栏上的按钮（`buildToolbarMarks`）；高亮和文字颜色带颜色名（`<mark data-color>`、`<span data-color>`），`==高亮==` 读进来的写回去还是 `==` |
| `color-marks.ts` | 工具栏上的「颜色」：文字颜色、背景颜色的面板（`colorToolbarItem`、`setColor`、`colorInSelection`）；颜色名和写进 Markdown 的色值在 `@blog/markdown/plugins/note-colors.mjs`，显示用 `@blog/ui/global.css` 的 `--note-<颜色>`（暗色另一套）。照 Ramet 的 `color-marks.ts` |
| `key-hint.ts` | `keyHint`：快捷键写成菜单里显示的样子（Mac 上 `⇧⌘↑`，别处 `Ctrl+Shift+↑`） |
| `near-screen.ts` | 长文章只画屏幕附近的公式、引用这类块 |
| `changed-range.ts` | 一次编辑改了文档的哪一段，块只在改动附近重画 |
| `blocks/block-range.ts` | 整块选中（`BlockRangeSelection`）：从页边、空白处、块柄选的块；指着的是哪一块（`selectableBlock`，列表项和引用整个算）；整块选中时的按键（`blockRangeKey`：Esc、回车回到文字里） |
| `blocks/block-keys.ts` | 块的键盘操作（按键绑定在 RetainNote 的 `block-key-plugins.ts`）：上下移动、复制一份、⇧↑ 扩到整块、⌘A、`[ ]` 变待办、`[文字](地址)` 变链接、列表开头 ⌫ 出列表、点最后一块下面接着写 |
| `blocks/paragraph-breaks.ts` | 段落里的换行字符拆成段落（`softBreakTransaction`、`paragraphBreakPlugin`），只看改动附近 |
| `blocks/table-actions.ts` | 表格块菜单里对整张表的操作：行列互换、列宽平均分 |
| `blocks/cjk-spacing.ts` | 中英文之间加空格（`spaceOutCjk`），代码和公式不动 |
| `blocks/block-at.ts` | `blockAt(doc, pos)`：某个位置所在的顶层块（块菜单、化学块用） |
| `blocks/block-range-drag.ts` | 拖着选块（`blockRangePlugin(options)`）：从页边拖出框选、在块里从一块拖进另一块就变成整块选中、选中的块一起拖走、右键开它们的菜单、⇧点选到那一块。`options.scroller` 是滚动编辑器的那个盒子（按下、贴边自动滚、画框都在它里面），`options.ignore` 是它里面不算页边的地方（比如页头）。`blockAtPoint(view, x, y)`：屏幕上某一点下面最深的那一块 |
| `blocks/list-drop.ts` | 拖块经过列表项那一行时分三份（`listDropPlugin`）：上三分之一放在前面、下三分之一放在后面、中间放进下一级；自己画一条线，放进下一级时往里缩 |
| `blocks/block-edges.ts` | 块边上的 ⌫ ⌦ ↩ ↑↓（`blockEdgePlugin`）：文字不并进非文字块、标题一下变正文、引用和提示块开头 ⌫ 移出来、中间空行 ↩ 不拆开、↑↓ 进代码块停在同一列 |
| `blocks/block-actions.ts` | 块菜单的操作（不含菜单本身）：复制、删除、上下移、转换成（`planBlockEdit`、`planTurn`）、标题里回车（`headingEnter`） |
| `blocks/containers.ts` | 「容器块」登记表（`registerContainer`）：装着别的块的块（提示块、折叠块、分栏和每一栏）各自登记，拖着选块、块边的键、转换成都问它，不认节点名。插件的块也可以登记 |
| `blocks/block-stage.ts` | 能在里面操作的块（框里的网页、三维分子、小程序）：平时挡一层，点「点击操作」才进去，点别处或 Esc 出来；底边和两角拖大小（`stageBlock`）。`stageViews` 给代码块的预览找到它的编辑器 |
| `blocks/callout-block.ts` | 提示块（`> [!TIP]`、Obsidian 的 `> [!faq]- 标题`）：点图标的菜单换种类、加标题、设折叠，标题在原处改；在屏幕上折起来不写进文章（`calloutFolds`、`foldCallouts` 让外面记住）；`wrapInCallout` |
| `blocks/toggle-block.ts` | 折叠块（`<details>`）：标题在原处打，三角折叠；`wrapInToggle` |
| `blocks/columns-block.ts` | 分栏（`<div class="columns">`）：拖到块的左右边放在旁边、拖中缝改宽度、＋ 加一栏；`insertColumns` |
| `blocks/heading-fold.ts` | 标题折叠和「只看这一节」（只是看的方式，不写进文章）；`foldedHeadings`、`foldHeadings` 让外面记住哪些折着 |
| `blocks/toc-block.ts` | 页面里的目录：单独一行的 `[TOC]` 读成一块（`remarkToc`），列出这一页的标题，点一条跳过去，写回 `[TOC]`；`insertToc`（斜杠菜单「目录」）。照 Ramet 的 `toc.ts` |
| `blocks/heading-numbers.ts` | 标题编号（只显示，不写进文章）：`showHeadingNumbers(view, on)` |
| `blocks/heading-sections.ts` | 一节（标题和下面到同级或更高级标题为止的内容）整个搬走、升降级，小标题跟着升降，一步（一次撤销）：`moveSection`；目录里拖到哪儿算什么位置、什么级：`planOutlineDrop`、`outlineParents`、`sectionEnd`（目录在 `src/retainnote/pages/outline.ts`、`OutlineTree.tsx`） |
| `blocks/touches.ts` | 一点小动作（照 ArcMD 的做法和数值）：待办勾上时框弹一下、勾从左画出来（`taskCheckSpring`，动画在 `blocks.css`）；拖表格的列边、分栏的中缝到两边差不多一样宽时吸过去，上面一个 `50% · 50%` 小标签（`snapSplit`、`snapWidth`、`tableColumnSnap`）；每栏至少 48px。`prefers-reduced-motion` 时不动 |
| `blocks/table-breaks.ts` | 表格单元格里 ↩、⇧↩ 是换行（`tableCellBreaks`） |
| `blocks/table-grow.ts` | 表格底边、右边的「+」条（`tableGrowBars`：点一下加一行 / 一列，拖动加多行 / 多列，往回收末尾的空行空列）和它们的命令（`growRows`、`growCols`、`shrinkableRows`、`shrinkableCols`）；最后一格按 Tab 加一行（`tabAtLastCell`）。照 Ramet |
| `blocks/table-edges.ts` | 给每张表格装上上面的「+」条；比正文宽的表格，滚动层伸到编辑区（`pane`）两边、表格左边和正文对齐（`tableEdgePlugins`）。照 Ramet |
| `blocks/blocks.css` | 上面这些块的样式。在编辑器外面那个元素上加 `block-editor` 类才生效（拖着选块时，`scroller` 那个盒子会带上 `pm-block-dragging`）；用网站的颜色变量（`--gray`、`--gray-dark`、`--gray-light`、`--surface`、`--surface-soft`）和 RetainNote 的选中色、编辑器尺寸（`--retainnote-select`、`--retainnote-select-edge`、`--retainnote-editor-width`、`--retainnote-editor-padding`、`--retainnote-fs-caption`、`--retainnote-radius-xs`）。提示块的样子在 `@blog/markdown/callouts/callouts.css` |

块柄、块菜单（`block-menu.ts`）、块的按键绑定（`block-key-plugins.ts`）、斜杠菜单还在 RetainNote 里（`src/retainnote/editor/`）：它们接着 RetainNote 的 AI、子页面、插件的块、文件这些。

用法：

```ts
import { inlineMathPlugins } from '@blog/editor-kit/math/inline-math.ts';
import { displayMathPlugins } from '@blog/editor-kit/math/display-math.ts';
import { mathBracketsRemark } from '@blog/editor-kit/math/math-brackets.ts';

import { setArticleSyntax, syntaxPlugins, tableBreaksRemark } from '@blog/editor-kit/syntax.ts';

crepe.editor.use(inlineMathPlugins).use(displayMathPlugins).use(syntaxPlugins).use(tableBreaksRemark);
crepe.editor.config((ctx) => setArticleSyntax(ctx));
```

```css
@import '@blog/editor-kit/math/math.css'; /* 编辑器外层元素加 class="math-editor" */
@import '@blog/editor-kit/blocks/blocks.css'; /* 编辑器外层元素加 class="block-editor" */
```

块（文章编辑器 `src/retainnote/editor/retainnote-editor.ts` 这样接）：

```ts
import { blockRangePlugin } from '@blog/editor-kit/blocks/block-range-drag.ts';
import { blockEdgePlugin } from '@blog/editor-kit/blocks/block-edges.ts';
import { calloutPlugins } from '@blog/editor-kit/blocks/callout-block.ts';

const scroller = () => root.closest<HTMLElement>('.editor-scroll');
crepe.editor.use(blockRangePlugin({ scroller, ignore: ['.document-header'] })).use(blockEdgePlugin).use(calloutPlugins());
```

规矩：这里的代码只能引用 `@milkdown/*`、`prosemirror-*`、`katex` 和别的 `@blog/*` 包，不能引用 `src/retainnote`。

测试在 `test/`：`node --experimental-strip-types --test packages/editor-kit/test/*.test.ts`（仓库根目录的 `npm test` 会一起跑）；浏览器里的在 `tests/e2e/`（`formula*.spec.ts`、`block-*.spec.ts`、`blocks.spec.ts`、`columns.spec.ts`、`heading-fold.spec.ts`、`cjk-spacing.spec.ts`……）。
