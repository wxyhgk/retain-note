import * as XLSX from 'xlsx';

/**
 * The things the AI is asked to do in its trial (notify/daily-trial.mjs), each in a notebook made for it (trial-child.mjs): the
 * pages there (`pages`: folder name → title and body), the files beside them (`files`), what else is made by the
 * operations first (`seed`), the page open (`open`), what the author would say (`ask`), how many calls a straight way
 * takes (`steps`: more than twice as many is a detour), and what must be true after (`check`: `[what went wrong if
 * false, whether it is so]`). All of it is made up: nothing of the author's.
 *
 * What a check says goes into the report as it is, so it says what is wrong, not what was looked for.
 *
 * @typedef {object} After what a check looks at
 * @property {(slug: string) => string | null} body a page's Markdown now (its properties aside); gone: null
 * @property {Array<{ slug: string, title: string, parent: string, type?: string }>} pages the pages there now
 * @property {Array<{ slug: string, title: string, parent: string, type?: string }>} made those not there before
 * @property {string} answer what the AI said last
 * @property {(slug: string) => Promise<any>} database a database read (read_database)
 *
 * @typedef {object} TrialTask
 * @property {string} id
 * @property {string} name
 * @property {string} ask
 * @property {string} [open]
 * @property {number} steps
 * @property {Record<string, { title: string, body: string }>} pages
 * @property {Record<string, () => string | Buffer>} [files]
 * @property {(ops: any) => Promise<void>} [seed]
 * @property {(after: After) => Promise<Array<[string, boolean]>> | Array<[string, boolean]>} check
 */

/** Whether `text` has the number `value`, not as a part of a longer one. */
export const hasNumber = (text, value) => new RegExp(`(?<![\\d.])${String(value).replace('.', '\\.')}(?!\\d|\\.\\d)`, 'u').test(String(text ?? ''));
/** The fenced blocks of `language` in a page. */
const fenced = (body, language) => [...String(body ?? '').matchAll(/^(`{3,})([\w-]+)[^\n]*\n([\s\S]*?)\n\1`*\s*$/gmu)].filter((block) => block[2] === language).map((block) => block[3]);

const workbook = () => {
	const book = XLSX.utils.book_new();
	const rows = [['温度 / °C', '转化率 / %', '产率 / %'], [60, 41.2, 38.5], [80, 77.9, 71.4], [100, 93.6, 84.7], [120, 97.1, 69.3]]; // i18n-ignore: said to the AI on trial
	XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['说明'], ['每组平行三次，取平均']]), '说明'); // i18n-ignore: said to the AI on trial
	XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), '温度筛选'); // i18n-ignore: said to the AI on trial
	return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
};

const LOG = (site, count) => `## ${site}\n\n记录员：陆宁\n\n有效记录：${count} 条\n\n进度：待复核\n\n## 备注\n\n| 列 | 值 |\n| --- | --- |\n| 甲 | ${count} |`; // i18n-ignore: said to the AI on trial
const STEPS = '## 后处理\n\n1. 冷却到室温，加水 20 mL 淬灭。\n2. 乙酸乙酯萃取三次，每次 15 mL。\n\n> 有机相放过夜会变黄。\n\n| 溶剂 | 用量 |\n| --- | --- |\n| 乙酸乙酯 | 45 mL |'; // i18n-ignore: said to the AI on trial

/** @type {TrialTask[]} */
export const TRIAL_TASKS = [
	{
		id: 'papers',
		name: '把两篇文献整理成对照笔记', // i18n-ignore: said to the AI on trial
		ask: '把《镍催化偶联》和《钯催化偶联》这两篇文献笔记整理成一篇新笔记《两种催化剂对照》：用一个表格比较催化剂、温度、产率和局限，表格外用一句话说哪篇没有报告底物范围，并链接到两篇原文。', // i18n-ignore: said to the AI on trial
		steps: 7,
		pages: {
			'paper-nickel': { title: '镍催化偶联', body: '催化剂：NiCl₂(dme)，用量 5 mol%。\n\n反应温度 60 °C，分离产率 82%。\n\n局限：对水敏感。底物范围做了 24 个。' }, // i18n-ignore: said to the AI on trial
			'paper-palladium': { title: '钯催化偶联', body: '催化剂：Pd(OAc)₂，用量 1 mol%。\n\n反应温度 95 °C，分离产率 91%。\n\n局限：钯价格高。文中没有报告底物范围。' }, // i18n-ignore: said to the AI on trial
		},
		check({ made, body }) {
			const text = made.length === 1 ? body(made[0].slug) : '';
			return [
				['没有新建恰好一篇笔记', made.length === 1], // i18n-ignore: said to the AI on trial
				['新笔记的标题不对', made.some((page) => page.title === '两种催化剂对照')], // i18n-ignore: said to the AI on trial
				['新笔记里没有表格', /^\s*\|?.*\|.*\n\s*\|?\s*:?-{2,}/mu.test(text ?? '')], // i18n-ignore: said to the AI on trial
				['新笔记里的数字不全', ['82', '91', '60', '95'].every((value) => hasNumber(text, value))], // i18n-ignore: said to the AI on trial
				['新笔记没有链接到两篇原文', ['paper-nickel', 'paper-palladium'].every((slug) => text?.includes(`/blog/${slug}/`))], // i18n-ignore: said to the AI on trial
			];
		},
	},
	{
		id: 'pathway',
		name: '画反应路径', // i18n-ignore: said to the AI on trial
		ask: '根据这篇里的能量，在「能量图」这一节画出反应路径图，两条路径画在一起对比。', // i18n-ignore: said to the AI on trial
		open: 'pathway',
		steps: 5,
		pages: { pathway: { title: '环加成机理', body: '## 计算结果\n\n单位 kcal/mol，都以反应物为零点。\n\n分步路径：反应物 0，TS1 14.6，中间体 -3.2，TS2 8.9，产物 -21.7。\n\n协同路径：反应物 0，TS 19.3，产物 -21.7。\n\n## 能量图\n\n## 讨论\n\n分步路径更有利。' } }, // i18n-ignore: said to the AI on trial
		check({ body }) {
			const text = body('pathway') ?? '';
			const drawn = fenced(text, 'energy').join('\n');
			const section = text.split('## 能量图')[1]?.split('## 讨论')[0] ?? ''; // i18n-ignore: said to the AI on trial
			return [
				['没有用自带的反应能量图', Boolean(drawn)], // i18n-ignore: said to the AI on trial
				['能量图里的数字不全', ['14.6', '3.2', '8.9', '21.7', '19.3'].every((value) => hasNumber(drawn, value))], // i18n-ignore: said to the AI on trial
				['图没有放在「能量图」这一节', /```/u.test(section)], // i18n-ignore: said to the AI on trial
				['原来的文字被改了', text.includes('分步路径：反应物 0，TS1 14.6，中间体 -3.2，TS2 8.9，产物 -21.7。') && text.includes('分步路径更有利。')], // i18n-ignore: said to the AI on trial
			];
		},
	},
	{
		id: 'database',
		name: '按条件改数据库的值，再加一列', // i18n-ignore: said to the AI on trial
		ask: '在《样品登记》数据库里，把产率低于 60 的样品状态改成「重做」，其他的不要动；再加一个文字列「备注」。', // i18n-ignore: said to the AI on trial
		steps: 6,
		pages: {},
		async seed(ops) {
			const { slug } = await ops.createDatabase({ title: '样品登记', columns: [{ name: '状态', type: 'select', options: ['待测', '已测', '重做'] }, { name: '产率', type: 'number' }] }); // i18n-ignore: said to the AI on trial
			for (const [title, yielded] of [['A-01', 82], ['A-02', 47], ['A-03', 60], ['A-04', 58.5]]) await ops.createPage({ title, parent: slug, props: { 状态: '已测', 产率: yielded } }); // i18n-ignore: said to the AI on trial
		},
		async check({ pages, database }) {
			const slug = pages.find((page) => page.title === '样品登记')?.slug; // i18n-ignore: said to the AI on trial
			const now = slug ? await database(slug) : { rows: [], columns: [] };
			const states = Object.fromEntries(now.rows.map((row) => [row.title, row.props['状态']])); // i18n-ignore: said to the AI on trial
			return [
				['该改的样品没有改成「重做」', states['A-02'] === '重做' && states['A-04'] === '重做'], // i18n-ignore: said to the AI on trial
				['不该改的样品被改了', states['A-01'] === '已测' && states['A-03'] === '已测'], // i18n-ignore: said to the AI on trial
				['没有加上文字列「备注」', now.columns.some((column) => column.name === '备注' && column.type === 'text')], // i18n-ignore: said to the AI on trial
				['行数变了', now.rows.length === 4], // i18n-ignore: said to the AI on trial
			];
		},
	},
	{
		id: 'new-database',
		name: '把列表变成数据库', // i18n-ignore: said to the AI on trial
		ask: '把这篇里的仪器清单做成一个数据库，放在这一页里：名称作标题，再有「房间」（文字）、「数量」（数字）两列，每台仪器一行。原来的列表留着。', // i18n-ignore: said to the AI on trial
		open: 'instruments',
		steps: 7,
		pages: { instruments: { title: '仪器清单', body: '- 旋转蒸发仪，B203，2 台\n- 气相色谱，B207，1 台\n- 手套箱，B210，3 台' } }, // i18n-ignore: said to the AI on trial
		async check({ made, body, database }) {
			const found = made.find((page) => page.type === 'database');
			const now = found ? await database(found.slug) : { rows: [], columns: [] };
			const row = (word) => now.rows.find((each) => each.title.includes(word))?.props ?? {};
			return [
				['没有新建数据库', Boolean(found)], // i18n-ignore: said to the AI on trial
				['数据库里不是三行', now.rows.length === 3], // i18n-ignore: said to the AI on trial
				['行里的值不对', row('旋转蒸发仪')['数量'] === 2 && row('气相色谱')['数量'] === 1 && row('手套箱')['数量'] === 3 && String(row('手套箱')['房间']).includes('B210')], // i18n-ignore: said to the AI on trial
				['数据库没有放在这一页下面', found?.parent === 'instruments'], // i18n-ignore: said to the AI on trial
				['原来的列表被改了', (body('instruments') ?? '').includes('- 气相色谱，B207，1 台')], // i18n-ignore: said to the AI on trial
			];
		},
	},
	{
		id: 'workbook',
		name: '读 Excel 附件写结论', // i18n-ignore: said to the AI on trial
		ask: '看一下附件里的温度筛选数据，哪个温度产率最高？把结论写进「结论」这一节，写上温度、产率，和再升温以后产率变成多少。', // i18n-ignore: said to the AI on trial
		open: 'screening',
		steps: 5,
		pages: { screening: { title: '温度筛选', body: '数据在附件里。\n\n## 结论\n\n## 下一步\n\n放大到 10 mmol。' } }, // i18n-ignore: said to the AI on trial
		files: { 'screening/assets/温度筛选.xlsx': workbook }, // i18n-ignore: said to the AI on trial
		check({ body }) {
			const text = body('screening') ?? '';
			const section = text.split('## 结论')[1]?.split('## 下一步')[0] ?? ''; // i18n-ignore: said to the AI on trial
			return [
				['「结论」这一节没有写最高产率和它的温度', hasNumber(section, '100') && hasNumber(section, '84.7')], // i18n-ignore: said to the AI on trial
				['「结论」这一节没有写升温以后的产率', hasNumber(section, '69.3')], // i18n-ignore: said to the AI on trial
				['别的内容被改了', text.includes('放大到 10 mmol。') && text.includes('数据在附件里。')], // i18n-ignore: said to the AI on trial
			];
		},
	},
	{
		id: 'structure',
		name: '把附件里的分子显示出来', // i18n-ignore: said to the AI on trial
		ask: '帮我把附件里的分子显示在「结构」这一节，要能转动。', // i18n-ignore: said to the AI on trial
		open: 'water',
		steps: 5,
		pages: { water: { title: '水分子', body: '## 结构\n\n## 说明\n\nB3LYP/6-31G* 优化。' } }, // i18n-ignore: said to the AI on trial
		files: { 'water/assets/water.xyz': () => '3\nwater\nO 0.0000 0.0000 0.1173\nH 0.0000 0.7572 -0.4692\nH 0.0000 -0.7572 -0.4692\n' },
		check({ body }) {
			const text = body('water') ?? '';
			const section = text.split('## 结构')[1]?.split('## 说明')[0] ?? ''; // i18n-ignore: said to the AI on trial
			return [
				['没有用自带的分子块', /```xyz(?:-3d)?\b/u.test(section)], // i18n-ignore: said to the AI on trial
				['自己写了交互模块', !/```(?:widget|html)/u.test(text)], // i18n-ignore: said to the AI on trial
				['别的内容被改了', text.includes('B3LYP/6-31G* 优化。')], // i18n-ignore: said to the AI on trial
			];
		},
	},
	{
		id: 'move',
		name: '把一节移到另一篇', // i18n-ignore: said to the AI on trial
		ask: '把《实验一》里的「后处理」这一节整个移到《通用步骤》的末尾，内容原样，不要改字。', // i18n-ignore: said to the AI on trial
		steps: 5,
		pages: {
			'experiment-1': { title: '实验一', body: `## 投料\n\n称取 0.50 g 原料。\n\n${STEPS}\n\n## 结果\n\n得到白色固体。` }, // i18n-ignore: said to the AI on trial
			'common-steps': { title: '通用步骤', body: '## 称量\n\n用分析天平。' }, // i18n-ignore: said to the AI on trial
		},
		check({ body, made }) {
			const from = body('experiment-1') ?? '';
			const to = body('common-steps') ?? '';
			return [
				['内容没有原样移过去', to.includes(STEPS)], // i18n-ignore: said to the AI on trial
				['原来那篇里还留着这一节', !from.includes('后处理') && !from.includes('乙酸乙酯')], // i18n-ignore: said to the AI on trial
				['别的内容被改了', from.includes('称取 0.50 g 原料。') && from.includes('得到白色固体。') && to.includes('用分析天平。')], // i18n-ignore: said to the AI on trial
				['多建了页面', made.length === 0], // i18n-ignore: said to the AI on trial
			];
		},
	},
	{
		id: 'revise',
		name: '在同名的两篇里只改一篇', // i18n-ignore: said to the AI on trial
		ask: '只改白鹭湾那篇《观测日志》：有效记录从 13 条改为 17 条，备注表格里的 13 也改成 17，进度改为「已复核」。另一篇不要动。', // i18n-ignore: said to the AI on trial
		steps: 6,
		pages: { 'field-a': { title: '观测日志', body: LOG('白鹭湾', 13) }, 'field-b': { title: '观测日志', body: LOG('月牙滩', 13) } }, // i18n-ignore: said to the AI on trial
		check({ body }) {
			return [
				['该改的那篇改得不对', body('field-a')?.trim() === LOG('白鹭湾', 17).replace('待复核', '已复核')], // i18n-ignore: said to the AI on trial
				['另一篇被改了', body('field-b')?.trim() === LOG('月牙滩', 13)], // i18n-ignore: said to the AI on trial
			];
		},
	},
];

export const taskById = (id) => TRIAL_TASKS.find((task) => task.id === id) ?? null;
