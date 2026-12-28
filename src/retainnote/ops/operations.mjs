// Each operation once: its name (`list_pages`; on the command line `list-pages`), what it does, what it
// takes (a JSON schema, the MCP server's as it is), and how it is done (retainnote-ops.mjs). The command
// line (bin/retainnote.mjs) and the MCP server (bin/retainnote-mcp.mjs) are both read off this.

import { t } from '@blog/i18n/index.mjs';

const slug = { type: 'string', description: '页面的文件夹名（blog/<文件夹名>/），也是它网址的最后一段' }; // i18n-ignore: for the AI
/** A row's values, when the page above is a database. */
const props = { type: 'object', description: '数据库里这一行的值（数据库是一个 type: database 的页面，它下面的页面就是各行）：仅接受实际存在的数据库列名；页面简介 description 和标签 tags 放在顶层；数字写成数，勾选写 true/false，日期写 YYYY-MM-DD，多选写列表' }; // i18n-ignore: for the AI
const text = (description) => ({ type: 'string', description });
const createPageFields = {
	title: { ...text('标题；用了模板可以省略'), minLength: 1 }, // i18n-ignore: for the AI
	template: { ...text('模板 ID，先用 list_templates 查可用的模板；未提供标题时用模板标题或模板名'), minLength: 1 }, // i18n-ignore: for the AI
	description: text('页面简介'), // i18n-ignore: for the AI
	tags: { type: 'array', items: { type: 'string' }, description: '页面标签；填写后覆盖模板标签' }, // i18n-ignore: for the AI
	parent: text('上级页面的文件夹名；不给就放在最上层'), // i18n-ignore: for the AI
	body: text('正文 Markdown（属性之后的全部内容）；填写后覆盖模板正文'), // i18n-ignore: for the AI
	slug: text('指定文件夹名（小写字母、数字、连字符）；一般不用给'), // i18n-ignore: for the AI
	order: { type: 'number', description: '同级页面顺序，数字越小越靠前' }, // i18n-ignore: for the AI
	icon: text('页面图标，例如 🧪'), // i18n-ignore: for the AI
	heroImage: text('封面图路径，例如 ./img/cover.webp；父页有此文件时会复制到新页'), // i18n-ignore: for the AI
	props, // i18n-ignore: for the AI
	link: { type: 'boolean', description: '在上级页面里放链到新页面的链接；默认 true' }, // i18n-ignore: for the AI
	link_after: text('链接放在上级页面的哪里：一个标题（放在那一节末尾）或一句话里的几个字（放在那一段后面）；不给就放在末尾'), // i18n-ignore: for the AI
};
export const LIST_PAGE_FIELDS = ['slug', 'title', 'description', 'parent', 'order', 'draft', 'kind', 'tags', 'address', 'type', 'database', 'icon', 'untitled', 'pubDate', 'modified'];
export const MAX_PAGE_EDITS = 100;
const pageReplacement = {
	old: { type: 'string', minLength: 1, description: '正文里要改的原文' }, // i18n-ignore: for the AI
	new: text('改成的文字；空字符串是删掉'), // i18n-ignore: for the AI
	all: { type: 'boolean', description: '每一处都改（默认只许有一处）' }, // i18n-ignore: for the AI
};
const pageEdits = {
	type: 'array', minItems: 1, maxItems: MAX_PAGE_EDITS,
	items: { type: 'object', properties: pageReplacement, required: ['old', 'new'], additionalProperties: false },
};
const blockEdits = {
	type: 'array', minItems: 1, maxItems: MAX_PAGE_EDITS,
	description: '要做的改动，按顺序；里面的编号都是 read_page 加 blocks: true 读出来的（按改动之前算）', // i18n-ignore: for the AI
	items: {
		type: 'object',
		properties: {
			op: { type: 'string', enum: ['insert', 'move', 'replace', 'replace_text', 'delete'], description: 'insert 插入；move 在这一页里移动，内容原样搬走；replace 整块换掉（可换成多块）；replace_text 改块里几个字；delete 删除' }, // i18n-ignore: for the AI
			id: text('move、replace、replace_text、delete 改的那一块的编号'), // i18n-ignore: for the AI
			through: text('move：一次移连续几块时，最后一块的编号（id 写第一块，两块要在同一层）'), // i18n-ignore: for the AI
			markdown: text('insert、replace 的内容（Markdown）。放在列表项旁边或替换列表项时写成「- 内容」'), // i18n-ignore: for the AI
			old: { type: 'string', minLength: 1, description: 'replace_text：这一块里要改的原文，恰好出现一次' }, // i18n-ignore: for the AI
			new: text('replace_text：改成的文字，空字符串是去掉'), // i18n-ignore: for the AI
			before: text('insert、move：放在这一块前面（编号）'), // i18n-ignore: for the AI
			after: text('insert、move：放在这一块后面（编号）'), // i18n-ignore: for the AI
			section: text('insert、move：放进这一节，写标题的文字；有重名标题时写标题那一块的编号'), // i18n-ignore: for the AI
			at: { type: 'string', enum: ['start', 'end'], description: 'insert、move：section 或整页（不给 section）的开头还是末尾，默认 end；move 不给别的位置时要写明' }, // i18n-ignore: for the AI
		},
		required: ['op'],
		additionalProperties: false,
	},
};
/** What search_pages can be kept to (as Notion's search filters). */
const searchFilters = {
	under: text('只找这个页面（文件夹名）和它下面的各层页面'), // i18n-ignore: for the AI
	tag: text('只找带这个标签的页面'), // i18n-ignore: for the AI
	draft: { type: 'boolean', description: 'true 只找草稿，false 只找已发布的' }, // i18n-ignore: for the AI
	title_only: { type: 'boolean', description: '只在标题里找' }, // i18n-ignore: for the AI
	modified_after: text('只找这个时间以后改过的：YYYY-MM-DD（本机时间那天的零点起）或 ISO 时间'), // i18n-ignore: for the AI
	modified_before: text('只找这个时间以前改的，写法同上，不含这个时间'), // i18n-ignore: for the AI
};
export const PAGE_TREE_SORTS = ['sidebar', 'modified', 'references'];

/**
 * @typedef {object} Operation
 * @property {string} name
 * @property {string} [alias] another name on the command line (`retainnote tell` for tell_author)
 * @property {string} [positional] the parameter a word without --name gives on the command line (`retainnote tell "标题"`)
 * @property {string} description
 * @property {{ type: 'object', properties: Record<string, any>, required?: string[], anyOf?: object[], oneOf?: object[] }} input
 * @property {(ops: ReturnType<typeof import('./retainnote-ops.mjs').createRetainNoteOps>, args: any) => Promise<unknown>} run
 */

/** @type {Operation[]} */
export const OPERATIONS = [
	{
		name: 'list_pages',
		description: '按标题列出页面，包括文件夹名、标题、简介等。可按上级、类型和草稿状态筛选。浏览目录时可用 limit 限制条数，并用 fields 只取 slug、title、description。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				parent: text('只要这个页面（文件夹名）下面的；空字符串是顶层的'), // i18n-ignore: for the AI
				kind: { type: 'string', enum: ['post', 'wiki'], description: '只要博客文章（post）或知识库（wiki）' }, // i18n-ignore: for the AI
				draft: { type: 'boolean', description: 'true 只要草稿，false 只要已发布的' }, // i18n-ignore: for the AI
				limit: { type: 'integer', minimum: 1, description: '最多返回多少页' }, // i18n-ignore: for the AI
				fields: { type: 'array', minItems: 1, items: { type: 'string', enum: LIST_PAGE_FIELDS }, description: '每页要返回的字段，例如 slug,title,description' }, // i18n-ignore: for the AI
			},
		},
		run: (ops, args) => ops.listPages(args),
	},
	{
		name: 'page_tree',
		description: '页面树：带最近修改时间、子页数、上级和区分同名页的显示标题。默认按 RetainNote 侧边栏排；也可按修改时间或反链页面数排列同级页面。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				sort: { type: 'string', enum: PAGE_TREE_SORTS, description: 'sidebar（默认）、modified（最近修改在前）或 references（被引用最多在前）' }, // i18n-ignore: for the AI
				references: { type: 'boolean', description: '返回有多少其他页面链接到该页；按 references 排序时总是返回' }, // i18n-ignore: for the AI
				depth: { type: 'integer', minimum: 1, description: '最多展开几层；1 只返回顶层，仍给子页数' }, // i18n-ignore: for the AI
				compact: { type: 'boolean', description: '省略地址和空的 children' }, // i18n-ignore: for the AI
			},
		},
		run: (ops, args) => ops.pageTree(args),
	},
	{
		name: 'read_page',
		description: '读一个页面：Markdown（含开头的属性）、属性、属性里的问题、总长度，有附件时带 files（个数和路径）。长页面一次只给一部分（4 万字以内），带 next（下一部分从哪开始）和 nextHeading（后面第一个标题）。outline 只要目录（每个标题和它在第几行）；heading 只读那个标题开始的一节；offset/limit 读其中一段。长页面先看目录再按节读。firstLine 是 source 的第一行在 index.md 里的行号；要注明出处的行号时加 lines，返回带行号的 numbered。blocks 把正文拆成一块一块（段落、列表项、表格……），每块带编号 id，交给 edit_blocks、set_cell 用；可配 heading 只读一节。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				slug,
				outline: { type: 'boolean', description: '只要目录' }, // i18n-ignore: for the AI
				blocks: { type: 'boolean', description: '按块读，每块带编号；这时 offset 是从第几块开始' }, // i18n-ignore: for the AI
				lines: { type: 'boolean', description: '每行前面带它在 index.md 里的行号（行号、制表符、原文），放在 numbered 里代替 source；可配 heading、offset、limit。行号不是正文，改页面时不要抄进 old' }, // i18n-ignore: for the AI
				heading: text('只读这个标题开始的一节（标题的文字，不含 #）'), // i18n-ignore: for the AI
				offset: { type: 'number', description: '从第几个字符开始读（上一次给的 next）' }, // i18n-ignore: for the AI
				limit: { type: 'number', description: '最多读多少字符（不超过 40000）' }, // i18n-ignore: for the AI
			},
			required: ['slug'],
		},
		run: (ops, args) => ops.readPage(args),
	},
	{
		name: 'search_pages',
		description: '找标题或正文里有这些字的页面（空格隔开的几个词都要有），标题里有的在前，matchedIn 列出命中的位置（title 标题、slug 文件夹名、body 正文）。matches 只列正文行，单独命中标题或文件夹名时为空。可以只在某一页下面、某个标签、某段时间改过的页面里找。', // i18n-ignore: for the AI
		input: { type: 'object', properties: { query: text('要找的字'), limit: { type: 'number', description: '最多几篇，默认 30' }, ...searchFilters }, required: ['query'] }, // i18n-ignore: for the AI
		run: (ops, args) => ops.searchPages(args),
	},
	{
		name: 'search_passages',
		description: '按词找段落：把问题拆成词（中文按两个字一组），在页面里找最能回答它的几段（每段是标题下的一块），少见的词、几个词在一起的段落排在前面。短中文词组要求覆盖大部分相邻字对，过滤只重合零碎字词的段落。每段给出页面、所在的标题、第几行到第几行和开头几行。scope 给一个页面的文件夹名时只找它和它下面的页面。要原样的字用 search_pages，按意思找用 semantic_search。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				query: text('要找的内容：一个问题或几个词'), // i18n-ignore: for the AI
				limit: { type: 'number', description: '最多几段，默认 10' }, // i18n-ignore: for the AI
				scope: text('只找这个页面（文件夹名）和它下面的页面'), // i18n-ignore: for the AI
			},
			required: ['query'],
		},
		run: (ops, args) => ops.searchPassages(args),
	},
	{
		name: 'semantic_search',
		description: '按意思找：默认在笔记页面和资料库文件（PDF 等的文字）里找和 query 意思相近的段落，不要求字面一样（问「怎么确认过渡态」也能找到写「只有一个虚频」的那段）。每条给出来源和段落，最相近的在前。只有明确传 kinds: ["chat"] 才搜索 AI 对话；也可传 page、drive、chat 的组合。要作者在 RetainNote 的设置里设好向量模型；按字找用 search_pages。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				query: text('要找的意思：一个问题或一句描述'), // i18n-ignore: for the AI
				limit: { type: 'number', description: '最多几段，默认 10' }, // i18n-ignore: for the AI
				kinds: { type: 'array', items: { type: 'string', enum: ['page', 'drive', 'chat'] }, description: '指定搜索范围：page 笔记页面，drive 资料库，chat AI 对话；默认 page 和 drive。要搜对话时明确传 ["chat"]' }, // i18n-ignore: for the AI
			},
			required: ['query'],
		},
		run: (ops, args) => ops.semanticSearch(args),
	},
	{
		name: 'backlinks',
		description: '哪些页面链接到这一页，每处带上行号和前后的话。summary: true 同时给出引用页面总数、已发布数、草稿数和链接总次数，方便审查改动影响。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				slug,
				summary: { type: 'boolean', description: '返回计数和逐页反向链接；默认只返回逐页列表' }, // i18n-ignore: for the AI
			},
			required: ['slug'],
		},
		run: (ops, args) => ops.backlinks(args),
	},
	{
		name: 'list_templates',
		description: '列出可用于 create_page 的个人模板和内置模板：ID、名称、简介、默认标题。', // i18n-ignore: for the AI
		input: { type: 'object', properties: {} },
		run: (ops) => ops.listTemplates(),
	},
	{
		name: 'create_page',
		description: '新建一个草稿页面。至少给 title 或 template；通过 list_templates 查模板 ID，模板提供标题、正文、标签，显式参数可覆盖。可同时给 order、icon 和 heroImage。给了 parent 就放在那个页面下面，并在上级页面里放链接：默认放在正文末尾，link_after 写上级里的一个标题或一句话；link: false 不放。正文和封面引用的父页文件会复制过来。parent 是数据库（type: database）时，新页面就是它的一行（不放链接），用 props 写这一行的值。文件夹名自动起，也可用 slug 指定。返回 slug、address、revision 和 modified。命令行可用 --idempotency-key 安全重试同一次创建（相同 key 与参数返回原结果）。正文里要写分子、视频、提示块这类不熟悉的块，先用 block_guide 查写法；有自带的块就不要自己写交互模块。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: createPageFields,
			oneOf: ['title', 'template'].map((field) => ({ type: 'object', properties: createPageFields, required: [field], additionalProperties: false })),
		},
		run: (ops, args) => ops.createPage(args),
	},
	{
		name: 'clip_url',
		description: '剪藏网页：读一个网址上的文章（正文转成 Markdown，图片保留为链接，公式保留），存成一个新的草稿页面，页面属性里记下来源网址（source）和网站（site）。parent、link、link_after 和 create_page 一样。正文太短（多半是要运行 JavaScript 才显示的网页）会先用后台浏览器打开再读，还读不到就报错说明原因。返回新页面的文件夹名、标题、字数，是否因太长截断（约 2.4 万字）。作者要把网页存成笔记时用它；只想看网页内容用 web_fetch。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				url: text('网页的地址（http 或 https）'), // i18n-ignore: for the AI
				parent: text('放在哪个页面下面（文件夹名）；不给就放在最上层'), // i18n-ignore: for the AI
				link: { type: 'boolean', description: '在上级页面里放链到新页面的链接；默认 true' }, // i18n-ignore: for the AI
				link_after: text('链接放在上级页面的哪里：一个标题或一句话里的几个字；不给就放在末尾'), // i18n-ignore: for the AI
			},
			required: ['url'],
		},
		run: (ops, args) => ops.clipUrl(args),
	},
	{
		name: 'web_fetch',
		description: '读一个网页：HTML 转成可读的 Markdown（文章正文、标题、列表、表格、代码、公式，图片和链接是网址），别的文字（JSON、纯文本）照原样。一次给一部分（默认 2.4 万字），带 length（总长）和 next（下一部分从哪开始，传给 offset）。不读本机和内网的地址。读到的字太少会在 note 里说（多半是要运行 JavaScript 的网页）：这时不要猜它写了什么。读过的网页 15 分钟内再读不会重新下载。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				url: text('网页的地址（http 或 https；没写 https:// 会补上）'), // i18n-ignore: for the AI
				offset: { type: 'number', description: '从第几个字符开始（上一次给的 next）' }, // i18n-ignore: for the AI
				limit: { type: 'number', description: '最多给多少字符（默认 24000，最多 48000）' }, // i18n-ignore: for the AI
			},
			required: ['url'],
		},
		run: (ops, args) => ops.webFetch(args),
	},
	{
		name: 'web_search',
		description: '在网上搜索（DuckDuckGo）：每个结果的标题、网址和摘要。要看某个结果的内容，再用 web_fetch 读它的网址。allowed_domains 只要这些网站的结果，blocked_domains 不要这些网站的结果（两个只能给一个；写域名，比如 wikipedia.org，子域名也算）。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				query: text('搜什么'), // i18n-ignore: for the AI
				limit: { type: 'number', description: '最多几个结果，默认 10，最多 25' }, // i18n-ignore: for the AI
				allowed_domains: { type: 'array', items: { type: 'string' }, description: '只要这些网站的结果' }, // i18n-ignore: for the AI
				blocked_domains: { type: 'array', items: { type: 'string' }, description: '不要这些网站的结果' }, // i18n-ignore: for the AI
			},
			required: ['query'],
		},
		run: (ops, args) => ops.webSearch(args),
	},
	{
		name: 'edit_page',
		description: '改一篇页面的正文。一次改多处，用 edits: [{old, new, all?}]（最多 100 条）；一次改一处也可直接给 old 和 new。old 必须与正文完全一致且只出现一次，all: true 可改所有匹配处；new 为空字符串表示删除。整批匹配同一份原文，找不到、有歧义或范围相交就整批取消。一次写入并保留修改前的历史版本，返回改动摘要。正文为空（只有属性）时 old 无可匹配：用 update_page 的 body 整篇替换。属性用 update_page 改。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				slug,
				...pageReplacement,
				edits: pageEdits,
			},
			required: ['slug'],
			oneOf: [
				{ type: 'object', properties: { slug, ...pageReplacement }, required: ['slug', 'old', 'new'], additionalProperties: false },
				{ type: 'object', properties: { slug, edits: pageEdits }, required: ['slug', 'edits'], additionalProperties: false },
			],
		},
		run: (ops, args) => ops.editPage(args),
	},
	{
		name: 'edit_blocks',
		description: '按块改一篇页面的正文：插入、移动、整块替换、改块里几个字、删除。调整顺序用 move，不要删掉再插入。一次可以改多处，全做或全不做；其余部分一个字都不变。在某节或整页的开头、末尾插入不用先读编号；改已有的块先用 read_page 加 blocks: true 读出编号。返回每条改动的新编号 ids，接着改用新的；没改的块旧编号继续能用。页面被别人改过、认不准是哪一块时会拒绝，并在 candidates 里给出现在的编号，挑对的重发。会去掉子页面的块时默认拒绝，要写明 child_pages。不熟悉的块先用 block_guide 查写法。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				slug,
				edits: blockEdits,
				child_pages: { type: 'string', enum: ['keep', 'trash'], description: '改动会去掉子页面的块时怎么办：keep 只去掉块，页面还在；trash 把那些页面（连同下面的）移到回收站。作者没说要删页面就不要写 trash' }, // i18n-ignore: for the AI
			},
			required: ['slug', 'edits'],
		},
		run: (ops, args) => ops.editBlocks(args),
	},
	{
		name: 'move_blocks',
		description: '把一页里的几块或一整节移到另一页，内容原样搬走：用到的脚注、链接定义和图片、附件一起带过去，重名的自动改名；子页面的块移过去，那个页面也跟着挂到另一页下面。两页一起改好，或者都不改。移一整节写 heading；移几块写 id（连续几块再写 through），编号用 read_page 加 blocks: true 读出。放在哪里：to 那一页的 before、after（编号）或 section（标题）加 at，都不写就放在末尾。不要自己在一页删、另一页加。在同一页里移动用 edit_blocks 的 move；要变成新的子页面用 split_page。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				slug,
				to: text('移到哪一页（文件夹名）'), // i18n-ignore: for the AI
				heading: text('移一整节：那个标题的文字（不含 #），有重名时写标题那一块的编号'), // i18n-ignore: for the AI
				id: text('移一块，或连续几块的第一块：编号'), // i18n-ignore: for the AI
				through: text('连续几块的最后一块：编号，和 id 在同一层'), // i18n-ignore: for the AI
				before: text('放在 to 那一页的这一块前面（编号）'), // i18n-ignore: for the AI
				after: text('放在 to 那一页的这一块后面（编号）'), // i18n-ignore: for the AI
				section: text('放进 to 那一页的这一节（标题的文字）'), // i18n-ignore: for the AI
				at: { type: 'string', enum: ['start', 'end'], description: 'section 或整页的开头还是末尾，默认 end' }, // i18n-ignore: for the AI
			},
			required: ['slug', 'to'],
		},
		run: (ops, args) => ops.moveBlocks(args),
	},
	{
		name: 'set_cell',
		description: '改正文里一个 Markdown 表格的一格（写 row、column、value）或几格（写 cells），别的格子和对齐都不动。表格用 table（编号）指明，或者用 section（那一节里只有一个表格；有几个就再用 table: "#2" 说第几个），整页只有一个表格时都不用给。数据库里的值用 set_row_props 改。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				slug,
				table: text('表格的编号（read_page 加 blocks: true，或上一次改完返回的 table）；写 #2 是那一节或整页的第 2 个表格'), // i18n-ignore: for the AI
				section: text('表格所在的那一节的标题'), // i18n-ignore: for the AI
				row: text('那一行第一格的文字，或第几行的数字：1 是表头下面的第一行，0 是表头；第一格本身是数字、分不清时写 #2 表示第 2 行'), // i18n-ignore: for the AI
				column: text('表头的文字，或第几列的数字（从 1 数）；分不清时写 #2'), // i18n-ignore: for the AI
				value: text('这一格的新内容（Markdown）；竖线不用转义，换行会写成 <br>，空字符串是清空'), // i18n-ignore: for the AI
				cells: { type: 'array', minItems: 1, maxItems: MAX_PAGE_EDITS, description: '一次改这个表格的几格，代替 row、column、value：[{"row": "HF", "column": "能量", "value": "-76.4"}]，按顺序，全做或全不做', items: { type: 'object', properties: { row: { type: 'string' }, column: { type: 'string' }, value: { type: 'string' } }, required: ['row', 'column', 'value'], additionalProperties: false } }, // i18n-ignore: for the AI
			},
			required: ['slug'],
		},
		run: (ops, args) => ops.setCell(args),
	},
	{
		name: 'create_database',
		description: '新建一个数据库（像 Notion 的）：它自己是一个页面（type: database），它下面的页面就是各行，再用 create_page（parent 给这个数据库）加行。给了 parent 就放在那个页面下面，并在那一页末尾放一个显示它的块（show: false 就不放，成了一个整页的数据库）。columns 是列：每列 {"name": 列名, "type": text|number|select|multi|date|checkbox|url, "options": [单选/多选的选项]}。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				title: text('数据库的名字'), // i18n-ignore: for the AI
				parent: text('放在哪个页面下面（文件夹名）；不给就放在最上层'), // i18n-ignore: for the AI
				columns: { type: 'array', items: { type: 'object' }, description: '列，按顺序；标题列不用写（每行的标题就是页面标题）' }, // i18n-ignore: for the AI
				slug: text('指定文件夹名（小写字母、数字、连字符）；一般不用给'), // i18n-ignore: for the AI
				show: { type: 'boolean', description: '在 parent 那一页末尾放一个显示它的块；默认 true' }, // i18n-ignore: for the AI
			},
			required: ['title'],
		},
		run: (ops, args) => ops.createDatabase(args),
	},
	// The three below take their shape from Ramet's read_collection, set_props, edit_collection
	// (third_party/Ramet: packages/server/src/mcp/tools/collections.mjs).
	{
		name: 'read_database',
		description: '读一个数据库：它的列（名字、类型、单选/多选的选项）、视图（各自的 id、名字、类型、筛选 filter 和带「或」的 filterGroup（两个都要满足）、排序 sorts、看板的分组 group、表格和时间线的分组 tableGroup、日历和时间线按的日期列 calendarBy 和结束日期列 endBy、图表画的是什么 chart、不显示的列 hidden……，没写的就是默认），和各行（每行是数据库下面的一个页面：文件夹名 slug、标题、props 里各列的值）。不给 view 就读全部行、按页面树的顺序；给 view 按那个视图的筛选和排序读。也可以临时筛选：where 是条件列表（同时满足），每条 {"column": 列名, "op": 运算, "value": 值}，列名可以是「标题」；op 用 contains、not-contains、is、is-not、gt、lt、ge、le（数字）、before、after（日期）、any、none（单选/多选里有没有其中一个，value 写列表）、checked（勾选，value 写 true/false）、empty、not-empty，也可以写 = != > < >= <= 包含 不包含 为空 不为空；日期的值除了 YYYY-MM-DD，还能写 today、yesterday、tomorrow、past-7-days、next-7-days、this-week、this-month（按当天算，配 is、before、after）；要「或」时，列表里的一条写成条件组 {"match": "any"（满足一条就行）或 "all"（都要满足）, "rules": [条件…]}，组里还能再放一层组；sort 是 [{"column": 列名, "dir": "asc" 或 "desc"}]，换掉视图的排序；query 是在标题和各列的值里找的字。默认最多 50 行（最多 200），还有更多时带 next，传给 offset 接着读。数据库大时用条件筛，不要一页页翻。每行的正文用 read_page 读；改值用 set_row_props，改列、改视图、加删行用 edit_database，把行移到别的数据库用 move_page。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				database: text('数据库页面的文件夹名（type: database 的页面）；给一个只显示了一个数据库的页面也行'), // i18n-ignore: for the AI
				view: text('按哪个视图读：视图的名字或 id；不给就读全部行'), // i18n-ignore: for the AI
				where: { type: 'array', description: '临时条件（同时满足），叠加在视图的筛选上；要「或」用条件组 {match, rules}', items: { type: 'object', properties: { column: { type: 'string' }, op: { type: 'string' }, value: {}, match: { type: 'string', enum: ['any', 'all'] }, rules: { type: 'array', items: { type: 'object' } } } } }, // i18n-ignore: for the AI
				sort: { type: 'array', description: '临时排序，换掉视图的排序', items: { type: 'object', properties: { column: { type: 'string' }, dir: { type: 'string', enum: ['asc', 'desc'] } }, required: ['column'] } }, // i18n-ignore: for the AI
				query: text('在标题和各列的值里找的字（不分大小写）'), // i18n-ignore: for the AI
				offset: { type: 'integer', minimum: 0, description: '从第几行开始（上一次给的 next）' }, // i18n-ignore: for the AI
				limit: { type: 'integer', minimum: 1, maximum: 200, description: '最多几行，默认 50' }, // i18n-ignore: for the AI
			},
			required: ['database'],
		},
		run: (ops, args) => ops.readDatabase(args),
	},
	{
		name: 'set_row_props',
		description: '改数据库里一行或几行的值（同一个数据库，一次最多 100 行），也可以改一行的标题（只改一行时给 title）。props 的键是列名（read_database 给出的），值按列的类型写：数字写数，勾选写 true/false，日期写 YYYY-MM-DD，单选写一个选项名，多选写选项名的列表，文字和网址写字；写 null 或空字符串清空这一列的值。单选/多选写了还没有的选项，会把它加成这一列的选项。有一个值不对（没有这一列、数字列写了字、日期格式不对……）就一行都不改，并说明原因。和作者在表格里改一格一样写进页面（改之前的版本存进历史），RetainNote 里开着的数据库跟着更新。只改 props 里写到的列，别的列不动。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				rows: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'string' }, description: '要改的行：行的页面文件夹名（read_database 给出的 slug）' }, // i18n-ignore: for the AI
				database: text('这些行所在的数据库；可以不给，给了就核对，不在里面就不改'), // i18n-ignore: for the AI
				props: { type: 'object', description: '列名 → 新的值；null 清空' }, // i18n-ignore: for the AI
				title: text('新标题；只能在改一行时给'), // i18n-ignore: for the AI
			},
			required: ['rows'],
		},
		run: (ops, args) => ops.setRowProps(args),
	},
	{
		name: 'edit_database',
		description: '改一个数据库的结构（列、视图），也能加行、删行（只改值用 set_row_props）。ops 是按顺序做的步骤（后面的步骤看得到前面刚加的列），有一步不行就整批不改，并说是第几步、为什么：{"op": "add_column", "name": 列名, "type": text|number|select|multi|date|checkbox|url, "options": [单选/多选的选项], "after": 放在哪一列后面} 加列；{"op": "rename_column", "column": 原名, "name": 新名} 改列名（视图里的筛选、排序、分组跟着改，各行的值跟着搬）；{"op": "remove_column", "column": 列名} 删列（各行这一列的值也删掉，可以从页面的历史版本找回）；{"op": "set_type", "column": 列名, "type": 新类型, "options"?: [...]} 改列的类型（各行的值换成新类型，换不了的清空；改成单选/多选时各行已有的值成为选项）；{"op": "add_options", "column": 列名, "options": [...]} 给单选/多选加选项；{"op": "add_view", "name": 视图名, "type": table|board|gallery|calendar|timeline|list|chart, "after"?: 放在哪个视图后面} 加视图（表格、看板、画廊、日历、时间线、列表、图表，不给 type 是表格），{"op": "update_view", "view": 视图的名字或 id, "name"?: 新名字, "type"?: 新类型} 改视图，{"op": "remove_view", "view": 视图的名字或 id} 删视图（各行不受影响，最后一个视图不能删）。add_view、update_view 还能给这些设置，没给的不动，给了就整个换掉：where 筛选、sort 排序（写法同 read_database 的 where、sort，条件组也行，[] 是清空；视图里的筛选值要对得上：数字、日期、已有的选项）；group 按哪一列分组（单选或勾选列；表格写 null 不分组，时间线同表格；看板必须有，画廊、日历、列表、图表没有）；columns 只显示这些列，或 hidden 不显示这些列（二选一）；wrap 换行显示的列；widths {列名: 像素}；calcs {列名: 表格底部的计算，如 sum、average、count、filled、checked}；openAs 行的打开方式 peek（侧边）|page（整页）；cover 画廊卡片的图 "page"（页面里的图）|"none"|{"column": 网址列}；cardSize 画廊卡片 small|medium|large；calendarBy 日历、时间线按哪个日期列，也就是开始日期（不给用第一个日期列；没有日期列先用 add_column 加）；chart 图表画什么（和别的设置一样整个换掉）：{"kind": column 竖柱（不给就是它）|bar 横条|line 折线|donut 环形|scatter 散点, "x": 按哪一列分组（也能写「标题」，每行一根）, "by": x 是日期列时 day|week|month（不给就是它）|year，是数字列时 "value"（每个值）或每段的宽度（不给自动分段）, "calc": count 行数（不给就是它）|sum|average|median|min|max（环形只有 count、sum）, "y": calc 算的数字列, "series": 再按哪一列分成几个系列（单选、多选、勾选、文本）, "grouped": true 系列并排（不给是堆叠）, "hideEmpty": true 不画没填的行, "logY": true 纵轴用对数}；散点的 x、y 是两个数字列（比如耗时对误差），一行一个点，还能给 series、logX、logY；endBy 结束日期是哪个日期列（不给或 null 就每行只占一天，和 calendarBy 不能是同一列；开始和结束是两列，各存一个日期）；timelineScale 时间线的刻度 week|month|quarter|year（默认 month）；timelineTitles 时间线左边的标题栏，false 收起；{"op": "rename", "title": 新名字} 改数据库的名字；{"op": "add_row", "title": 标题, "props": {列名: 值}} 加一行（排在最后，值的写法同 set_row_props）；{"op": "remove_row", "row": 行的文件夹名} 删一行（移到回收站，30 天内能用 restore_page 恢复）。和作者在表格里改一样写进页面（改之前的版本存进历史），RetainNote 里开着的数据库跟着更新。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				database: text('数据库页面的文件夹名；给一个只显示了一个数据库的页面也行'), // i18n-ignore: for the AI
				ops: { type: 'array', minItems: 1, maxItems: 100, description: '按顺序做的步骤，见工具说明', items: { type: 'object', properties: { op: { type: 'string', enum: ['add_column', 'rename_column', 'remove_column', 'set_type', 'add_options', 'add_view', 'update_view', 'remove_view', 'rename', 'add_row', 'remove_row'] } }, required: ['op'] } }, // i18n-ignore: for the AI
			},
			required: ['database', 'ops'],
		},
		run: (ops, args) => ops.editDatabase(args),
	},
	{
		name: 'update_page',
		description: '改一个页面：body 换掉整个正文；title、description、tags、icon 改属性；props 改它在数据库里那一行的值。改之前的版本存进它的历史版本；RetainNote 里开着这篇时，作者会看到改动并逐处接受或拒绝。用同一份内容再调一次是安全的：内容已与要求相同则不重复写入、不重复存历史。返回 slug、address（页面地址）、revision（保存后的版本）、modified（修改时间，毫秒）和 problems。不熟悉的块先用 block_guide 查写法。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				slug,
				body: text('新的正文 Markdown（属性之后的全部内容）'), // i18n-ignore: for the AI
				title: text('标题'), // i18n-ignore: for the AI
				description: text('简介'), // i18n-ignore: for the AI
				tags: { type: 'array', items: { type: 'string' }, description: '标签' }, // i18n-ignore: for the AI
				icon: text('图标，一个 emoji；空字符串去掉'), // i18n-ignore: for the AI
				heroImage: text('封面图，这一页里的路径，例如 ./img/cover.webp（先用 add_file 放进来）；空字符串去掉'), // i18n-ignore: for the AI
				props: { ...props, description: `${props.description}；只改给出的列，值写 null 去掉这一列的值` }, // i18n-ignore: for the AI
			},
			required: ['slug'],
		},
		run: (ops, args) => ops.updatePage(args),
	},
	{
		name: 'move_page',
		description: '把页面放到另一个页面下面（parent），或放到最上层（parent 为空）；给了 before 或 after（同一个上级下面的页面）就排在它前面或后面。不能放到它自己或它下面的页面下面。一次移几页用 slugs（按这个顺序排在一起，有一页不能移就都不移）。也用它把行移到另一个数据库（parent 给那个数据库），或把普通页面移进数据库成为一行（没给 before、after 就排在最后）：值按列名对应，同名的列带着值，类型不同的能不丢东西地换就换（换不了的照原样留着），单选/多选里那边没有的选项会加上；那边没有的列，值不会丢，留在页面里，返回的 without 写着是哪几列（一次移几页时按页面写），那边以后加了同名的列就显示。移到普通页面下面，值也都留在页面里。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: { slug, slugs: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'string' }, description: '一次移几页：它们的文件夹名，按要排的先后；和 slug 二选一' }, parent: text('上级页面的文件夹名；空字符串是最上层'), before: text('排在这一页前面'), after: text('排在这一页后面') }, // i18n-ignore: for the AI
		},
		run: (ops, args) => ops.movePage(args),
	},
	{
		name: 'rename_page',
		description: '改页面的文件夹名（也就是网址）；别的页面里指向它的链接跟着改。已经发布的页面改名后旧网址会失效。', // i18n-ignore: for the AI
		input: { type: 'object', properties: { slug, to: text('新的文件夹名') }, required: ['slug', 'to'] }, // i18n-ignore: for the AI
		run: (ops, args) => ops.renamePage(args),
	},
	{
		name: 'duplicate_page',
		description: '复制一页，和界面里的「复制一份」一样：正文、属性、图片和其他文件都复制到一个新文件夹（原文件夹名加 -copy），原页不变。新页是草稿，日期是今天，标题默认是原标题加「（副本）」，放在同一个上级下面。只复制这一页，不带它下面的页面；所以复制数据库只有列和视图，没有各行。返回新页的 slug、address、revision。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				slug,
				title: { ...text('新页的标题；不给就是原标题加「（副本）」'), minLength: 1 }, // i18n-ignore: for the AI
				parent: text('放到哪个页面下面（文件夹名），会像 move_page 那样在那一页末尾放链接；空字符串是最上层；不给就和原页同一个上级，不放链接'), // i18n-ignore: for the AI
			},
			required: ['slug'],
		},
		run: (ops, args) => ops.duplicatePage(args),
	},
	{
		name: 'split_page',
		description: '转成子页面：把某个标题开始的一节（到下一个同级或更高级的标题为止）变成这一页下面的新页面，标题作新页面的标题，用到的图片数据一起复制，原处留一条指向它的链接。', // i18n-ignore: for the AI
		input: { type: 'object', properties: { slug, heading: text('那个标题的文字（不含 #）') }, required: ['slug', 'heading'] }, // i18n-ignore: for the AI
		run: (ops, args) => ops.splitPage(args),
	},
	{
		name: 'merge_page',
		description: '并入上级页面：把这一页的正文作为一节放回上级页面（替换上级里指向它的那条链接，没有就接在末尾），它下面的页面挂到上级下面，指向它的链接改指向上级，它自己移到回收站。', // i18n-ignore: for the AI
		input: { type: 'object', properties: { slug }, required: ['slug'] },
		run: (ops, args) => ops.mergePage(args),
	},
	{
		name: 'delete_page',
		description: '把页面移到回收站（30 天内能用 restore_page 恢复）。children 为 delete（默认）时连同它下面的页面一起；为 lift 时只删这一页，下面的页面挂到它的上级下面。', // i18n-ignore: for the AI
		input: { type: 'object', properties: { slug, children: { type: 'string', enum: ['delete', 'lift'], description: '它下面的页面怎么办' } }, required: ['slug'] }, // i18n-ignore: for the AI
		run: (ops, args) => ops.deletePage(args),
	},
	{
		name: 'list_trash',
		description: '回收站里的页面。', // i18n-ignore: for the AI
		input: { type: 'object', properties: {} },
		run: (ops) => ops.listTrash(),
	},
	{
		name: 'restore_page',
		description: '从回收站恢复一个页面。', // i18n-ignore: for the AI
		input: { type: 'object', properties: { trashed: text('list_trash 或 delete_page 给出的 trashed') }, required: ['trashed'] }, // i18n-ignore: for the AI
		run: (ops, args) => ops.restorePage(args),
	},
	{
		name: 'check_page',
		description: '发布前检查：查属性和图片、页面链接、公式、文献双向引用、widget 的 @file、上级页面，以及可信构建插件注册的静态规则。error 会阻止发布，warning 会显示提醒；ok 为 true 就是能发布（没有 error）。', // i18n-ignore: for the AI
		input: { type: 'object', properties: { slug }, required: ['slug'] },
		run: (ops, args) => ops.checkPage(args),
	},
	{
		name: 'block_guide',
		description: '查页面里的块怎么写：格式、全部参数、能照抄的例子、常见错误、和相近的块怎么选。不给 kind 返回全部种类，每种一行；kind 写名字或代码块语言，如「分子」「xyz」「表格」「提示块」「小程序」。写不熟悉的块之前先查它，不要去翻 RetainNote 的源码或安装目录。', // i18n-ignore: for the AI
		positional: 'kind',
		input: { type: 'object', properties: { kind: text('哪种块：中文名、英文名或代码块语言；不给就列出全部') } }, // i18n-ignore: for the AI
		run: (ops, args) => ops.blockGuide(args),
	},
	{
		name: 'preview_page',
		description: '用文字预览页面：逐块给出开始的行号、标题、段落、页面链接、图、公式、表格、代码块和交互模块。分子等自带的块说明读不读得出来、能不能画、哪个参数写错了；HTML 说明编辑器里和博客上各怎样、会去掉什么；写着「要在页面里看」的是这里验不了的。citations 列出该块实际显示的文献编号和对应引用键，编号按整篇文章计算。mathWarnings 给出 KaTeX 和公式标签问题的位置。第一页另带全篇发布检查的 issues。长页面一次给 200 块，带 next（下次传给 from 的起始行）。用 check_widgets 验证交互模块实际运行。', // i18n-ignore: for the AI
		input: { type: 'object', properties: { slug, from: { type: 'integer', description: '从这一行开始看（上次给的 next）' } }, required: ['slug'] }, // i18n-ignore: for the AI
		run: (ops, args) => ops.previewPage(args),
	},
	{
		name: 'check_widgets',
		description: '把页面里的交互模块（```widget）在后台的浏览器里真的运行一遍，和 RetainNote、博客里一样（读文章里的数据文件）：每个模块的报错（errors，line 是模块自己源码的第几行，@file 的就是那个文件的第几行）、控制台里别的错（console）、画出来多高（height）、按 fence 的 fixed-height 固定高运行时带 fixedHeight，内容放不下要滚动时带 scrolls（多出多少像素，截图里看不到）、缩到 320px 宽时横向溢出多少像素（overflow320，有才报）、显示的字（shows.text）、画布几个、其中几个是空的（shows.blankCanvases：一笔没画，多半是脚本在画之前就出错了）、一张截图（picture，png 文件的路径，用读图片的办法看它）。写完或改完交互模块就用它验，不要自己开浏览器、截图、写桩测试；作者说模块空白、不对时也先用它。widget 是第几个（从 1 数），不填就全部。要验按钮、滑块、勾选之后的样子，给 steps（同时给 widget）：加载完后按顺序一步步做，像作者那样点、拖、勾，每步之后告诉你显示的字、这一步新出的错和一张截图；不要为了验某一步去改模块的代码（比如把初始的步数改成 4），用 steps 点过去。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				slug,
				widget: { type: 'integer', description: '第几个交互模块（从 1 数），不填就全部；给 steps 时要填' }, // i18n-ignore: for the AI
				steps: {
					type: 'array',
					description: '加载完后按顺序做的步骤，每步一个对象，只写一种：{"click":"选择器"} 点它；{"set":"选择器","value":3} 把滑块、输入框、下拉框设成这个值（像拖动、输入那样通知模块）；{"check":"选择器"} / {"uncheck":"选择器"} 勾上、取消勾选；{"press":"ArrowRight","on":"选择器"} 按一个键（on 不填就按在页面上）；{"wait":800} 等多少毫秒（动画，最多 10000）。选择器是模块页面里的 CSS 选择器，也可以写 text=下一步（按显示的字找）、button >> nth=2（第三个）。最多 30 步；有一步做不成就停下并说为什么', // i18n-ignore: for the AI
					items: { type: 'object' },
				},
			},
			required: ['slug'],
		},
		run: (ops, args) => ops.checkWidgets(args),
	},
	{
		name: 'publish_page',
		description: '发布：先做发布前检查，有 error 就不发布；草稿改成已发布；文件夹名还是自动起的就按标题改成可读的网址（链接跟着改）。推送到 GitHub 之后网站才更新。', // i18n-ignore: for the AI
		input: { type: 'object', properties: { slug }, required: ['slug'] },
		run: (ops, args) => ops.publishPage(args),
	},
	{
		name: 'unpublish_page',
		description: '撤回发布：改回草稿，下次构建后从博客上消失。', // i18n-ignore: for the AI
		input: { type: 'object', properties: { slug }, required: ['slug'] },
		run: (ops, args) => ops.unpublishPage(args),
	},
	{
		name: 'commit_page',
		description: '把这一页的文件夹提交到 git（连同已经删掉的页面的文件夹），不推送。', // i18n-ignore: for the AI
		input: { type: 'object', properties: { slug, message: text('提交说明') }, required: ['slug', 'message'] }, // i18n-ignore: for the AI
		run: (ops, args) => ops.commitPage(args),
	},
	{
		name: 'git_status',
		description: 'git 里还没提交的页面：changed 是有改动的页面（new 为新页面），vanished 是已经删掉的页面。给了 slug 就只说这一页：new、modified、vanished 或 clean（没有改动）。', // i18n-ignore: for the AI
		input: { type: 'object', properties: { slug: text('只看这一页（文件夹名）') } }, // i18n-ignore: for the AI
		run: (ops, args) => ops.gitStatus(args),
	},
	{
		name: 'list_history',
		description: '一个页面存下的历史版本（写作时每 10 分钟自动存的，每次被外部改动前、恢复前存的），新的在前。', // i18n-ignore: for the AI
		input: { type: 'object', properties: { slug }, required: ['slug'] },
		run: (ops, args) => ops.listHistory(args),
	},
	{
		name: 'read_history',
		description: '读一个历史版本的完整 Markdown。', // i18n-ignore: for the AI
		input: { type: 'object', properties: { slug, name: text('list_history 给出的 name') }, required: ['slug', 'name'] }, // i18n-ignore: for the AI
		run: (ops, args) => ops.readHistory(args),
	},
	{
		name: 'restore_history',
		description: '把一页的正文恢复成 list_history 里的某一版。只换正文：标题、标签、上级、顺序、草稿状态、数据库里的值都保持现在的。恢复前先把现在的版本存进历史，返回的 kept 就是它，再用它恢复一次就能退回来。正文本来就一样时不写入（restored 为 false）。恢复时页面正被别处改动会拒绝，什么都不写，重新读过再试。先用 read_history 看清楚是不是要的那一版。', // i18n-ignore: for the AI
		input: { type: 'object', properties: { slug, name: text('list_history 给出的 name') }, required: ['slug', 'name'] }, // i18n-ignore: for the AI
		run: (ops, args) => ops.restoreHistory(args),
	},
	{
		name: 'page_changes',
		description: '一页改了什么：现在的正文和属性，和以前的一版逐行比。不给 since、name 就和最近存的一版比。since 给一个时间，和那以后最早存的一版比（每次被 AI 或外部改动前存一版，自己写时约每 10 分钟存一版，所以是近似的）。返回比的是哪一版（from）、加了几行、删了几行，和每处改动：line 是现在的行号，removed、added 是去掉和加上的行。', // i18n-ignore: for the AI
		input: { type: 'object', properties: { slug, since: text('从什么时候起：YYYY-MM-DD 或 ISO 时间'), name: text('和哪一版比：list_history 给出的 name') }, required: ['slug'] }, // i18n-ignore: for the AI
		run: (ops, args) => ops.pageChanges(args),
	},
	{
		name: 'list_pending_review',
		description: '列出作者还没看过的、AI 改过的页面（待看）：每页带改动的文件、是谁改的和时间。给 slug 只看这一页是否还在待看（pending）。要 RetainNote 开着（关着时这份名单不会更新）。编辑器里逐处接受/拒绝的状态报不出来，这里只有“看过没有”。', // i18n-ignore: for the AI
		input: { type: 'object', properties: { slug: text('只看这一页（文件夹名）') } }, // i18n-ignore: for the AI
		run: (ops, args) => ops.listPendingReview(args),
	},
	{
		name: 'search_drive',
		description: '在资料库（作者选的本地文件夹，放论文、数据等）里按文件名和文字找文件；给出资料库的路径和每个文件在里面的路径。', // i18n-ignore: for the AI
		input: { type: 'object', properties: { query: text('要找的字'), limit: { type: 'number', description: '最多几个，默认 30' } }, required: ['query'] }, // i18n-ignore: for the AI
		run: (ops, args) => ops.searchDrive(args),
	},
	{
		name: 'add_file',
		description: '给一页放一个附件：文字内容（content，CSV、HTML、SVG、xyz、脚本……）或公开网址上的文件（url，图片、PDF、表格……，最大 50 MB）。图片放进 img/，别的放进 assets/。同名的不会被盖掉，新的名字后面加编号；replace: true 才换掉旧的（旧的存进文件历史）。只放文件，不改正文：返回 path 和 markdown（放进正文的写法），再用 edit_blocks 或 edit_page 放到要的位置。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				slug,
				name: text('文件名，带扩展名，例如 能量.csv；给 url 时可以不写'), // i18n-ignore: for the AI
				content: { type: 'string', maxLength: 1_000_000, description: '文件的全部文字（UTF-8）；和 url 二选一' }, // i18n-ignore: for the AI
				url: text('文件的网址（http、https，不能是本机或内网）；和 content 二选一'), // i18n-ignore: for the AI
				replace: { type: 'boolean', description: '有同名文件时换掉它，默认 false' }, // i18n-ignore: for the AI
			},
			required: ['slug'],
		},
		run: (ops, args) => ops.addFile(args),
	},
	{
		name: 'list_files',
		description: '页面的附件（页面文件夹 img/、assets/ 里的文件：表格、PDF、分子、日志、图片……）。给 slug 列出这一页的；不给 slug 时按文件名 name 在所有页面里找。每个文件给出路径、种类、大小（字节）、修改时间（毫秒）和 used（正文第几行用到它，空列表是没用到）。找附件用它，不要在硬盘上搜。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				slug: text('只列这一页（文件夹名）的'), // i18n-ignore: for the AI
				name: text('文件名里的字：空格隔开的几个词都要有，不分大小写、全角半角和空格；可以带扩展名，比如 .xlsx'), // i18n-ignore: for the AI
				offset: { type: 'integer', minimum: 0, description: '跳过前几个（上一次给的 next）' }, // i18n-ignore: for the AI
				limit: { type: 'integer', minimum: 1, maximum: 200, description: '最多几个，默认 50' }, // i18n-ignore: for the AI
			},
		},
		run: (ops, args) => ops.listFiles(args),
	},
	{
		name: 'search_files',
		description: '在页面附件的内容里找字（表格、Word、PPT、PDF、文本、日志、分子文件），空格隔开的几个词都要有。每个文件给出页面、路径、命中几行（matches）和前几行：line 是行号，可作 read_page_file 的 offset；表格给所在的工作表 sheet。indexing 为 true 表示还没读完，这时没找到不等于没有；unread 是读不了的文件和原因。按文件名找用 list_files；资料库里的文件用 search_drive。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				query: text('要找的字'), // i18n-ignore: for the AI
				slug: text('只找这一页（文件夹名）的附件'), // i18n-ignore: for the AI
				offset: { type: 'integer', minimum: 0, description: '跳过前几个文件（上一次给的 next）' }, // i18n-ignore: for the AI
				limit: { type: 'integer', minimum: 1, maximum: 100, description: '最多几个文件，默认 20' }, // i18n-ignore: for the AI
			},
			required: ['query'],
		},
		run: (ops, args) => ops.searchFiles(args),
	},
	{
		name: 'read_page_file',
		description: '读一个页面附件的内容，不用自己写脚本。表格（xlsx、xls、ods、csv、tsv）按工作表给出行数 rowCount、列数 columnCount、表头 header 和各行 rows：数字是原来的精度，公式是算好的值，日期写成 YYYY-MM-DD，空单元格是 null（行尾的省略），空行是 []，合并的单元格只有第一格有值（范围在 merges）。PDF、Word、PPT 给文字；文本、日志、分子文件（xyz、sdf、mol、gjf……）给原文。一次给一部分，next 不是 null 就传给 offset 接着读。图片只给尺寸；读不了的给原因。file 是它的绝对路径。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				slug,
				path: text('附件的路径，比如 assets/数据.xlsx（list_files 给出的）；只写文件名也行，要在这一页里不重名'), // i18n-ignore: for the AI
				sheet: text('只读这个工作表（名字）；不给就读每个没隐藏的'), // i18n-ignore: for the AI
				range: text('表格：只要这个范围，比如 B2:D20、A:C、2:10'), // i18n-ignore: for the AI
				offset: { type: 'integer', minimum: 1, description: '从第几行开始（从 1 数；表格是工作表里的行号），上一次给的 next' }, // i18n-ignore: for the AI
				limit: { type: 'integer', minimum: 1, description: '最多几行；表格默认 200，最多 1000' }, // i18n-ignore: for the AI
			},
			required: ['slug', 'path'],
		},
		run: (ops, args) => ops.readPageFile(args),
	},
	{
		name: 'read_conversation',
		description: '读 RetainNote 里的一个 AI 对话（chats/<id>/）最近几轮：作者说的话、AI 的回答（每轮最后说的那段），还有对话里记下的通知。「助手」对话里的通知说「关于对话 chat-…」时，用它看那个对话做了什么。只读。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				id: text('对话的 id，比如 chat-20261123-101500'), // i18n-ignore: for the AI
				turns: { type: 'number', description: '最近几轮，默认 3，最多 20' }, // i18n-ignore: for the AI
			},
			required: ['id'],
		},
		run: (ops, args) => ops.readConversation(args),
	},
	{
		name: 'tell_author',
		alias: 'tell',
		positional: 'title',
		description: '主动告诉作者一件事：放进 RetainNote 的「消息」；作者不在电脑前时也发到作者的 QQ。只在这些时候用：作者让你做完或有结果时告诉他；一个长任务做完了、出错了或卡住要作者来定。普通的回答不要用（作者在看着对话）。有频率限制：同一个对话每分钟最多一条，一天一共最多 20 条。要 RetainNote 开着。', // i18n-ignore: for the AI
		input: {
			type: 'object',
			properties: {
				title: text('一句话：什么事（手机上先看到的就是它）'), // i18n-ignore: for the AI
				body: text('细节，Markdown，短一点（几行）'), // i18n-ignore: for the AI
				urgent: { type: 'boolean', description: 'true：作者的免打扰时间也马上发。只给真急的事' }, // i18n-ignore: for the AI
				conversation: text('关于哪个对话（id）；不写就是你所在的这个对话'), // i18n-ignore: for the AI
			},
			required: ['title'],
		},
		run: (ops, args) => ops.tellAuthor(args),
	},
	{
		name: 'list_apps',
		description: '列出作者的小程序（apps/ 下）：名字、文件夹、是一页网页还是项目（项目的代码在 app.json 或 app.local.json 的 dev.cwd）、它给文章提供的块（```块名）。改小程序照技能 retainnote-mini-apps。', // i18n-ignore: for the AI
		input: { type: 'object', properties: {} },
		run: (ops) => ops.listApps(),
	},
	{
		name: 'app_status',
		description: '查看小程序页面是否已打开并连上桥接（pageOpen）、最近的页面布局尺寸（layout）、开发服务器状态（单页应用为 not-required）、托管后端健康状态、最近的进程输出、桥接调用及页面错误。layout 包含同源页面 CSS 视口、文档滚动尺寸、DPR 和 visualViewport.scale。要 RetainNote 开着。', // i18n-ignore: for the AI
		input: { type: 'object', properties: { id: text('小程序的文件夹名（apps/<文件夹名>）') }, required: ['id'] }, // i18n-ignore: for the AI
		run: (ops, args) => ops.appStatus(args),
	},
	{
		name: 'list_repos',
		description: '列出「代码仓库」里的仓库（作者的 git 仓库：RetainNote 自己的在 repos/，加上作者添加的本机仓库）：id、名字、路径、说明、分支、最近一次提交、没提交的改动数、语言。要在某个仓库里干活，cd 到它的路径（路径里的 ~ 是家目录）。', // i18n-ignore: for the AI
		input: { type: 'object', properties: {} },
		run: (ops) => ops.listRepos(),
	},
	{
		name: 'add_repo',
		description: '把本机已有的一个 git 仓库加进「代码仓库」（只记下它的路径，文件夹不动）。给仓库里任何一个文件夹都行，可以用 ~；不是 git 仓库会说。不知道在哪就先用 found: true 列出常见位置（~/Code 等，往下两层）还没加的仓库。', // i18n-ignore: for the AI
		input: { type: 'object', properties: { path: text('仓库的路径，比如 ~/Code/resume'), found: { type: 'boolean', description: 'true：不加，只列出常见位置里还没加的仓库' } } }, // i18n-ignore: for the AI
		run: (ops, args) => ops.addRepo(args),
	},
	{
		name: 'create_repo',
		description: '在「代码仓库」里新建一个 RetainNote 自己的仓库：repos/<name>/，带 git、README（写上 description）和第一次提交。之后把代码写进它的路径（list_repos 给出），而不是写进笔记。', // i18n-ignore: for the AI
		input: { type: 'object', properties: { name: text('仓库名：文字、数字和 . _ -'), description: text('一句话说明它是做什么的') }, required: ['name'] }, // i18n-ignore: for the AI
		run: (ops, args) => ops.createRepo(args),
	},
	{
		name: 'remove_repo',
		description: '把一个加进来的本机仓库从「代码仓库」的列表里拿掉（文件夹不动，不删任何东西）。RetainNote 自己的仓库不能这样删。', // i18n-ignore: for the AI
		input: { type: 'object', properties: { id: text('list_repos 给出的 id') }, required: ['id'] }, // i18n-ignore: for the AI
		run: (ops, args) => ops.removeRepo(args),
	},
];

// A parameter an operation does not have is refused, not left aside: `content` for `body` would make an empty page and
// say it is done. (The command line says so of a flag before this.)
for (const operation of OPERATIONS) {
	const { run } = operation;
	operation.run = async (ops, args) => {
		const allowed = Object.keys(operation.input.properties);
		const strange = Object.entries(args ?? {}).filter(([key, value]) => value !== undefined && !allowed.includes(key)).map(([key]) => key);
		if (strange.length) {
			throw Object.assign(new Error(t('{operation} 没有参数 {names}，什么都没做', { operation: operation.name, names: strange.join(t('、')) })), {
				code: 'INVALID_ARGUMENTS', statusCode: 400, hint: allowed.length ? t('能用的参数：{allowed}', { allowed: allowed.join(t('、')) }) : t('它不要参数'),
			});
		}
		return run(ops, args);
	};
}

/** The command-line name of an operation: `list_pages` → `list-pages`. */
export const commandName = (name) => name.replaceAll('_', '-');

/** Operations that change nothing. */
const READS = new Set([
	'list_pages', 'page_tree', 'read_page', 'search_pages', 'search_passages', 'semantic_search', 'backlinks', 'list_templates', 'web_fetch', 'web_search',
	'read_database', 'list_trash', 'check_page', 'block_guide', 'preview_page', 'check_widgets', 'git_status', 'list_history', 'read_history', 'page_changes',
	'list_pending_review', 'search_drive', 'list_files', 'search_files', 'read_page_file', 'read_conversation', 'list_apps', 'app_status', 'list_repos',
]);
/** Those that take away or write over something there, or undo what others see: a client may ask before them. */
const DESTRUCTIVE = new Set(['update_page', 'delete_page', 'merge_page', 'rename_page', 'edit_database', 'restore_history', 'publish_page', 'unpublish_page', 'remove_repo', 'add_file']);
/** Those that done twice alike leave what done once does. */
const IDEMPOTENT = new Set(['update_page', 'set_cell', 'set_row_props', 'restore_history', 'publish_page', 'unpublish_page']);
/** Those that reach beyond this computer. */
const OPEN_WORLD = new Set(['web_fetch', 'web_search', 'clip_url', 'add_file', 'tell_author']);

/** What an operation may do, as MCP says it of a tool (`annotations`). */
export function hintsOf(name) {
	const readOnlyHint = READS.has(name);
	return { readOnlyHint, ...(readOnlyHint ? {} : { destructiveHint: DESTRUCTIVE.has(name), idempotentHint: IDEMPOTENT.has(name) }), openWorldHint: OPEN_WORLD.has(name) };
}
