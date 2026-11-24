# @blog/math

笔记里的公式：博客构建和 RetainNote 都用这一份，所以同一个公式在两边画出来一样、编号一样、长了一样断行。公式在编辑器里怎么打、怎么改（行内公式、行间公式的弹窗、补全）是 `@blog/editor-kit/math/` 的事，它画公式用这里的 `renderMathHtml`。

| 文件 | 内容 |
|---|---|
| `katex-options.mjs` | 所有公式用的 KaTeX 选项 `katexOptions`；KaTeX 不认的公式再加 `lenientOptions` 画一遍（能画的画、其余标红）；`mergeMacros(网站的宏, 文章的宏)`：每次一个新对象（KaTeX 会往里写 `\gdef`） |
| `macros.mjs`、`macros.json` | 网站自己的宏（`\dd`、`\expval`……）和 `macrosFor(文章的 macros)`：网站的宏加文章自己的（后者优先）。博客构建（`markdownPlugins({ macrosFor })`）和 RetainNote（`useMacros(macrosFor(…))`）都从这里拿 |
| `equations.mjs` | 编号和引用：只用作者写的 `\tag{…}`，不自动编号；`\label` 起名，`\eqref`、`\ref` 显示它并链到公式；`numberEquations`、`prepareFormula`、`resolveReferences`、`unresolvedReferences` |
| `line-breaks.mjs` | `breakIntoLines`：太长的行间公式照书上的排法断成几行（`aligned`：按关系符一行一个，否则在 `+` `−` 处断）。源码不改，只是多画一份 |
| `flat-formulas.mjs` | KaTeX 用 `position: relative` 摆的上下标、分子分母改用 margin 摆（`.vlist-flat`）：样子不变，WebKit 里不再每个都占一层 |
| `render.ts` | `renderMathHtml(latex, display, labels?, { marks, mathml })`：RetainNote 里画一个公式（带 mhchem，出错不抛，结果里有 `error`）；`useMacros`、`currentMacros`：当前文章的宏 |
| `mathml.ts` | `formulaMathml(latex, display)`：只有 MathML 的公式（去掉 KaTeX 的 TeX 注释，TeX 放在 `alttext`），复制给 Word 用；当前文章的宏照用；KaTeX 读不了时是 null |
| `browser/fit-formulas.ts` | `keepFormulasFitted(root)`：页面里比一行宽的行间公式先换成断好的几行（`.katex-broken`），还宽就缩小到 60%，再宽才横向滚动 |
| `plugins/rehype-katex-mhchem.mjs` | 博客构建画公式的 rehype 插件：同样的选项、宏、编号；能断行的公式在后面藏一份断好的；画不出的公式、找不到的引用、重复的标签记在 `file.messages` 里（发布前检查列出来） |
| `plugins/remark-math-brackets.mjs` | `\(…\)`、`\[…\]` 写法也读成公式（`@blog/markdown/syntax.mjs` 和编辑器都用） |

规矩：

- 这里只认公式，不认文章、不认 RetainNote：只能引用 `katex`、unified 生态的几个包和 `@blog/i18n`，不能引用 `@blog/markdown`、`@blog/editor-kit`、`src/`（它们引用这里）。
- 博客和 RetainNote 画公式的选项只在 `katex-options.mjs` 一处，不要在别处另写一份 KaTeX 选项。
- 化学结构不在这里（`@blog/science`）；`\ce{…}` 是 KaTeX 的 mhchem 扩展，归公式。

样式不在这里：长公式的显示规则（`.katex-display`、断好的那份藏着）在 `@blog/ui/global.css`；`.vlist-flat`、`.katex-base-flat` 和编辑器里的公式在 `@blog/editor-kit/math/math.css`。

测试：`node --experimental-strip-types --test packages/math/test/*.test.ts`（仓库根目录的 `npm test` 会一起跑）。
