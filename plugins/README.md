# 插件

除了普通 Markdown，网站和 RetainNote 能做的事都可以写成插件：一种代码块（```job、化学块、交互模块），一个分子编辑器（RetainMol）。加一个插件就是在这里加一个文件夹，**不用改核心代码**。

内核在 `packages/kernel`，底下是 DeepSeek Harness 用的插件框架 Cordis（`@deepseek-ai/cordis`，版本锁死）。插件只通过 `@blog/kernel` 用它。

## 一个插件是什么

一个文件夹，每个运行环境一个入口，用不到的环境就不写：

| 文件 | 在哪里跑 | 做什么 |
|---|---|---|
| `build.mjs` | 博客构建（Node） | 把自己的代码块变成页面上的 HTML；发布前检查也用它 |
| `page.ts` | 博客页面（浏览器） | 让构建留下的东西动起来：卡片、弹窗、图 |
| `retainnote.ts` | RetainNote（浏览器） | 编辑器里的块、斜杠菜单、弹窗；或给别人提供服务（分子编辑器） |
| `server.mjs` | RetainNote 开发服务器（Node） | 自己的接口、跑任务 |

每个入口导出同样的三样：

```js
export const name = 'block-job';             // 名字
export const inject = ['blocks'];            // 要用的服务；都就绪了才会启动
export function apply(ctx) { … }             // 在这里注册
```

`apply` 里注册的东西（块、路由、监听、计时器）在插件卸载时会自动撤掉。自己开的资源用 `ctx.effect(() => { 开; return () => 关 })` 包起来，也会跟着撤。

## 各环境有哪些服务

| 环境 | 服务 | 用途 |
|---|---|---|
| 全部 | `ctx.on` / `ctx.emit` | 事件 |
| 构建 | `ctx.blocks.register({ name, fence, remark(node, file), rehype?(tree, file) })` | 认领一种（或几种：`fence` 可以是数组）代码块；`remark` 返回替换它的节点，什么都不返回就原样留着（页面上再画），`file.message(…)` 报给发布前检查；`rehype` 在 HTML 安全检查之后拿到整页，补上只有块自己能加的（交互模块的 `srcdoc`）；`guide` 告诉 AI 这个块怎么写（`block_guide`），`preview(node, article)` 用几句话说它画成什么（`preview_page`） |
| 构建 | `ctx.checks.register({ id, run(article) })` | 注册可信的静态发布检查。对 `article` 返回 `{ severity: 'error' | 'warning', message, line? }` 列表；`article` 有 `blogRoot`、`slug`、Markdown `source` 和已解析的 `frontmatter`。检查出错会显示为警告，不会让页面打不开。注册只在这个仓库的代码插件里执行，不读取或运行文章里的检查脚本。 |
| 页面 | `ctx.page` | `articleSlug`、`fileUrl(path)`：文章发布出去的文件地址；`views`：文章存的块的视角（article.views.json，比如分子的三维视角） |
| RetainNote | `ctx.blocks.register({ name, fence, … })` | 块在编辑器里的一切，都是可选的字段，见下面「RetainNote 里的块」 |
| RetainNote | `ctx.retainnote` | 打开的文章 `slug()`、正在显示（或马上要画）的文章 `shown()`（「在旁边打开」的那一栏画它的块时是那一篇）、某个元素所在的那一篇 `shownAt(元素)`（块靠近屏幕时才去取文件的，从自己的元素问，别用 `shown()`）、它存的块视角 `views.get()` / `views.save(key, 值)`、`article()`（`{ slug, title }`，标题是正在编辑的）、整个文件 `source()`（编辑器里的样子，没保存的也算，**含开头的 `---` 属性**）、`fileUrl(slug, path)`、`save()`；编辑器 `editor.view()`（ProseMirror）、`editor.insert(markdown)`（插成独立的块）、`editor.insertText(文字)`（插在光标所在的行里）；`upload(slug, 文件夹, 文件, { replace?, onProgress? })`（放进文章的 `img/` 或 `assets/`，回给它在文章里的路径）、`trash(slug, 路径)`（把文章里的一个文件移进回收站）、`apps.frame(小程序, 页面, 高度, link)`（在块里放一个小程序的页面，`link` 是块的状态和存图，见 `plugins/app-blocks/`）、`toast(文字, 出错? 或 { error?, action?: { label, run } })`（`action` 是提示里的一个按钮，比如「去看看」）、`notice(标题, 正文)`（Mac 的通知中心，只在 RetainNote.app 里、它的窗口都不在最前面时）、`pages.title(slug)` / `pages.open(slug)`（一页的标题、打开一页）、`showPanel(key)`；自己的接口 `api.get/post/put('/<插件>/…')` |
| RetainNote | `ctx.panels` | 右栏的页签：`register({ key, label, icon?, order?, draw(pane) })`（`icon` 是 SVG 或一个字符，有它时页签只显示图标，名字在悬停时显示），见下面「界面：面板和命令」 |
| RetainNote | `ctx.commands` | 命令：`register({ id, label, run, keys?, places? })`，可以挂快捷键、斜杠菜单、⋯ 菜单、左栏；`run(id)` 跑别人的命令 |
| RetainNote | `ctx.molecules` | 分子编辑器接缝：`register(editor)` 提供一个，`editor()` 取一个 |
| RetainNote | `ctx.recognizers` | 识别图片：`register({ id, label, prompt, toMarkdown? })` 加一种读法，图片菜单的「识别…」里列出全部；见下面「加一种识别」 |
| 全部 | `ctx.jobs`（由 `job` 插件提供） | 计算程序：`register(program)`、`get(name)`、`list()`；见「写一个计算程序」 |
| RetainNote | `ctx.sheetTabs` | 给别的块的弹窗加页签：`register('block-job', { key, label, draw(panel, detail) })` |
| RetainNote | `ctx.theme` | 改设计变量：`set({ 'editor-width': '720px' }, { scheme? })`；`tokens()` 列出全部和现在的值。见下面「改外观」 |
| RetainNote | `ctx.styles` | 加一段自己的 CSS：`add(css)` |
| RetainNote | `ctx.ui` | 界面上的位置（slot）：`add(slot, item)`、`replace(id, look)`、`hide(id)`、`text(原文, 换成)`；见下面「改装」 |
| RetainNote | 事件 `retainnote/source-changed (slug, source)` | 打开的文章变了（打字、换文章、磁盘上被改），停下 250 毫秒后通知一次；`source` 和 `ctx.retainnote.source()` 一样。要跟着正文更新就听它，不要定时去查 |
| RetainNote | 事件 `retainnote/article-showing (slug)` | 编辑器马上要画这篇文章（打开，或审阅改动时重画）：块画的时候要用的东西（文章的文件、`views`）现在换成它的 |
| RetainNote | 事件 `retainnote/article-opened (slug)` | 打开了一篇文章（换了一篇，或同一篇从磁盘重新载入） |
| RetainNote | 事件 `retainnote/files-changed (slug, paths)`、`retainnote/ready`、`retainnote/plugins-changed (names)` | 磁盘上打开的文章的文件变了；RetainNote 打开并稳定下来了；有插件装上或撤下了 |
| RetainNote | 事件 `retainnote/disk-changed (changes)` | 磁盘上任何一篇文章的文件变了（不只打开的那篇）：`[{ slug, paths }]`，比如计算块听它知道别的页面上的计算跑完了 |
| 服务器 | `ctx.routes.get/post/put('/<插件>/…', handler)` | 接口，挂在 `/api/retainnote/plugins/` 下；`handler({ params, query, json() })` 的返回值就是 JSON 回答，`created(值)` 回 201；错误的 `statusCode` 和信息会变成回答 |
| 服务器 | `ctx.server` | `projectRoot`、`blogRoot`、`settingsFile`、`privateFile(名字)`、`testing`、`files`（`articleFolder(slug)`、`inside(…)`、`writeText(…)`）、`logger`；可能有 `notify(通知)`（主动告诉作者，比如计算算完了：只在作者不在电脑前时发到他设的渠道，同一个 `key` 只发一次）、`articleTitle(slug)` |

开发服务器先做了检查（只许本机、只许本机页面；改动必须是 JSON），插件的路由不用自己再查。

## 改外观

先用设计变量，变量做不到的再写 CSS。两样都在插件卸载时撤掉，界面回到原样。

```ts
// plugins/look-compact/retainnote.ts
import type { Context } from '@blog/kernel/index.mjs';
import type {} from '@blog/kernel/retainnote.ts';

export const name = 'look-compact';
export const inject = ['theme', 'styles'];

export function apply(ctx: Context): void {
	ctx.theme.set({ 'editor-width': '720px', 'editor-font-size': '16px', 'editor-line-height': '1.6' });
	ctx.theme.set({ surface: '#161616' }, { scheme: 'dark' });   // 只在暗色模式
	ctx.styles.add('.page-head { padding-top: 24px; }');
}
```

设计变量（全部在 `packages/kernel/theme.ts` 的 `DESIGN_TOKENS`，默认值在 `packages/ui/global.css` 和 `src/retainnote/tokens.css`）：

| 类 | 名字 |
|---|---|
| 颜色 | `accent`、`accent-strong`、`on-accent`、`heading`、`text`、`text-soft`、`line`、`surface`、`surface-soft`、`surface-hover`、`code-bg`、`code-text`、`danger` |
| 字体 | `font-text`、`font-mono` |
| 版面 | `editor-width`、`editor-padding`、`editor-font-size`、`editor-line-height`、`title-size`、`sidebar-width`、`panel-width` |

- 名字写错会直接报错，列出全部名字；值里不能有 `; { } < > \` 和注释。
- `heading`、`text`、`text-soft`、`line` 写 `#rrggbb` 就行（内部存成 `r, g, b`）。
- 不写 `scheme` 就是亮色、暗色都改。
- `ctx.styles` 的 CSS 排在 RetainNote 自己的样式后面；同样的选择器不生效，就写得更具体些。
- **配色只用黑、白、灰；红色只用于删除和出错。** 改颜色时守住这一条。
- 插件自己的 CSS（面板内容等）也用这些变量，暗色模式就自动跟着变：文字 `rgb(var(--gray-dark))`、次要文字 `rgb(var(--gray))`、线 `rgb(var(--gray-light))`、底色 `var(--surface)`、浅底 `var(--surface-soft)`、悬停 `var(--surface-hover)`、强调 `var(--accent)`（上面的字用 `var(--on-accent)`）；字体 `var(--font-text)`、`var(--font-mono)`。类名加上插件名做前缀（如 `.word-count-card`），免得和别人撞。

## 界面：面板和命令

插件可以在 RetainNote 里加自己的页签和命令，不用改 RetainNote 的代码，也不用写 CSS 去挪别人的元素。

```ts
// plugins/scratch/retainnote.ts
import type { Context } from '@blog/kernel/index.mjs';
import type {} from '@blog/kernel/retainnote.ts';
import type {} from '@blog/kernel/ui.ts';

export const name = 'scratch';
export const inject = ['retainnote', 'panels', 'commands'];

export function apply(ctx: Context): void {
	// 右栏的一个页签，排在「文件 / 终端 / 资料库」后面；第一次显示时才画。
	ctx.panels.register({
		key: 'scratch',
		label: '草稿',
		draw(pane) {
			const area = document.createElement('textarea');
			pane.append(area);
			return () => area.remove();   // 页签撤下时调用（可以不写）
		},
	});
	// 一个命令：左栏一个按钮，打开上面的页签。
	ctx.commands.register({ id: 'scratch.open', label: '草稿', icon: '✎', places: ['sidebar'], run: () => ctx.retainnote.showPanel('scratch') });
	// 另一个：⌘⌥D，或斜杠菜单里的「插入今天的日期」。
	ctx.commands.register({
		id: 'scratch.today',
		label: '插入今天的日期',
		keys: 'Mod-Alt-d',
		keywords: ['date', 'riqi'],
		places: ['slash', 'page-menu'],
		run: () => ctx.retainnote.editor.insert(new Date().toISOString().slice(0, 10)),
	});
}
```

**面板**（`ctx.panels.register`）
- `key`：小写字母开头，只含字母、数字、`-`、`_`；`files`、`terminal`、`drive` 是 RetainNote 自己的。重名直接报错。
- `order`：插件页签之间的先后，小的在前；都排在 RetainNote 自己的三个后面。
- `draw(pane)`：页签第一次显示时调用一次，`pane` 是一个空的竖向 flex 容器，内容超出时整体滚动。画的时候出错，错误会显示在页签里。
- `draw` 返回的函数在页签撤下时调用：插件被关掉、被改了重新载入、被删掉。在 `draw` 里开的计时器、`ctx.on(...)` 的监听、自己建的元素，都在这里收掉（`ctx.on` 返回的就是取消函数）。
- `shown(pane)` / `hidden(pane)`（可选）：页签出现在屏幕上（第一次 `draw` 之后也会调一次）、离开屏幕（选了别的页签、右栏收起）时调用。只在看得见时才有意义的事（重算、动画）可以等到 `shown` 再做。页签撤下时不调 `hidden`，那是 `draw` 返回的函数的事。
- 上次选中的页签会记住；刷新后，等插件装好就切回它。
- 完整的例子是 `word-count/`：一个跟着正文更新的面板，加两个命令。

**命令**（`ctx.commands.register`）
- `id`：小写字母开头，只含字母、数字、`.`、`-`、`_`，建议写成 `插件.动作`。重名直接报错。
- `places`：除了快捷键，还显示在哪里。`slash` 是斜杠菜单里的「插件」组（先删掉打的 `/…`，再运行），`page-menu` 是右上角的 ⋯ 菜单，`sidebar` 是左栏「资料库」下面的按钮。
- `icon`：一段 SVG 或一个字符，用在斜杠菜单和左栏。`keywords`：斜杠菜单搜索时多认的词。
- `keys`：快捷键，写成 `Mod-Shift-d` 这样（`Mod` 在 Mac 上是 ⌘，别处是 Ctrl）。
  - 必须按着 Mod 或 Alt（F1–F12 除外），否则会占掉打字用的键。
  - RetainNote、编辑器和浏览器自己的键不能用：⌘K、⌘S、⌘J、⌘B、⌘C、⌘Z 这些，全部列在 `packages/kernel/ui.ts` 的 `RESERVED_KEYS`。两个插件用同一个键也会报错。
  - 光标在编辑器里时，编辑器自己处理的键优先。
- `run({ from })`：`from` 说明是从哪里触发的（`keys`、`slash`、`page-menu`、`sidebar`，或别的插件用 `ctx.commands.run(id)` 调的 `call`）。可以是 async；出错时右下角用红色显示「命令名：原因」，所以条件不满足时直接 `throw new Error('还没有打开文章')` 就行。

改了斜杠菜单里的命令（加、删、热替换），正文会重新画一遍，和块插件一样，没保存的输入不会丢。

## RetainNote 里的块

`ctx.blocks.register({ name, fence, … })` 在 RetainNote 里认这些字段，全都可选，用到哪个写哪个（类型是 `@blog/kernel/retainnote.ts` 的 `RetainNoteBlock`）：

| 字段 | 做什么 | 例子 |
|---|---|---|
| `milkdown` | 编辑器节点（`$fencedBlock` 加 `$view`） | `bookmark/`、`job/`、`chemistry/` |
| `menu`、`menuGroup` | 斜杠菜单里的一项或几项（`insert(view)`，打的 `/…` 已经删掉）；给了 `menuGroup: { key, label }` 就自成一组，不然放在「块」里 | `chemistry/` 是「化学」一组 |
| `blockMenu: { nodes, entries(node, pos, standard) }` | 拖动手柄（或块上 ⋯ 按钮）的菜单：这些节点类型的菜单由插件给，`standard` 是 RetainNote 本来会放的那些，想留哪个就拿过来（「复制」的 key 是 `duplicate`）；「问 AI」由 RetainNote 加在后面 | `chemistry/` |
| `drawnWhole` | 这些节点类型由自己的视图整个画出来：审阅改动时，里面一改就算整块替换 | `chemistry/` |
| `codeBlock: { languages, preview(language, content, meta), answers? }` | 块就是一个普通代码块（不是自己的节点）：代码编辑器里用什么语言高亮（CodeMirror 的 `LanguageDescription`），预览画成什么（不是自己的语言就返回 null）；`answers: false` 只管正文，AI 回答里照旧 | `widget/`、`mermaid/` |
| `observe(root)` | 盯着编辑器的页面，把预览留下的占位画出来；返回停下的函数 | `widget/`、`chemistry/` |
| `files: { extensions, icon, markdown?, sniff? }` | 文章里这些扩展名的文件归它显示：从文件栏插入、拖进正文时变成 ```扩展名 加 `@file ./路径` 的块（扩展名也是它的 fence 时），给了 `markdown(路径)` 就用它写的；文件栏里用 `icon` 标出来。给了 `sniff(开头)`，就只要开头（前 8 KB）是它的那些（别的照旧），比如同是 `.log`，只要 Gaussian 写的 | `chemistry/`（结构文件 ⬡）、`video/`（视频 ▶）、`qc/`（`sniff`） |
| `links: { label, specific?, matches(url), markdown(url), node }` | 它认得的链接（像 Notion）：单独粘贴在一行里的网址，下面弹出小菜单，列出认得它的块（`specific` 的排前面：视频先于书签），↩ 选第一个，Esc 或接着打字就保持链接；只有一个链接的一行，块菜单「转换成」里能变成它，它（`node`）也能转回链接（第一行是网址） | `video/`（B 站、YouTube）、`bookmark/`（任何网页） |
| `clipboard: { html?(node, drawn), text?(node), files?(node), adopt?(node, doc) }` | 块在剪贴板上是什么（`@blog/editor-kit/clipboard/blocks.ts`），每项都可以不给：`html` 是复制到 Word、网页这些别的软件时的样子（`drawn` 是编辑器里画出来的这一块，从里面取图；`pictureOf(drawn, 说明, 选择器)` 把 SVG、canvas 变成图片），后面总带着它的源码；`text` 是贴进表格格子时的一行字（不给就是源码第一行，行内代码）；`files` 是 `@file` 行以外它用到的文章文件（`./assets/ts.log`），复制到另一页时一起带过去；`adopt` 是贴进来时把它变成自己的（不给就原样） | `chemistry/`、`energy/`（图片、`@./assets/` 输出）、`job/`（`adopt`：换新 id）、`video/`（`files`：视频文件和封面）、`bookmark/` |

## 现有的插件

- `job/`：计算块。四个环境都有，是写块插件最完整的例子。库在 `packages/compute`。它提供 `ctx.jobs`（计算程序接缝），跑哪个程序由程序插件决定。
- `xtb/`、`crest/`：计算程序。四个环境都把自己注册进 `ctx.jobs`；加一个程序见下面「写一个计算程序」。
- `bookmark/`：网页书签（```bookmark）。四个环境都有，是一个小而完整的块插件：`bookmark.mjs` 是格式和卡片（构建和 RetainNote 共用一份 HAST），`server.mjs` 在 RetainNote 里读一次网页（DOI 问 doi.org），读到的写进文章，构建不联网。
- `word-count/`：字数统计。只有 `retainnote.ts`：右栏页签（听 `retainnote/source-changed`，只在看得见时重算）、左栏按钮、一个插入统计的命令。写界面插件可以照着它。
- `recognize/`：识别图片。只有 `retainnote.ts`：往 `ctx.recognizers` 里登记四种读法（公式、文字、表格、分子结构），是加一种识别的例子。
- `chemistry/`：化学块（```smiles、```sdf、```xyz、```cube…）。构建时只认领这些 fence、原样留着；`page.ts` 在页面上画（RDKit 画平面的，fast-mol 画三维的和 cube，用作者存的视角）；`retainnote.ts` 是编辑器里的块、弹窗（「结构」用 Structura 画平面结构、三维的交给 `ctx.molecules`；「源码」）、块菜单、「化学」斜杠菜单。解析和绘图的库在 `packages/science`，计算块也用它。
- `widget/`：交互模块（```widget）。构建时变成沙盒 iframe（`rehype` 在 HTML 安全检查之后放进页面），页面和 RetainNote 里告诉它主题、读文章的文件（`widget-host.ts`）；RetainNote 里它是普通代码块，用 `codeBlock` 预览。
- `video/`：视频（```video）。第一行是 B 站或 YouTube 的链接，构建和 RetainNote 里都是它们的播放器（沙盒 iframe）；是文章 `assets/` 里的视频文件（mp4、mov、webm…），就只在本机：RetainNote 里能放，自动截一帧做封面放进 `img/`，博客上只显示封面。视频文件不进 git（`.gitignore`）、构建也不发布（`LOCAL_ONLY_EXTENSIONS`，`packages/markdown/articles/rules.mjs`）。B 站的短链接（b23.tv）由 `server.mjs` 打开成完整链接。
- `embed/`：嵌入（```embed）。第一行是链接：网页放进沙盒 iframe（Figma、CodePen、Vimeo、Loom 换成它们的嵌入地址），音频、视频文件用浏览器的播放器；构建和 RetainNote 里一样。本机和内网的地址不嵌入（`privateHost`）：沙盒许它按自己的网站跑脚本，RetainNote 自己的页面放进去就等于 RetainNote。照 Ramet 的 `embed.ts`、`embed-url.ts`。
- `energy/`：反应能量图（```energy）。一行一个物种（名字 能量），`# 名字` 开始另一条路径。`energy.mjs` 把它画成 SVG（HAST），构建和 RetainNote 共用一份：构建时直接写进页面，页面不用脚本；RetainNote 里它是普通代码块，用 `codeBlock` 预览。是只用 `build.mjs` 加 `codeBlock` 就能做的最小的块。
- `mermaid/`：Mermaid 图（```mermaid）。画图用 `@blog/ui/mermaid-render.ts`（AI 回答也用它）。RetainNote 里是普通代码块，用 `codeBlock` 预览，`diagram-blocks.ts` 加上「只看图 / 代码和图 / 只看代码」（围栏上的 `view=`），共享页也用它；构建时只认领围栏、留着代码，`page.ts` 在页面上靠近屏幕时画。
- `qc/`：计算结果（```qc）。Gaussian、ORCA 输出的卡片和详情，解析在 `packages/compute/parsers/qc`；`files` 用 `sniff` 只认开头是这两个程序的 `.log`、`.out`。卡片和详情窗口复用计算块的零件（`@blog/compute/browser/job-view.ts`）。
- `retainmol/`：RetainMol 分子编辑器。RetainNote 里注册成 `ctx.molecules` 的一个实现，服务器上负责构建和提供它。计算块和化学块的三维结构都通过 `ctx.molecules` 用它，换一个编辑器不用改那些块。

## 加一种识别

图片菜单里只有一项「识别…」，点开列出所有登记过的读法，选一种，就用「设置 › AI 模型」里的大模型读这张图，结果放到图下面，作者逐处接受或拒绝（改之前的文章存进历史版本）。加一种读法就是登记一条，不用改 RetainNote：

```ts
export const inject = ['recognizers'];

export function apply(ctx: Context) {
	ctx.recognizers.register({
		id: 'chart.data',                 // 小写字母开头
		label: '图表 → 数据表',            // 菜单里显示的
		prompt: 'Read the data points of the chart in the picture as a Markdown table: …',  // 和图片一起给大模型的话
		toMarkdown: (answer) => answer,   // 回答怎样变成放到图下面的 Markdown；不给就原样放
	});
}
```

- `prompt` 只管说清楚读什么、写成什么格式；「只回答结果、不要解释、不要套代码块」已经由 RetainNote 统一说了，回答外面万一套了 ``` 也会去掉。
- 回答是空的（图里没有这类东西）时，RetainNote 提示作者，不改文章。
- 调哪个大模型、key 在哪里，都是「设置 › AI 模型」管的（Claude，或 OpenAI 兼容接口），插件不用管。

## 写一个新块

1. 建 `plugins/<名字>/`。
2. `build.mjs`：`ctx.blocks.register({ name, fence: '<语言>', remark, guide })`，把代码块变成 figure（用 `data` 带上页面要的东西）。`guide` 写在 `guide.mjs`：格式、参数、例子，给 AI 查，内置插件必须有（见 [`docs/ai-tools.md`](../docs/ai-tools.md) 的「给块写说明」）。
3. `page.ts`（需要的话）：找到这些 figure，画出来。
4. `retainnote.ts`：用 `$fencedBlock` 和 `$view` 做编辑器节点，`ctx.blocks.register({ name, fence, milkdown: [...], menu })`。卡片加弹窗用 `@blog/ui` 的 `openBlockSheet`。
5. `server.mjs`（需要的话）：`ctx.routes` 挂接口，RetainNote 那边用 `ctx.retainnote.api` 调。
6. 测试放在 `test/`：`*.test.ts` 跟单元测试一起跑，`*.test.mjs` 跟服务器测试一起跑。构建的测试可以用 `@blog/kernel/testing.mjs` 的 `buildBlocks(插件)`，见 `job/test/build.test.ts`。

## 写一个计算程序

计算块不认识任何具体程序，程序是各自的插件。以 ORCA 为例，建 `plugins/orca/`：

1. `program.mjs`：程序的定义，四个环境共用（类型见 `packages/compute/programs.d.mts`）：
   - `name`（围栏里的 `program=`、命令名、计算机器里路径的键）、`label`、`order`（列表里的先后）、`starter`（新块的命令行）；
   - `read(args)` / `write(options)` / `describe(options)`：命令行和表单互相转换，一行说明；
   - `fields`：表单的字段（选项、数字，什么时候显示，怎么读写选项）。xtb 系的电荷、未成对电子、溶剂可以直接用 `@blog/compute/job-options.mjs` 的 `XTB_COMMON_FIELDS`；
   - `command(input, args, threads)`：运行时执行的命令；`output`：输出文件；`live`：运行中跟踪的文件；`scratch`：不算结果的文件；`beside`：在计算机器上到哪些程序旁边找它。
2. `view.ts`：浏览器里怎么画它的结果：`draw(context)` 和 `summarize(context, summary)`，用 `@blog/compute/browser/job-view.ts` 里的零件（数值表、优化曲线、红外光谱、结构、构象表）。输出的解析器放在插件里或 `packages/compute/parsers/`。
3. 四个入口都只有一句：`inject: ['jobs']`，`apply(ctx) { ctx.jobs.register(…) }`。`build.mjs`、`server.mjs` 注册 `program`；`page.ts`、`retainnote.ts` 注册 `{ ...program, ...view }`。
4. 测试放在 `test/`，见 `xtb/test/program.test.ts`。

装上之后：表单、斜杠菜单、计算机器窗口（路径和检测）、运行、结果页都会认它，计算块的代码不用改。没有插件认识的程序，块照样显示命令行，发布前检查会提示。

## 开关

RetainNote 左栏底部菜单里「设置 › 插件」列出 `plugins/` 里的每个插件：它在哪些环境里、现在怎么样（运行中、没能启动及原因、在等服务）、一个开关。

- 关掉一个插件：它的 `retainnote.ts` 和 `server.mjs` 马上撤下（注册的一切都撤），不用刷新、不用重启；块插件关掉后，那种代码块在编辑器里显示成普通代码。
- 开关记在 `.retainnote-settings.json` 的 `plugins.disabled`（不进 git）。博客构建和发布的页面不看它，照常用全部插件。
- `retainnote.ts` 可以导出 `description`，一句话说明插件是做什么的，显示在这个面板里。

## 改装：在 RetainNote 里改 RetainNote 自己

改装（mod）和插件同一个样子（`retainnote.ts` 导出 `name`、`inject`、`apply(ctx)`，同样的 `ctx`），只是不在 `plugins/` 里：它是作者在 AI 面板里让 AI 改 RetainNote 界面时留下的，放在 RetainNote 自己的数据里——代码旁边的 `.retainnote-mods/<名字>/`（不进 git，也不在笔记文件夹里；环境变量 `RETAINNOTE_MODS_DIR` 可以换地方，浏览器测试各用自己根目录下的）。

- **怎么载入**：服务器用 esbuild 把每个改装编译成一个模块（只许 import 自己文件夹里的文件，`.css`、`.svg`、`.md`、`.txt` import 进来是文字；RetainNote 的东西从 `ctx` 拿，类型用 `import type`），页面按文件的指纹 import 它，装进插件的同一个 context（在插件之后）。改了（AI 写的、手改的、开关、撤销）服务器发 `mods` 事件，页面不刷新就换上，和插件热插拔一样只动变了的那个。打包版的 RetainNote（RetainNote.app 用的）里也一样，不靠 Vite。
- **版本**：每次改动都是一个版本，存在 `.retainnote-mods/.history/<名字>.json`（文件内容、谁改的、从哪一版来）。撤销回到这一版的来处，再撤销再往前；撤销第一版就是去掉这个改装。撤销本身也是一个新版本，所以撤销也能撤销。手改的文件，停下 0.3 秒后也存成一个版本。
- **出错**：一个改装的 `draw` 或 `when` 抛错，这个改装被关掉（换了文件会自动再试），RetainNote 自己的东西照常显示，错误（哪个位置、哪个 id、原因）告诉服务器，AI 用 `mods_check`、`mods_list` 看得到；按钮的 `run` 抛错只提示，不关。编译不过、载入失败也一样记下。
- **安全模式**：地址加 `?safe` 时一个改装都不载入。
- **开关**：「设置 › 插件」里插件列表下面单独一块「改装」：每个的说明、第几版、怎么样了、「撤销」、开关（记在 `.retainnote-mods/.state.json`）。

### `ctx.ui`：界面上的位置

RetainNote 界面上的每个位置（slot）有一个名字，里面 RetainNote 自己的每样东西有固定的 id，元素上带着 `data-slot`、`data-ui-id`（插件、改装加的还带 `data-mod`）。插件和改装都能用（`inject: ['ui']`），注册的东西随插件撤掉。

```ts
export const name = 'save-note';
export const inject = ['ui', 'retainnote'];

export function apply(ctx) {
	// 加一个按钮：label 是名字（悬停显示），icon 是 SVG 或一个字；不给 icon 就显示 label。
	ctx.ui.add('ai.answer.actions', { id: 'save-note.save', label: '存进笔记', icon: '⤓', run: ({ text }) => ctx.retainnote.editor.insert(text) });
	// 自己画（不用 React）：el 是一个空的 span，返回的函数在撤下或重画前调用。
	ctx.ui.add('ai.composer.buttons', { id: 'save-note.count', label: '字数', draw(el, { conversation }) { el.textContent = '…'; return () => {}; } });
	ctx.ui.hide('ai.answer.fork');                                   // 藏起 RetainNote 自己的一样
	ctx.ui.replace('ai.answer.copy', { label: '拷贝', icon: '⧉', run: ({ text }) => navigator.clipboard.writeText(text) });
	ctx.ui.replace('ai.step:mods_write', { draw(el, step) { el.textContent = `改装：${step.status}`; } });   // 某个工具的步骤卡片
	ctx.ui.text('复制', '拷贝');                                     // 界面上的字，按代码里写的中文原文换
}
```

- `add(slot, { id, label?, icon?, order?, when?(props), run?(props), draw?(el, props) })`：`id` 写成 `<名字>.<事>`；`order` 决定位置，RetainNote 自己的是 10、20、30…，不写排在它的按钮后面（1000）；`when` 返回 false 时不显示。菜单类的位置只能给 `label`、`icon`、`run`。
- `replace(id, { label, icon, run } 或 { draw })`：换掉 RetainNote 自己的或别的插件的一样，最后注册的算。`hide(id)`：藏起来。id 写错（`ai.` 开头但不存在）直接报错并列出全部。
- `text(原文, 换成)`、`texts({ 原文: 换成 })`：所有语言下都按这个说；位置里的东西马上重画，别处下次画时生效。
- 现在有的位置（`packages/kernel/slots-list.mjs` 是这张表，AI 看到的说明也从这里来）：

| 位置 | 在哪里 | props | RetainNote 自己的 id |
|---|---|---|---|
| `ai.answer.actions` | 每个回答下面那一行：按钮，然后是折叠层级（关键句 ⌄）、谁答的和用了多少、改了哪些文件（✎ 改了 3 个文件 ›） | `{ conversation, item, text }` | `ai.answer.copy`、`ai.answer.time`（15，什么时候答的）、`ai.answer.insert`、`ai.answer.fork`、`ai.answer.opinion`、`ai.answer.fold`（100000）、`ai.answer.details`（1000000）、`ai.answer.changes`（1000010）；加的按钮不写 `order` 时在四个按钮后面、折叠层级前面 |
| `ai.user.actions` | 你说的每句话下面那一排 | `{ conversation, item, text }` | `ai.user.time`（5，什么时候说的）、`ai.user.copy`、`ai.user.edit` |
| `ai.composer.buttons` | 输入框上面那一排 | `{ conversation, running }` | `ai.composer.attach`、`ai.composer.insert` |
| `ai.turn.header` | 每一轮的头 | `{ conversation, turn, steps, failed, completed, elapsed }` | `ai.turn.capsule` |
| `ai.panel.menu`（菜单） | AI 面板右上角 ⋯ | `{ conversation }` | `ai.menu.group-chat`、`ai.menu.organize`、`ai.menu.digest`、`ai.menu.fold`、`ai.menu.layout`、`ai.menu.settings` |
| `ai.panel.header` | AI 面板顶上那一栏 | `{ conversation, title }` | `ai.header.title`、`ai.header.layout`、`ai.header.history`、`ai.header.new`、`ai.header.more` |
| `ai.welcome.cards`（大卡片） | 还没连上 AI 时欢迎页上的「怎么连上」 | `{ agent }` | `ai.welcome.opencode`、`ai.welcome.deepseek`、`ai.welcome.account`、`ai.welcome.key`；加的卡片可以给 `hint`（标题下面一行字） |
| `ai.card`（一种一个） | 对话里的卡片 | AI 问你的 `{ conversation, item, message, schema, answered, reply(content), decline() }`（`reply`、`decline` 只在作者刚在改装画的这张卡片里点过时才算，脚本自己调会报错）；出错 `{ …, message, kind, last, retry() }`；提示 `{ …, title, description, severity }`；倒计时 `{ …, why, retry }` | `ai.card.question`、`ai.card.error`、`ai.card.notice`、`ai.card.retry`；只能 `replace`、`hide`，输入框上方停着的那张也跟着换。**`ai.card.permission`（要不要允许）锁着**：不能换、不能藏，也拿不到它的回答，见下面 |
| `ai.step`（一种一个） | AI 的每一步（一个工具调用） | `{ conversation, tool, title, status, input, output }` | `ai.step:<工具名>`（MCP 工具取 `mcp__服务__` 后面的名字，别的取标题第一个词；交给别的 AI 的那一步不管哪个 AI 交的都是 `ai.step:delegate_to_agent`）；只能 `replace`、`hide`。并成一组的「查看」「命令」行里有被换掉或藏起的工具时，这一组拆成一步一行 |

- **画在哪**：React 这边是 `src/retainnote/slots/Slot.tsx` 的 `<SlotItems name builtins props>`（一排、一个菜单、一排大卡片）和 `<SlotOne>`（一样东西，比如一步、一张卡片）；每个插件、改装放进来的东西各有一个出错边界。现在开放的是 AI 面板（RetainNote 里的和单独的 AI 窗口里的）；左栏、顶栏、菜单、设置卡片、文件查看、⌘K、编辑器里的块是下一步。
- **单独的 AI 窗口**（显示方式 › 新窗口）：那里不载入插件，改装另有一个自己的 context（`src/retainnote/windows/window-mods.ts`），`ctx.ui`、`ctx.styles`、`ctx.theme` 照常，`ctx.retainnote` 只有窗口里有的（toast、开着的文章、`editor.insert` 送回 RetainNote、`pages.open`、`api`），要编辑器的会说这里没有。
- **要不要允许的卡片是 RetainNote 自己的**：改装是 AI 写的，要是能换掉、藏起或替作者点这张卡片，AI 就能给自己批权限（连 `mods_write` 自己的那张也是）。所以：`ai.card.permission` 的 `replace`、`hide` 直接报错（改装启动失败，`mods_check`、`mods_list` 里看得到「锁着」）；它的「允许」「拒绝」和回车、Esc 只认作者真的按的（`isTrusted`），脚本 `click()` 不算；改装的文件里出现回答权限的接口地址（`/permissions/`）、`request_permission`、`retainnote-guard` 就编译不过。样子可以用 `ctx.styles`、`ctx.theme` 改，但页面最前面有一层 `@layer retainnote-guard`（`src/retainnote/page/render.tsx` 的 `LEAVE_GUARD`），用 `!important` 锁住这张卡片和它的按钮的 display、visibility、opacity、pointer-events、transform、filter、clip-path 和最小尺寸：重要声明里越早的层越优先，比任何后来的层和不在层里的样式都优先，所以改装的 CSS 怎么写都藏不掉它；`ctx.styles` 也不许写 `@layer`（免得往这一层里塞规则）。这些挡住的是 CSS 和普通的脚本点击；改装的代码毕竟在页面里运行，真正的隔离（放进沙盒）是以后的事。
- **UI 地图**：页面把屏幕上现在有的位置和里面的东西（id、是 RetainNote 的还是哪个改装 / 插件的、显示 / 藏起 / 被换掉 / 出错 / 锁着）告诉服务器（RetainNote 和单独的 AI 窗口都开着时，留作者最近看的那个页面报的，另一个不覆盖它；只有现在屏幕上的，比如一轮折起来后里面的卡片就不在了；锁着的 id 另外列在 `locked` 里，不管在不在屏幕上），AI 用控制树 `/mods/ui-map`（`control_read`）或 `mods_ui_map` 读。

### AI 怎么改

AI 面板里的 AI 通过 RetainNote 的 MCP（`bin/retainnote-mcp.mjs`）有这几个工具，pi 有同样的能力（`mods.*`）：`mods_ui_map`、`mods_list`（给 `name` 读它的文件和版本）、`mods_write`（写一个改装的文件）、`mods_check`（编译 + 页面载入的结果和报的错）、`mods_undo`、`mods_toggle`。写、撤销、开关之前先在对话里问作者（和 AI 要权限时一样的「允许 / 不要」卡片，只能在这台 Mac 上点），做完在对话里留一张「改了什么」的卡片，上面有「撤销」。AI 自己（比如 Claude Code）对这几个工具要的权限由 RetainNote 直接给（只认 RetainNote 自己 MCP 服务的 `mods_*`，别的服务同名的工具照常问），所以作者只被问一次；只读的三个不问。`mods_check` 只做编译和在页面里试载入，没有 TypeScript 类型检查，结果里会写明。工具说明里带着上面的 API 和位置表（`src/retainnote/server/mods/mods-capability.mjs` 的 `modsApi`）。

## 改了插件之后

- **RetainNote 这边（`retainnote.ts` 和它引用的文件）是热插拔的：** 新建、修改、删除插件文件夹，RetainNote 不刷新页面，先把旧插件撤掉（它注册的一切都撤），再装上新的，别的插件不动。右下角会提示「已重新载入插件：…」；启动失败就用红色提示原因，改好后会自动再试。
- 改的是块插件（注册了编辑器节点）或斜杠菜单里的命令，正文会用新的块重新画一遍，没保存的输入不会丢。面板和别的命令直接换上，正文不动。
- 模块里自己存的状态（全局变量、自己建的 DOM）要在卸载时清掉：放进 `ctx.effect(() => { …; return () => 清理 })`，或在 `apply` 里注册撤销函数。RetainMol 插件卸载时就会拿掉自己的 iframe。
- `page.ts` 改了，刷新博客页面就行。
- `server.mjs` 或 `build.mjs` 改了，要重启开发服务器。
