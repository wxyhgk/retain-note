import { CALLOUT_KINDS } from '@blog/markdown/callouts/callouts.mjs';
import { codeFileLanguages } from '@blog/markdown/code-files/languages.mjs';
import { droppedHtmlTags } from '@blog/markdown/plugins/article-html-policy.mjs';
import { COLOR_NAMES } from '@blog/markdown/plugins/note-colors.mjs';

/**
 * How what the RetainNote itself reads is written, for the AI (block_guide): Markdown and its own ways in it. A plugin's
 * blocks tell theirs beside their code (plugins/<name>/guide.mjs). Shaped as those are (BlockGuide,
 * @blog/kernel/blocks.d.mts); `fences` are those the core draws. Every example is run by block-guide.test.mjs.
 */
const FILE_META = [
	{ name: 'title', in: 'fence', values: '标题，带引号；有标题就带复制、下载条' }, // i18n-ignore: for the AI
	{ name: 'caption', in: 'fence', values: '图注，带引号，显示在块下面' }, // i18n-ignore: for the AI
	{ name: 'lines', in: 'fence', values: '120-180，只显示文件的这几行' }, // i18n-ignore: for the AI
	{ name: 'match', in: 'fence', values: '"SCF Done|Normal"，只显示含这些字的行；context=3 带上前后几行' }, // i18n-ignore: for the AI
	{ name: 'from / to', in: 'fence', values: 'from="…" to="…"，从含这些字的一行到另一行；加 last 只要最后一段' }, // i18n-ignore: for the AI
	{ name: 'hl', in: 'fence', values: '12,40-45，突出这几行；mark="…" 突出这些字' }, // i18n-ignore: for the AI
	{ name: 'open / fold / wrap', in: 'fence', values: '单独写一个词：展开、折起、长行换行' }, // i18n-ignore: for the AI
];

export const CORE_GUIDES = [
	{
		name: '基本文字', // i18n-ignore: for the AI
		words: ['markdown', '标题', '列表', '待办', '任务列表', '引用', '分割线', '脚注', '粗体', '段落', '折叠标题', 'heading', 'list', 'todo', 'quote', 'footnote'], // i18n-ignore: for the AI
		when: '标题、列表、待办、引用、分割线、脚注、粗体', // i18n-ignore: for the AI
		format: '普通 Markdown（CommonMark 加 GitHub 的扩展）。页面标题在属性 title 里，正文从 ## 开始。块与块之间空一行。标题的上一行写 <!-- toggle -->（中间不空行）是折叠标题：到下一个同级或更高的标题之前都收在它下面，点开再看。', // i18n-ignore: for the AI
		options: [],
		examples: [{ says: '折叠标题', markdown: '<!-- toggle -->\n## 推导\n\n点开才看到的内容。\n\n## 结论' }, { says: '常用的', markdown: '## 方法\n\n**粗体**、*斜体*、~~删除~~、`代码`，脚注[^1]。\n\n- 一项\n  - 下一级\n\n1. 第一步\n2. 第二步\n\n- [ ] 没做\n- [x] 做完\n\n> 引用\n\n---\n\n[^1]: 脚注的内容。' }], // i18n-ignore: for the AI
		mistakes: ['下一级列表要缩进到上一级文字的位置：- 缩 2 格，1. 缩 3 格'], // i18n-ignore: for the AI
		choose: ['要醒目的提醒用提示块，要收起来的用折叠块'], // i18n-ignore: for the AI
	},
	{
		name: '高亮和颜色', // i18n-ignore: for the AI
		words: ['高亮', '颜色', '下划线', '上标', '下标', '按键', 'mark', 'color', 'sup', 'sub', 'kbd', 'highlight', 'span'], // i18n-ignore: for the AI
		when: '高亮、下划线、上下标、按键、彩色的字和底色', // i18n-ignore: for the AI
		format: `行内 HTML：<mark>、<u>、<sup>、<sub>、<kbd>；字色 <span data-color="名字" style="color: …">，底色 <mark data-color="名字" style="background: …">。名字：${COLOR_NAMES.join('、')}。`, // i18n-ignore: for the AI
		options: [],
		examples: [{ says: '几种都有', markdown: 'H<sub>2</sub>O、x<sup>2</sup>、<mark>高亮</mark>、<u>下划线</u>、<kbd>Ctrl</kbd>、<span data-color="red" style="color: #d44c47">红字</span>、<mark data-color="blue" style="background: #e7f3f8">蓝底</mark>' }], // i18n-ignore: for the AI
		mistakes: ['==高亮== 只有编辑器认，博客上是原样的等号：要发布就用 <mark>', '没有 data-color 的 <span style> 在编辑器里显示成源码'], // i18n-ignore: for the AI
		choose: ['化学式、数学里的上下标用公式'], // i18n-ignore: for the AI
	},
	{
		name: '表格', // i18n-ignore: for the AI
		words: ['table', '单元格', 'csv'], // i18n-ignore: for the AI
		when: '固定内容的小表', // i18n-ignore: for the AI
		format: 'Markdown 表格：表头、分隔行（:--- 左、:---: 中、---: 右）、每行一行。格子里换行写 <br>，竖线写 \\|。第一列也是标题：表格上一行写 <!-- tablehead: column -->。', // i18n-ignore: for the AI
		options: [],
		examples: [{ says: '数字靠右', markdown: '| 方法 | 能量 / Eh |\n| :--- | ---: |\n| HF | -76.02 |\n| B3LYP | -76.41 |' }], // i18n-ignore: for the AI
		mistakes: ['没有合并单元格；<table> 在编辑器里显示成源码', '表格前面要空一行'], // i18n-ignore: for the AI
		choose: ['每行是一个页面、要筛选排序的用数据库；改已有的格子用 set_cell，几格一起改写 cells'], // i18n-ignore: for the AI
	},
	{
		name: '提示块', // i18n-ignore: for the AI
		words: ['提示', '警告', '标注', 'callout', 'admonition', ...Object.keys(CALLOUT_KINDS)], // i18n-ignore: for the AI
		when: '带颜色和图标的提醒、警告、结论', // i18n-ignore: for the AI
		format: `引用的第一行写 [!种类]，后面可以跟标题。种类：${Object.keys(CALLOUT_KINDS).join('、')}。种类后面紧跟 - 是收起、+ 是展开的可折叠提示。要换图标或底色，标记下面一行写 > <!-- callout: icon 🧪, color blue -->，两项可以只写一项；icon none 是不要图标；颜色：${COLOR_NAMES.join('、')}。`, // i18n-ignore: for the AI
		options: [],
		examples: [
			{ says: '带标题', markdown: '> [!TIP] 小技巧\n> 先用小基组优化，再用大基组算单点。' }, // i18n-ignore: for the AI
			{ says: '自选图标和底色', markdown: '> [!NOTE] 实验记录\n> <!-- callout: icon 🧪, color purple -->\n> 换了溶剂，其他条件不变。' }, // i18n-ignore: for the AI
			{ says: '收起的', markdown: '> [!WARNING]- 注意单位\n> 能量是 Hartree。' }, // i18n-ignore: for the AI
		],
		mistakes: ['没有的种类按 note 显示', '改已有的提示块时，把里面的 <!-- callout: … --> 那行留着：那是作者自选的图标和底色', '每一行都要以 > 开头，中间的空行也是'], // i18n-ignore: for the AI
		choose: ['只要折叠、不要颜色用折叠块'], // i18n-ignore: for the AI
	},
	{
		name: '折叠块', // i18n-ignore: for the AI
		words: ['折叠', '展开', 'toggle', 'details', 'summary'], // i18n-ignore: for the AI
		when: '点标题展开、收起一段内容', // i18n-ignore: for the AI
		format: '<details>（默认展开写 <details open>）下一行 <summary>标题</summary>，空一行，里面写 Markdown，空一行，</details>。标题里的格式写成标签：<strong>、<em>、<del>、<code>、<a href>、<mark>、<u>、<sup>、<sub>、<kbd>；公式写 <code class="language-math math-inline">E=mc^2</code>。', // i18n-ignore: for the AI
		options: [],
		examples: [{ says: '一个折叠块', markdown: '<details>\n<summary>推导过程</summary>\n\n先写 **Markdown**，再写公式 $E=mc^2$。\n\n</details>' }], // i18n-ignore: for the AI
		mistakes: ['标题后面、</details> 前面不空行，里面的 Markdown 就不认', '标题里写 **粗体** 这类 Markdown 不认，要写标签；写了别的标签或属性（<h3>、<img>、class=…），编辑器里整块显示成源码'], // i18n-ignore: for the AI
		choose: [],
	},
	{
		name: '分栏', // i18n-ignore: for the AI
		words: ['并排', '两栏', 'columns', 'column', '列'], // i18n-ignore: for the AI
		when: '左右并排放几块内容', // i18n-ignore: for the AI
		format: '<div class="columns">，每栏一对 <div>…</div>（占两份宽写 <div style="flex: 2">），最后 </div>。标签各占一行，和里面的 Markdown 之间空一行。两栏到五栏。', // i18n-ignore: for the AI
		options: [],
		examples: [{ says: '两栏', markdown: '<div class="columns">\n<div>\n\n左边\n\n</div>\n<div style="flex: 2">\n\n右边，两倍宽\n\n</div>\n</div>' }], // i18n-ignore: for the AI
		mistakes: ['<div> 带别的 class 或样式就不认成分栏，编辑器里显示成源码'], // i18n-ignore: for the AI
		choose: ['对齐的数据用表格'], // i18n-ignore: for the AI
	},
	{
		name: '目录', // i18n-ignore: for the AI
		words: ['toc', '大纲', 'outline'], // i18n-ignore: for the AI
		when: '在页面里列出各级标题', // i18n-ignore: for the AI
		format: '单独一段写 [TOC]。', // i18n-ignore: for the AI
		options: [],
		examples: [{ says: '目录', markdown: '[TOC]' }], // i18n-ignore: for the AI
		mistakes: ['只有 RetainNote 里显示成目录，博客上是 [TOC] 这几个字：要发布的页面不要写'], // i18n-ignore: for the AI
		choose: [],
	},
	{
		name: '公式', // i18n-ignore: for the AI
		words: ['数学', 'latex', 'katex', 'math', '公式编号', '化学式', '方程式', 'equation', 'mhchem', 'ce'], // i18n-ignore: for the AI
		when: '数学公式、化学式和反应方程式，带编号和引用', // i18n-ignore: for the AI
		format: '行内 $…$，独立的一块 $$ 单独占行。编号写 \\tag{1}，再写 \\label{eq:名字}，正文里用 $\\eqref{eq:名字}$ 引用。化学式 \\ce{…}。由 KaTeX 画；自定义命令写在页面属性 macros 里。', // i18n-ignore: for the AI
		options: [],
		examples: [
			{ says: '编号和引用', markdown: '$$\nE = mc^2 \\tag{1} \\label{eq:mass}\n$$\n\n由式 $\\eqref{eq:mass}$ 得到结果。' }, // i18n-ignore: for the AI
			{ says: '反应方程式', markdown: '$\\ce{2H2 + O2 -> 2H2O}$' }, // i18n-ignore: for the AI
		],
		mistakes: ['不会自动编号：没有 \\tag 就没有号，只写 \\label 引用不到', '$ 和公式之间不要有空格'], // i18n-ignore: for the AI
		choose: ['画出分子的结构用分子块，不是 \\ce'], // i18n-ignore: for the AI
	},
	{
		name: '引用文献', // i18n-ignore: for the AI
		words: ['文献', '参考文献', '引文', 'bib', 'bibtex', 'citation', 'reference'], // i18n-ignore: for the AI
		when: '正文里标文献编号，文末自动列出参考文献', // i18n-ignore: for the AI
		format: '正文写 [@键]，几篇写 [@a; @b]，带页码写 [@a, p. 12]。条目（BibTeX）写在页面的 assets/refs.bib。文末的参考文献自动生成。', // i18n-ignore: for the AI
		options: [],
		examples: [{ says: '引用一篇', markdown: 'B3LYP 泛函 [@becke1993]。' }], // i18n-ignore: for the AI
		mistakes: ['refs.bib 里没有这个键就编不了号', '不要自己写参考文献列表和编号'], // i18n-ignore: for the AI
		choose: ['补充说明用脚注（见「基本文字」）'], // i18n-ignore: for the AI
	},
	{
		name: '图片', // i18n-ignore: for the AI
		words: ['图', '插图', '图片宽度', 'image', 'figure', 'img', 'picture'], // i18n-ignore: for the AI
		when: '插入图片，带图注和编号', // i18n-ignore: for the AI
		format: '![图注](./img/x.png)，单独成段就是「图 1 图注」，自动编号。紧跟着写 {width=60%} 定宽度，{align=left} 或 {align=right} 靠边。', // i18n-ignore: for the AI
		options: [],
		examples: [{ says: '六成宽', markdown: '![反应势能面](./img/plot.png){width=60%}' }], // i18n-ignore: for the AI
		mistakes: ['图片文件要先放进页面的 img/', '图注里不要再写「图 1」', '<img> 标签在编辑器里显示成源码'], // i18n-ignore: for the AI
		choose: [],
	},
	{
		name: '链接和文件', // i18n-ignore: for the AI
		words: ['页面链接', '子页面', '附件', '文件', 'pdf', 'word', 'excel', 'ppt', 'link', 'file'], // i18n-ignore: for the AI
		when: '链接到别的页面、网址，放可下载的附件', // i18n-ignore: for the AI
		format: '页面链接 [标题](/blog/文件夹名/)，单独成段就是一块页面链接；文件 [名字](./assets/x.pdf)，单独成段就是文件卡片。PDF 想在页面里直接看，在链接标题里写 "view=inline"，可加 height=像素、width=百分比。', // i18n-ignore: for the AI
		options: [],
		examples: [
			{ says: '页面链接', markdown: '[牛顿法](/blog/newton/)' }, // i18n-ignore: for the AI
			{ says: '文件卡片', markdown: '[原始数据](./assets/data.csv)' }, // i18n-ignore: for the AI
			{ says: '直接看的 PDF', markdown: '[论文](./assets/paper.pdf "view=inline height=640")' }, // i18n-ignore: for the AI
		],
		mistakes: ['不要写本机的绝对路径', '草稿页面的链接在博客上打不开'], // i18n-ignore: for the AI
		choose: ['外面的网页要做成卡片用网页书签；新建子页面用 create_page，它会自己放链接'], // i18n-ignore: for the AI
	},
	{
		name: '代码', // i18n-ignore: for the AI
		words: ['代码块', '代码文件', '输出', 'code', 'log', 'gjf 输入', 'inp', ...codeFileLanguages.flatMap(({ name, aliases }) => [name, ...aliases])], // i18n-ignore: for the AI
		when: '代码、计算的输入输出文件，可以只显示文件的一段', // i18n-ignore: for the AI
		format: `代码块加语言名。内容可以换成一行 @file ./assets/x.log，显示文章里的文件。专门高亮的：${codeFileLanguages.map(({ name }) => name).join('、')}。`, // i18n-ignore: for the AI
		options: FILE_META,
		examples: [
			{ says: '输入文件', markdown: '```orca title="water.inp"\n! B3LYP def2-SVP Opt\n* xyz 0 1\nO 0 0 0.1173\nH 0 0.7572 -0.4692\nH 0 -0.7572 -0.4692\n*\n```' }, // i18n-ignore: for the AI
			{ says: '输出里的几行', markdown: '```output title="能量" match="SCF Done|Normal termination"\n@file ./assets/freq.log\n```' }, // i18n-ignore: for the AI
		],
		mistakes: ['gjf 是分子块，画成结构；要看输入原文用 gaussian', '代码里有 ``` 时，外面用四个 `'], // i18n-ignore: for the AI
		choose: ['Gaussian、ORCA 结果做成卡片用计算结果（qc）'], // i18n-ignore: for the AI
	},
	{
		name: '数据库', // i18n-ignore: for the AI
		words: ['数据库视图', '看板', '日历', '时间线', '甘特图', '列表视图', '图表视图', '统计图', 'board', 'calendar', 'chart', 'timeline'], // i18n-ignore: for the AI
		fences: ['database'],
		when: '每行是一个页面的表：筛选、排序、分组', // i18n-ignore: for the AI
		format: '先用 create_database 建，它会在 parent 页放好显示它的块。在别的页面再显示一次：代码块 database，里面是 {"source": "数据库页面的文件夹名"}。', // i18n-ignore: for the AI
		options: [],
		examples: [{ says: '显示已有的数据库', markdown: '```database\n{"source": "newton"}\n```' }], // i18n-ignore: for the AI
		mistakes: ['不要手写列和视图的定义：用 create_database、edit_database', '博客上不显示数据库块'], // i18n-ignore: for the AI
		choose: ['几行固定的数据用表格'], // i18n-ignore: for the AI
	},
	{
		name: 'HTML',
		words: ['标签', 'iframe', 'style', 'div', 'form', '网页代码'], // i18n-ignore: for the AI
		when: 'Markdown 写不出来时；多数情况用交互模块更好', // i18n-ignore: for the AI
		format: `直接写在正文里。编辑器只画折叠块、分栏、<br> 和「高亮和颜色」里的那几个标签，别的显示成源码（内容不丢）。博客上会渲染，但去掉 ${[...droppedHtmlTags].map((tag) => `<${tag}>`).join('、')}，去掉 on… 事件属性、srcdoc 和 javascript: 地址。`, // i18n-ignore: for the AI
		options: [],
		examples: [{ says: '博客上居中的一段', markdown: '<div style="text-align: center">居中的字</div>' }], // i18n-ignore: for the AI
		mistakes: ['想要脚本、按钮、画布：正文里的 <script> 和 onclick 都会去掉，写成交互模块'], // i18n-ignore: for the AI
		choose: ['视频用 video，网页用 embed，表格用 Markdown 表格，图片用 ![]()'], // i18n-ignore: for the AI
	},
];
