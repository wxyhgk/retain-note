# @blog/answer-text

AI 的一条回答，字面上怎么读：AI 面板（浏览器）和服务器（把回答一块一块放出去、事先画成 HTML）用同一份。只认字，不认 DOM、React、浏览器里的东西，Node 和浏览器都能直接 import。服务器那边的计划见 [docs/backend-render.md](../../docs/backend-render.md)。

| 文件 | 内容 |
|---|---|
| `rules.ts` | 改回答文字的规则表 `RULES`：按顺序，每条有 `id`、`version`、`description`、用在哪（`scopes`：`stream` 服务器放出的每一块、`display` 面板画的每一块、`fold` 折叠时）、一个例子和 `apply(block, ctx) => block`；`applyRules(block, ctx, scope)`；`RULES_VERSION`（随规则的 id、版本、顺序变）。客套话的判断 `isOpeningPleasantry`、`isClosingPleasantry` 也在这里，`fold.ts` 用它 |
| `stream-blocks.ts` | `splitStream(已经收到的字, { final, codeLines, mathLines })` → `{ complete, pending, open }`：哪些块可以放出去了（一行写完了；代码块、`$$` 公式关上了；长代码块一行一行放，标 `inCode`），剩下的是 `pending`。稳定：字多了以后，前面放出去的块一个不变。`streamSplitter()` 是按收到的片段喂给它的写法 |
| `display-blocks.ts` | `displayBlocks(markdown, items)`：面板把一条回答画成哪些块（每个顶层块；`items` 时列表的每一项一块），每块画的内容（`display` 的规则：项目自己的序号、链接定义接在后面）和原文；`displayBlockReader(items)`：回答一边来一边切时用，结果和 `displayBlocks` 一样，但只重新解析末尾；`blockClass` 是它的 class（`ai-block is-heading`……）；`withOriginals`：折叠后的块对上原文和 `data-fold-key` |
| `fold.ts`、`fold-model.ts` | 回答折叠（照 TextFold，Apache-2.0，见 THIRD_PARTY_NOTICES.md）：五个层级 `fold`、`cutAnswer`、`render`、`ruleLadder`、`worthFolding`；问便宜的模型的提示词和读回来的检查 |
| `sentences.ts` | 断句（公式、代码、链接里不断；中文句号不要空格）、去掉 Markdown 记号的 `plain`、中文字符的范围：`fold.ts` 和 `rules.ts` 共用 |
| `paths.ts` | 回答里的代码是不是一个文件的路径（`looksLikePath`），路径后面的行号怎么读（`parseFileRef`） |
| `references.ts` | 回答里指向别处的东西：博客文章（`pageAt`、`pageOfCode`、《标题》的 `TITLE_MARKS`）、这台电脑上的图片（`pictureSource`、`pictureUrl`、宽度 `widthAfter`）、链接去哪（`linkKind`）、引用笔记行的写法（`refWords`、`chipTitle`）、表格里长格子（`isLongCell`）。引用本身在 `@blog/document/note-citations.ts`（`citationsInText`） |
| `hash.ts` | `hashText`：一段字的短 hash（FNV-1a 加长度） |
| `cjk-links.ts`、`cjk-autolink.ts` | 回答里直接写的网址停在中文前面：到中文标点、到粘着下一个网址的汉字就断开（`remarkCjkLinks`、`cutAddress`），`**https://a.com**打开` 不带 `**`（`remarkCjkAutolinkBoundary`，改 remark-gfm 的分词）；`answerLinkSyntax` 接在 `articleSyntax` 后面，面板和服务器都用。照 Kettu（AGPL-3.0）和 micromark-extension-gfm-autolink-literal（MIT） |
| `inline-svg.ts` | AI 直接写的 `<svg>…</svg>`（原样的 HTML 会被丢掉）在读之前改成 ```` ```svg ```` 代码块（`fenceInlineSvg`；边收边改用 `fenceInlineSvgIncremental`） |
| `rendered-answers.ts` | `finishedAnswers` 返回已结束轮次的回答 ID，`answerHtmlVersion` 计算预渲染 HTML 的版本 |

规矩：

- 只能引用 `@blog/markdown`（解析：`articleParser`）、`@blog/document`、`@blog/i18n`；不能引用 `src/`、React、DOM。
- 改了一条规则对任何文字的结果：它的 `version` 加一（`RULES_VERSION` 跟着变，服务器事先画好的 HTML 就会重画）。加、删、挪规则也一样会变。
- 前台看到的「全文」是 AI 的原话：`stream` 只放不改意思的规则（换行）；客套话只在折叠时去掉（`fold`）。要在全文里也去掉，把 `stream` 加进它的 `scopes`，那是产品上的改动。

测试：`node --experimental-strip-types --test packages/answer-text/test/*.test.ts`（仓库根目录的 `npm test` 会一起跑）。
