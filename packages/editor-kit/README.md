# @blog/editor-kit

Studio 里 Milkdown 编辑器的部件里，**不认识 Studio 的那些**：不调后端、不碰打开的文章、不引用 `src/studio`。文章编辑器和 AI 面板的输入框都用这一份，所以公式在两处一样好打，同样的 Markdown 在两处读出来一样。

| 文件 | 内容 |
|---|---|
| `math/inline-math.ts` | 行内公式：`$…$` 在原处显示源码、上面浮着渲染结果，离开就画成公式；`formulaTakesEnter` 说回车该不该归公式。这个文件只把下面 `math/inline/` 的几块接进编辑器，别的文件要用的名字都从这里导出 |

| `math/inline/` | 行内公式的各块：`state.ts`（插件状态、两种 mark 的名字）、`schema.ts`（两种 mark）、`source.ts`（从文字里读出公式：哪些 `$` 算数、光标所在的公式）、`typing.ts`（打字时怎么办，只算计划不碰视图）、`keys.ts`（输入和按键）、`paste.ts`（粘贴的文字里的公式）、`edits.ts`（画成公式、展开成源码这些步骤）、`preview.ts`（展开时的源码样式和浮着的预览）、`view.ts`（画好的公式）、`completion.ts`（命令补全的接线） |
| `math/backslashes.ts` | `backslashesBefore`：某处前面有几个反斜杠（奇数个就是转义）。公式代码里数反斜杠都用它 |
| `math/display-math.ts` | 行间公式：画在原处，点开在弹窗里改 |
| `math/formula-typing.ts` | 边打边画：画不出来时留着上一次画好的，停手一秒才报错 |
| `math/formula-marks.ts` | 正在写的公式像 MathLive 那样画：光标画在公式里、光标所在的一层有浅底、空位是虚线方框（只给画用的 LaTeX 加 `\htmlClass{pm-math-…}`，源码不动） |
| `math/latex-assist.ts`、`math/latex-completion-menu.ts` | 命令补全（`\fr` → `\frac{}{}`）和括号自动配对 |
| `math/equation-numbers.ts` | 作者写的 `\tag{…}` 编号 |
| `math/math-brackets.ts` | `\(…\)`、`\[…\]` 写法也当公式（用 `@blog/math` 的 remark 插件） |
| `math/formula-block.ts` | 哪些代码块算公式（`$$` 块、```math） |
| `math/source-popup.ts` | 行间公式的源码弹窗 |
| `math/math.css` | 上面这些的样式。在编辑器外面那个元素上加 `math-editor` 类才生效；用网站的颜色变量 |
| `syntax.ts` | 文章的 Markdown 语法给编辑器用（和 `@blog/markdown/syntax.mjs` 一致）：`syntaxPlugins`（`\(…\)` 公式、中文标点旁的 `**粗体**`、`<sub>` `<mark>` 这类行内标记）、`tableBreaksRemark`（表格单元格里的 `<br>`，最后加）、`setArticleSyntax(ctx)`（GFM 选项）。每个编辑器都用它，不要自己再拼一份 |
| `inline-marks.ts` | 高亮、下划线、上标、下标、按键：写成 HTML 标签的行内标记，它们的快捷键和选中文字工具栏上的按钮（`buildToolbarMarks`） |
| `key-hint.ts` | `keyHint`：快捷键写成菜单里显示的样子（Mac 上 `⇧⌘↑`，别处 `Ctrl+Shift+↑`） |
| `near-screen.ts` | 长文章只画屏幕附近的公式、引用这类块 |
| `changed-range.ts` | 一次编辑改了文档的哪一段，块只在改动附近重画 |
| `blocks/block-range.ts` | 整块选中（`BlockRangeSelection`）：从页边、空白处、块柄选的块；指着的是哪一块（`selectableBlock`，列表项和引用整个算）；整块选中时的按键（`blockRangeKey`：Esc、回车回到文字里） |
| `blocks/block-keys.ts` | 块的键盘操作（按键绑定在 Studio 的 `block-key-plugins.ts`）：上下移动、复制一份、⇧↑ 扩到整块、⌘A、`[ ]` 变待办、`[文字](地址)` 变链接、列表开头 ⌫ 出列表、点最后一块下面接着写 |
| `blocks/paragraph-breaks.ts` | 段落里的换行字符拆成段落（`softBreakTransaction`、`paragraphBreakPlugin`），只看改动附近 |
| `blocks/table-actions.ts` | 表格块菜单里对整张表的操作：行列互换、列宽平均分 |
| `blocks/cjk-spacing.ts` | 中英文之间加空格（`spaceOutCjk`），代码和公式不动 |

这些块的样式（`.pm-block-range` 等）和拖动、块柄、块菜单还在 Studio 里（`src/studio/editor/`、`studio-page.css`）：它们写死了外壳的 `.editor-scroll` 和节点名。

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
```

规矩：这里的代码只能引用 `@milkdown/*`、`katex` 和别的 `@blog/*` 包，不能引用 `src/studio`。

测试在 `test/`：`node --experimental-strip-types --test packages/editor-kit/test/*.test.ts`（仓库根目录的 `npm test` 会一起跑）；浏览器里的在 `tests/e2e/`（`formula*.spec.ts`、`block-*.spec.ts`、`cjk-spacing.spec.ts`……）。
