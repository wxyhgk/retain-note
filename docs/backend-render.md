# AI 回答交给服务器处理和画（第一阶段）

AI 面板现在拿到的是模型的原话，切块、整理、控速、画都在浏览器里做（`src/retainnote/ai/ai-streamdown.tsx`，Streamdown）。第一阶段把能挪的挪到服务器：前台照旧能自己画，服务器给的东西对不上就不用。打开对话先展示原文快照，再按需取服务器已经画好的 HTML。

这份文档是服务器那边要照着做的约定：改字的规则（已经抽成共用的包 `@blog/answer-text`）、服务器画好的 HTML 长什么样（哪些地方留占位、前台接手）、要过滤什么、版本怎么算，和还没定的事。

## 1. 计划

1. **原文照存**：模型给的字原样存在对话里（现在 `chats/<对话>/` 的 item `text` 就是原文），以后规则改了还能重算。
2. **只放完整的块**：服务器边收边用 `splitStream`（`packages/answer-text/stream-blocks.ts`）切：一行写完了才放；代码块、`$$` 公式关上了才放（很长的代码块超过 12 行后一行一行放，标 `inCode`）；没写完的留在 `pending`。切法是稳定的：字多了以后，前面放出去的块一个不变，所以服务器放出去的东西不用收回。
3. **对每块用规则**：`applyRules(block, ctx, 'stream')`（`packages/answer-text/rules.ts`）。现在 `stream` 里只有换行一条：全文照原样，不改意思。
4. **控速**：按块往外放，默认大约每秒 40 个汉字（一个英文词算一个字）；积压超过阈值（比如 800 字）就一次放几块追上去。前台的 `paced-text.ts`（一次来了 512 字以上就每 24 ms 放一段）先留着，服务器控了速以后它基本不会再起作用。
5. **事件**：照现在的 `append` / `item` 事件发，`text` 是放出去的块拼起来的。
6. **写完的回答画成 HTML、存起来**：一条回答结束后后台预热 HTML；打开旧对话时，前端可通过 `GET /api/retainnote/conversations/:id/rendered-answers` 按需取 HTML。请求可重复带 `item=<回答 item id>`，最多 16 条，总 HTML 最多 4 MiB；不带 `item` 时返回最近 8 条已完成回答。返回 `{ answers: [{ id, html, htmlVersion }] }`。原有 `all` 事件不等待渲染，首屏可先显示原文。
7. **对不上就自己画**：前台按原文算出期望的 `htmlVersion`（画法版本 + `RULES_VERSION` + 原文 hash），与服务器结果不一致时忽略 HTML，继续用 Streamdown 画原文。接口只接受已完成回答 item，未完成回答、包过大、缓存未命中或接口暂时不可用时，原文渲染照常工作。

只画「全文」。折叠后的层级（关键句、简述……）还是前台用 Streamdown 画（折叠时的字很少，画得快）。

## 2. 改字的规则

都在 `packages/answer-text/rules.ts` 的 `RULES` 里，按顺序用。每条有 `id`、`version`、`description`、用在哪（`scopes`）、一个例子和一个纯函数 `apply(block, ctx) => block`。`RULES_VERSION` 由所有规则的 id 和版本算出来，改了任何一条就变。

`scopes`：`stream` 是服务器放出去的每一块；`display` 是面板把回答画成一块一块时（`display-blocks.ts`）；`fold` 是折叠时（`fold.ts`）。

| id | 用在哪 | 做什么 | 例子：前 → 后 |
|---|---|---|---|
| `line-endings` | stream、fold | `\r\n` 换成 `\n` | `第一行\r\n第二行\r\n` → `第一行\n第二行\n` |
| `pleasantry-opening` | fold | 回答最前面两块正文里**整句**的客套话去掉；整块都是客套话就整块去掉。保留引用的 `>` 和列表的 `- `；切掉的句子里没关上的 `**`、`~~` 在后面补开 | `好的！当然可以。缓存的键少了语言。` → `缓存的键少了语言。`；`好的！下面是三种做法：` → （整块去掉） |
| `pleasantry-closing` | fold | 回答最后两块正文里整句的客套话去掉 | `改好了，测试都过了。希望对你有帮助！` → `改好了，测试都过了。`；`Fixed. Hope this helps!` → `Fixed.` |
| `ordered-item-number` | display | 有序列表的一项单独画成一块时，写上它自己的序号 | `1. 再跑一遍测试`（第二项）→ `2. 再跑一遍测试` |
| `link-definitions` | display | 回答里的链接定义接在每一块后面，一块单独画时引用式链接也认得 | `见 [文档][d]。` → `见 [文档][d]。\n\n[d]: https://…` |

客套话判断使用 `isOpeningPleasantry`、`isClosingPleasantry`，断句规则见 `sentences.ts`。两条规则的作用域均为 `fold`，详见第 6 节。

### 包里还有什么

| 文件 | 给服务器用的 |
|---|---|
| `stream-blocks.ts` | `splitStream(text, { final, codeLines, mathLines })` → `{ complete, pending, open }`；`streamSplitter()`：`push(片段)` 返回新放出的块，`end()` 返回剩下的 |
| `display-blocks.ts` | `displayBlocks(markdown, items)`：面板画的块（每个顶层块，列表每一项一块），每块的 `content`（画的）和 `source`（原文，放进 `data-markdown`）；`blockClass`；`withOriginals`（块对上 `data-fold-key`） |
| `fold.ts`、`fold-model.ts` | 折叠：`cutAnswer`、`ruleLadder`、`render`（第 1 级的 `originals` 就是每块的 key） |
| `paths.ts` | `looksLikePath`：行内代码是不是文件路径；`parseFileRef` |
| `references.ts` | `pageAt`、`pageOfCode`、`TITLE_MARKS`（文章）；`pictureSource`、`widthAfter`、`pictureWords`（图片）；`linkKind`（链接去哪）；`refWords`、`chipTitle`（引用笔记的行）；`isLongCell` |

引用笔记的行怎么认在 `@blog/document/note-citations.ts`（`citationsInText`），本来就是共用的。

### 不是改字、而是解析或画的时候顺带做的（没有搬，服务器用同样的解析器和插件就有）

- `\(…\)`、`\[…\]` 读成公式，`$$x$$`、`$$\begin{aligned}…\end{aligned}$$` 这种贴着写的块公式：`@blog/math/plugins/remark-math-brackets.mjs`，在 `articleSyntax` 里，解析时认，不改字。
- GFM、中文强调（`remarkCjkEmphasis`）、表格格子里的 `<br>`（`remarkTableBreaks`）、`$…$` 公式（`remarkMath`）：`@blog/markdown/syntax.mjs` 的 `articleSyntax`。
- 没关上的 `**`、`` ` ``、`[`、链接在写的时候先当关上画：Streamdown 的 remend（`parseIncompleteMarkdown`，只在流式时；`katex: false`，`$$` 不补）。服务器只放完整的块，写完的回答不需要它。
- 模型写的原始 HTML 丢掉：`remarkDropHtml`（mdast 上）。
- 代码块的 `meta`（```` ```widget title="…" height=300 ````）：Streamdown 的 `codeMeta` remark 插件。
- 链接、图片、行内代码路径、文章、引用、长格子：在 hast 上（`rehypeAnswer`），判断用的函数已经在包里。
- 链接地址：Streamdown 的 `defaultUrlTransform`（去掉 `javascript:` 这类）。
- `[quiet]` 开头的回答（定时任务没东西可说）：`@blog/agents/quiet.mjs` 的 `splitQuiet`，整条显示成一行灰字，点开才是去掉标记后的话。
- 折叠时句子切断后补 `**`、`~~`、`` ` ``（`sentences.ts` 的 `balance`、`reopen`）：折叠的一部分。

## 3. 服务器画的 HTML：占位元素

### 整条回答

今天：Streamdown 的根 `<div class="ai-message …" data-host="" data-pages="<key>">`，里面每块一个 `.ai-block`。外面是 `<div class="ai-answer" data-item="<item id>">`（React 画，不归服务器）。

服务器给 `.ai-message` 里面的内容：

```html
<div class="ai-message" data-rn-answer data-rn-html-version="r1.rules-xxxx.hash">
  …每块…
</div>
```

前台把它放进 `.ai-answer`，然后按下面每种占位接手。所有点击（文章、引用、文件、图片、代码的复制、公式的复制）今天都是在对话的根上**委托**的事件（`PagePeek`、`CitePeek`、`FileView`、`Transcript` 的 `.ai-copy`、`PictureViewer`、`FormulaCopy`），只要 DOM 和属性一样就直接能用，不用接手。

### 每一块的外壳（折叠、拖块、复制都靠它）

今天（`AnswerBlock`）：

```html
<div class="ai-block is-heading" data-markdown="## 结果" data-fold-key="h0">
  <button type="button" class="ai-block-handle" draggable="true" title="点开：复制、插入到页面；拖到页面里" aria-label="这一块的菜单" aria-haspopup="menu" aria-expanded="false"></button>
  <span class="ai-block-anchor" aria-hidden="true"></span>
  <h2>结果</h2>
</div>
```

- class：`ai-block`，标题加 `is-heading`，分割线加 `is-rule`，列表的一项加 `is-item`，列表最后一项再加 `is-last-item`（`blockClass`）。
- 怎么切块：`displayBlocks(text, true)`：每个顶层块一块，列表的每一项一块（每项画成只有一项的列表，有序列表写上自己的序号，`<ol start="3">`）。
- `data-markdown`：这块的原文（`source`），拖、复制、插入到页面、选中复制都用它。
- `data-fold-key`：这块是回答的哪部分。服务器算法和前台一样：`render(cutAnswer(text), ruleLadder(cut), 1).originals`，再 `withOriginals(blocks, originals)` 按第一行对上。key 的写法：
  - `h<i>`：标题，`i` 是它在 `cutAnswer(text).blocks` 里的位置（链接定义也占位置）；
  - `u<n>`：段落、引用、列表顶层的一项，`n` 是它在 `cut.units` 里的编号（按阅读顺序，嵌套的项也编号，但不单独成块）；
  - `b<i>`：其余的块（代码、表格、公式、插件的块、分割线），`i` 同 `h`。
  - 今天前台只在回答值得折叠时（`worthFolding`）才有 key；服务器每条都给也没关系。

服务器给：

```html
<div class="ai-block is-item" data-rn-block-index="2" data-markdown="1. 跑测试" data-fold-key="u1">
  <button type="button" class="ai-block-handle" data-rn-handle draggable="true" title="…" aria-label="这一块的菜单" aria-haspopup="menu"></button>
  <ol start="2"><li>跑测试</li></ol>
</div>
```

接手：拖（`dragstart` 写 `RETAINNOTE_MARKDOWN_DRAG_TYPE` 和 `text/plain`）、点开菜单（复制、插入到页面）、选中整块（`is-picked`）。今天是每块一个 React 组件；接手时改成在 `.ai-message` 上委托这些事件，菜单整条回答共用一个。`ai-block-anchor` 不用服务器给（菜单的定位点，前台需要时自己放）。

### 各种元素

| 元素 | 今天前台画的（DOM、class） | 要的数据 | 服务器给的 | 前台接手什么 |
|---|---|---|---|---|
| 段落、标题、列表、引用、分割线、粗体斜体删除线、上下标、换行 | 原样的标签，没有 class（`PLAIN_TAGS`：Streamdown 自己的样子都去掉了） | 无 | 一样的标签 | 无 |
| 任务列表 | `<li><input type="checkbox" disabled> …` | 无 | 一样 | 无 |
| 脚注 | GFM 的 `<sup><a href="#user-content-fn-1" id="user-content-fnref-1">` 和 `<section data-footnotes class="footnotes">` | 无 | 一样（`id` 带 `user-content-` 前缀） | 无 |
| 代码块（回答里） | `<div class="ai-code is-headed" data-language="py"><div class="ai-code-head"><span class="ai-code-language">py</span><button class="ai-copy" data-copy="源码" title="复制代码" aria-label="复制代码">svg<span class="ai-copy-words">复制</span></button></div><pre><code class="language-py">…</code></pre></div>`；上色是 Lezer 的 `tok-*` class（`code-highlight.ts`，CodeMirror 的语言包，第一次用到才加载）；没写语言时显示「代码」 | 语言、源码 | 同样的 DOM，加 `data-rn-block="code" data-rn-lang="py"`；服务器能上色就直接给 `<span class="tok-keyword">…`（`@lezer/highlight` 的 `classHighlighter` 和 `@codemirror/language-data` 在 Node 里也能用），不能就给纯文字加 `data-rn-highlight="none"` | 复制：`.ai-copy[data-copy]` 已经是委托的，不用接手；`data-rn-highlight="none"` 的前台再上色 |
| 插件的块 | `drawsLanguage(语言)` 为真的代码块：`<div class="ai-preview" data-source="```energy height=300\n…\n```">插件画的元素</div>`；写到一半（流式、还没关上）是 `<div class="ai-preview ai-preview-pending" style="min-height:…">正在写 energy…</div>`；画完以后插件的 `observe(root)` 再画 3D、frame（`Transcript` 的 `observePluginBlocks`） | 语言、源码、fence 后面的选项（`meta`）；哪些语言归插件 | `<div class="ai-preview" data-rn-block="plugin" data-rn-lang="energy" data-rn-meta="height=300" data-source="…"><pre data-rn-fallback><code class="language-energy">源码</code></pre></div>`；`meta` 里有 `height` 时给 `style="min-height:…px"`（最多 600），免得接手时跳 | 前台对每个 `[data-rn-block="plugin"]` 调 `codeBlockPreview(lang, code, meta)`，换掉 fallback，再照旧 `observePluginBlocks`。现在的插件：`energy`（能量图）、分子（`smiles`、`sdf`、`mol`、`xyz`、`gjf`、`com`、`cube`，和 `-2d`、`-3d` 的写法：`@blog/science/parsers/molecule-block.ts`）、`widget`（交互模块，`figure.note-widget`，按它在回答里的序号记状态，顺序不能变）、`bookmark`、`compare`、小程序登记的块（`app.json` 的 `blocks[].fence`）。服务器不知道哪些语言归插件时，把每个代码块都当普通代码给，前台见 `drawsLanguage(lang)` 为真就升级（会先闪一下代码，见第 6 节） |
| 公式（行内） | `<span class="ai-math" data-tex="E=mc^2">KaTeX 的 HTML 和 MathML</span>`；画不出时显示 TeX 原文并在 `title` 里给出错误 | TeX 和回答所属轮次的宏（第 6 节） | 调用 `@blog/math/render.ts` 的 `renderMathHtml(tex, false, undefined, { mathml: true, macros })`，加 `data-rn-macros="<宏的 hash>"` | `FormulaCopy` 委托读取 `data-tex`。宏的 hash 和该回答应使用的宏不同时，前台用该回答的宏重画这个公式 |
| 公式（块） | `<div class="ai-math-display" data-tex="…">…</div>`（替掉 `<pre>`） | 同上 | 同上，`display` 为真 | 同上 |
| 表格 | `<div class="ai-table"><div class="ai-table-scroll"><table>…</table></div><button class="ai-table-copy" aria-label="复制表格">（Radix 的菜单：复制为 Markdown / CSV / TSV）</button></div>`；超过 24 个字的格子加 `class="is-long"` | 无（复制时从 DOM 读：`tableRows`、`cellText`，公式用 TeX） | `<div class="ai-table" data-rn-block="table"><div class="ai-table-scroll"><table>…<td class="is-long">…</td>…</table></div></div>`，不给按钮 | 前台给每个 `[data-rn-block="table"]` 加上复制按钮和菜单 |
| 引用笔记的行 | `[cache-notes#L3-L9]` 变成 `<span class="ai-cites" data-source="原文"><a class="ai-cite" data-cite="slug" data-from="3" data-to="9" tabindex="0" role="link" aria-label="《标题》第 3–9 行"><span class="ai-cite-title">短标题</span><span class="ai-cite-lines">L3–9</span></a></span>`；没有这篇或没有这几行：`<span class="ai-cite-unknown" title="原因">原文</span>`。画完以后 `checkCited` 去问这几行在不在，不在就换成 `ai-cite-unknown` | 文章列表（slug、标题）；那几行在不在 | 同样的 DOM，用服务器自己的文章列表（`citationsInText`、`refWords`、`chipTitle`），加 `data-rn-cite` | 前台照旧对每个 `a.ai-cite` 跑一次 `checkCited`（有缓存）：文章在 HTML 画好之后改了也对。预览和跳转：`CitePeek` 委托，不用接手 |
| 文章链接 | 链接、`index.md` 的路径、行内代码里的 `/blog/slug/`：`<a class="ai-page-link" data-page="slug" tabindex="0" role="link"><span class="ai-page-icon" aria-hidden="true">图标</span><span class="ai-page-title">标题</span></a>`；正文里的《标题》：只把标题包成 `ai-page-link`（没有图标），书名号留在外面 | 文章列表（slug、标题、图标） | 同样，用服务器的文章列表（`pageAt`、`pageOfCode`、`TITLE_MARKS`），加 `data-rn-page` | 前台检查 `data-page` 还在不在（删了的换回文字）；预览和打开：`PagePeek` 委托 |
| 文件路径 | 行内代码像路径（`looksLikePath`）：`<code class="ai-file-ref" data-file-path="src/a.ts:12" role="link" tabindex="0">`；链到本机文件的链接：`<a data-target="原地址" data-file-path="解码后的路径" class="ai-file-ref" role="link" tabindex="0">`（没有 `href`） | 无 | 一样（`looksLikePath`、`linkKind`） | 无：`FileView` 委托 |
| 链接 | 网上的：`<a href target="_blank" rel="noopener noreferrer">`；`#…`：原样；其他：去掉 `href`，留 `data-target`（可能是文章或文件） | 无 | 一样（`linkKind`） | 无 |
| 图片 | 网上的原样；本机的：`<img src="/api/retainnote/conversations/picture?path=…">`；别的 scheme（`data:`、`javascript:`）：换成 `[alt]` 文字；后面的 `{width=60%}`：`style="width: 60%"`（数字是 px）；点了打开 `PictureViewer`（委托在 `.ai-message img`） | 无 | 一样（`pictureSource`、`pictureWords`、`widthAfter`），加 `loading="lazy"` | 无 |
| 写着的光标、淡入 | 流式时 Streamdown 的 `caret`、`fadeIn` | — | 不给（只画写完的回答） | — |
| 选中后的「复制、引用、问问」 | `Transcript` 在选区上弹出；把选中的变回 Markdown（`markdownOfSelection`）靠 `.ai-block[data-markdown]`、`.ai-math[data-tex]`、`.ai-math-display[data-tex]`、`.ai-preview[data-source]`、`.ai-cites[data-source]` | 这些属性 | 上面都给了 | 无 |
| 回答折叠 | 全文时：点某块（按 `data-fold-key`）原地展开；其他层级是另画的字 | `data-fold-key` | 给 | 层级条照旧是 React；换到别的层级时不用服务器的 HTML |
| ⌘F 找对话 | 在 DOM 的字里找，折掉的部分用 `cutAnswer` 定位 | 无 | — | 无 |

### 只给这些

- 服务器只画 AI 的回答（`kind: 'message'`）。作者的话、工具的输出、思考、压缩的摘要、问问还是前台画（它们用 `blocks: false`，代码块是另一种样子：`<div class="ai-code"><pre>…</pre><button class="ai-copy">`）。
- `[quiet]` 的回答画去掉标记后的话；外面那行灰字是 React 的。

## 4. 过滤（服务器必须做）

回答的字来自模型，服务器的 HTML 会直接放进页面，所以画完以后再用**白名单**过滤一遍（比如 `hast-util-sanitize` 配一份 schema；`@blog/markdown/plugins/article-html-policy.mjs` 是给作者自己写的文章用的黑名单，不够）。

- 标签：`div span p br hr h1–h6 ul ol li blockquote strong em del s sup sub code pre a img table thead tbody tr th td section input button`；KaTeX 的 `span` 和 `svg path line`；MathML：`math semantics annotation mrow mi mo mn ms mtext mspace msup msub msubsup mfrac msqrt mroot mstyle mpadded mphantom menclose mover munder munderover mtable mtr mtd mmultiscripts mprescripts none`。
- 不许：`script style iframe frame object embed form textarea select link meta base`，所有 `on*` 属性，`srcset`，`formaction`。
- 属性：`class`；`style` 只在 KaTeX 的输出里、`img` 的 `width`、插件占位的 `min-height`；`data-*` 只许这些：`data-markdown data-fold-key data-tex data-source data-copy data-language data-cite data-from data-to data-page data-target data-file-path data-footnotes data-rn-*`；`href`、`src`、`alt`、`title`、`aria-*`、`role`（只 `link`）、`tabindex`（只 `0`）、`target`（只 `_blank`，同时必须 `rel="noopener noreferrer"`）、`start`（`ol`）、`align`（表格）、`id`（只许 `user-content-` 开头）、`type`/`disabled`/`checked`（只 `input type="checkbox"`）、`draggable`（只块的把手）、`loading`。
- `button` 只许服务器自己的两种：`.ai-copy`、`.ai-block-handle`。
- 地址：`a[href]` 只许 `http:`、`https:` 和 `#…`；`img[src]` 只许 `http:`、`https:` 和 `/api/retainnote/conversations/picture?path=`；其他一律去掉（图片换成 `[alt]`）。KaTeX 的 `\href` 照 `katex-options.mjs` 只信 `#…`。
- 属性值都要转义；`data-markdown`、`data-source`、`data-copy` 是原文，可能很长，照样转义。

## 5. 版本

```
htmlVersion = <画法的版本>.<RULES_VERSION>.<hashText(原文)>
```

- 画法的版本：服务器的渲染器和前台约定的一个数，DOM、class、占位的写法改了就加一。前台在 `ai-streamdown.tsx` 旁边放同一个常数。
- `RULES_VERSION`：`@blog/answer-text/rules.ts` 导出的（现在是 `rules-` 加规则签名的 hash），前后台用同一个包，同一次构建一定相同。
- `hashText`：`@blog/answer-text/hash.ts`（FNV-1a 加长度），对存着的原文算。
- `htmlVersion` 沿用上面的格式。服务端缓存还需按宏摘要区分，同一回答的宏改变时重新渲染。前台对照公式节点的 `data-rn-macros`，摘要有差异时局部重画。文章和引用由前台接手时重新检查（第 3 节）。

## 6. 全文与公式约定

1. **「全文」保留模型写出的客套话。** 只在折叠时清理，原文、全文 HTML 和复制所用正文均保留这些句子。流式输出可以按原计划放出完整块，无须为了识别结尾客套话延迟发送。
2. **公式采用该轮用户消息所附文章的宏。** 用开启这一轮的用户消息的 `context.articleSlug` 定位文章，取其已保存的 `macros`，通过 `macrosFor` 与全站宏合并，同名宏以文章定义为准。插话和多篇 `@` 引用不改变来源。没有可确认的轮次文章、文章已删除或读取失败时，只用全站宏。宏按文章当前保存的定义解析，定义更新后缓存随宏摘要失效。

流式、服务端预渲染和前台回退使用同一份回答宏。前台比较的摘要也来自该轮文章，因此浏览者切换当前页面或从另一台配对设备打开同一对话时，公式含义一致。验证时用两篇对同一宏有不同定义的文章，检查跨文章查看保持一致，以及修改来源文章的宏后确实重画。

## 7. 前台：已经接上的

2026-12-03 起前台用服务器画好的回答（`src/retainnote/ai/panel/rendered-answers.ts`、`ServerAnswer.tsx`）。

- **什么时候要**：对话的字到了（`all` 之后）才要，从不等它：先照旧用 Streamdown 画，HTML 来了再换上。第一次打开不带 `item`（最近 8 条）；之后、以及更早的回答滚到屏幕附近时（react-virtuoso 只画屏幕附近的行），按 id 要，一次最多 16 条，一个对话同时只发一个请求。只要已经结束的轮里的回答（和服务器的 `completedMessageIds` 同一条规则：`finishedAnswers`）；正在写的、这一次在页面上写完的（写完时不换，下次画这一行时才要）都不要。
- **对不对得上**：前台按原文算 `r1.${RULES_VERSION}.${hashText(text)}`，`htmlVersion` 和根上的 `data-rn-html-version` 都要等于它，根必须是唯一一个 `div.ai-message[data-rn-answer]`；不然不用，也不为同一个版本再要。请求失败（连不上、503、409）就 30 秒内不再要这个对话的，回答照旧 Streamdown 画。没给的（4 MiB 截断）单独再要一次。
- **存多少**：按对话存在页面内存里（最近用的 12 个对话、共 1600 万字以内），再打开这个对话直接用，不再请求。
- **什么时候换**：只换「全文」：折叠到别的层级时还是前台画，回到全文立刻用存着的。HTML 来时作者正选着这条回答里的字、开着它的块菜单，或者它里面插件画的块已经在屏幕上超过 2 秒（交互模块、3D 分子有自己的状态），就先不换，等下次画这一行。
- **接手了什么**：
  - 块的把手：拖（`dragstart` 写 `RETAINNOTE_MARKDOWN_DRAG_TYPE` 和 `text/plain`）、点开选中整块（`is-picked`）和菜单（复制、插入到页面），都在 `.ai-message` 上委托，一条回答一个菜单；菜单的定位点（`.ai-block-anchor`）打开时才放在把手后面。
  - 表格：每个 `[data-rn-block="table"]` 后面放上和前台一样的复制按钮（`TableCopy`：复制为 Markdown / CSV / TSV）。
  - 代码：`data-rn-highlight="none"` 的照前台的 Lezer `tok-*` 上色（`highlightCodeElement`），最后的换行去掉（和 Streamdown 一样）。
  - 插件的块：`[data-rn-block="plugin"]` 交给 `codeBlockPreview` 画，`min-height` 画好后去掉；这里没有插件画它（插件还没启动、单独窗口、关了）就先画成代码卡片，插件启动后再画；服务器当普通代码给、这里有插件画的语言（小程序的块）也升级成插件的块。
  - 引用笔记的行：每个 `a.ai-cite` 照旧 `checkCited`，没有这几行就换成 `ai-cite-unknown`；文章链接的文章已经删了就换回字。
  - 别的（复制代码和公式、图片、文章和引用的预览、文件、选中后的工具条、⌘F、`ai.answer.actions` 这些插槽）本来就是委托的或在 `.ai-message` 外面，不用改。
- **看起来一样**：浏览器测试里同一条回答（标题、列表套列表、三种代码、表格、引用、分割线、行内和块公式、分子、任务列表、文章链接、引用、文件路径）分别由 Streamdown 和服务器画，块的 class、`data-markdown`、文字一样，截图逐像素比较（Chromium、WebKit 都测）。
- **测试**：`tests/ai-rendered-answers.test.ts`、`tests/e2e/ai-rendered-answers.tests.ts`（`ai-rendered-answers.spec.ts`、`ai-rendered-answers-webkit.spec.ts`）。

### 给服务器的事（前台接的时候发现的）

1. 把手的 `draggable` 写出来是没有值的 `draggable`：浏览器按规则当 `auto`，按钮拖不动。前台现在自己改成 `draggable="true"`；服务器应该写 `draggable="true"`。
2. 根上的 `data-host` 被过滤掉了（schema 的 `div` 没有 `dataHost`）。前台自己画根（`data-host`、`data-rn-answer`、`data-rn-html-version`），只用里面的内容，所以不影响；第 3 节的写法和输出对不上，二选一改掉。
3. 普通代码块没有 `data-rn-meta`：前台把服务器不知道的插件语言（小程序登记的 fence）升级成插件的块时，fence 后面的选项（`height=300`）丢了。普通代码块也带上 `data-rn-meta`。
4. 代码全是 `data-rn-highlight="none"`：前台第一次遇到每种语言要加载 CodeMirror 的语言包再上色。服务器能上色就省了这一步。
5. 公式的宏：前台的 Streamdown 用的是当前打开页面的宏，不是这一轮文章的宏，也拿不到回答的宏摘要，所以没法对 `data-rn-macros`，现在直接用服务器画的公式。要前台能核对，请在每条结果里带上 `macrosHash`（或宏本身）。
6. 一批里有一条没结束就整批 409。前台的规则和服务器一样，正常不会发生，但页面和服务器对「结束」的判断差一点（刚结束、重启时被打断的轮）就整批作废、30 秒不再要。最好只跳过那几条，在结果里说一下哪些没给。
7. 从磁盘读进来的对话，最后一轮的记录没有 `endedAt`（写到一半被打断）：浏览器测试里服务器仍把这条回答算作已完成（不带 `item` 时在最近 8 条里，`?item=` 它也是 200）。如果是读进来时把这一轮记成了结束，那没问题；如果不是，和 6d31df9「被打断的回答不画」对不上，请查一下。
8. 判断「已结束」的规则前后台各写了一份（服务器 `completedMessageIds`、前台 `finishedAnswers`）。建议挪进 `@blog/answer-text` 共用。

## 8. 还没定的事

已实现的后端缓存放在项目 `.retainnote-cache/answers/`，只保留服务器生成的 HTML，不改写聊天原文；每个进程内存上限 8 MiB / 128 条，磁盘上限 64 MiB / 1024 条，单回答最多 1 MiB。淘汰使用 LRU，缓存损坏或磁盘不可用按未命中处理。旧回答按需请求时渲染，不在启动时全库预热。

1. **控速**：默认每秒 40 个汉字合适吗？积压多少开始追（800 字？），追的时候多快？英文按词还是按字符算？前台的 `paced-text.ts` 是删掉还是留作兜底？
2. **插件的块**：服务器怎么知道哪些代码块归插件（插件在浏览器里登记 `fence`）？插件在 `package.json` 里写出它的 fence、服务器读，还是服务器全当代码、前台升级（会闪一下）？能量图、widget 在博客构建里能画成静态的，要不要服务器直接画好？
3. **折叠的层级要不要也预先画**：现在只画全文。
