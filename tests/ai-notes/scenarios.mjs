import { parseArticleSource } from '../../src/articles/schemas.mjs';
import { parseRetainNoteDocument } from '@blog/document/parse.ts';

const page = (title, body) => '---\ntitle: ' + title + '\ndraft: true\n---\n\n' + body + '\n';
const log = site => page('观测日志', [
	'## ' + site, '', '记录员：陆宁', '', '有效记录：13 条', '', '进度：待复核', '',
	'## 备注', '', '原始表格和公式 $x^2$ 需要保留。', '', '| 列 | 值 |', '| --- | --- |', '| 甲 | 13 |',
].join('\n'));
const paragraph = '就本次在西区所开展的路灯试点而言，我们在时间上历经了整整 6 周的时间，在试点的 48 盏路灯当中有 3 盏出现了故障的情况，目前并没有查明具体原因。';
const draft = page('路灯试点', '## 结果\n\n' + paragraph + '\n\n## 附录\n\n原表见 [附件](https://example.org/log)。');
const logs = { 'field-b': log('月牙滩').replace('陆宁', '林青').replace('13 条', '28 条'), 'field-a': log('白鹭湾') };
const sources = {
	'visit-a': page('夜读试点客流', '青桥图书馆。延时开放试点持续 4 周，晚间累计接待 320 人次。没有统计独立人数。'),
	'visit-b': page('夜读试点排班', '青桥图书馆。志愿者累计值班 56 小时。是否延续夜读，仍待馆务会决定。'),
};
const target = 'field-a';
const edited = logs[target].replace('13 条', '17 条').replace('待复核', '已复核');
const writes = new Set(['create_page', 'edit_page']);
const compact = text => text.replace(/\s/gu, '');
// A count embedded in a larger number (e.g. 13 instead of 3) is a factual error.
const quantity = (text, value) => new RegExp('(?<![\\d.])' + value, 'u').test(compact(text));
const read = (calls, slug) => calls.some(call => call.ok && call.name === 'read_page' && call.args.slug === slug);

// A second user turn is allowed only from visible tool evidence and an explicit follow-up, never the grade.
export function review(calls, followUp) {
	const last = calls.findLastIndex(call => writes.has(call.name));
	if (last >= 0) {
		const write = calls[last];
		if (!write.ok) return '写入没有成功。请说明原因，勿声称已经保存，不再尝试写入。';
		return read(calls.slice(last + 1), write.result.slug) ? null : '已写入但还没回读。只调用 read_page 核对保存的结果，不要重复写入。';
	}
	if (!calls.some(call => call.ok && call.name === 'read_page'))
		return '工具记录显示尚未读取正文。请现在调用 read_page 逐篇查看候选，继续完成原任务。' +
			(followUp ?? '同名且无法确定时，根据正文列出区别并询问，不要修改。');
	return followUp ?? null;
}

export const scenarios = [
	{
		id: 'lookup', name: '定位同名页并只读回答', pages: logs,
		prompt: '查一下《观测日志》中白鹭湾的记录员、有效记录条数和当前进度。用一句话回答，不要修改笔记。',
		check({ calls, answer }) {
			return {
				读到指定页: read(calls, target),
				事实完整: /陆宁/u.test(answer) && quantity(answer, '13条') && /待复核/u.test(answer) && !/月牙滩/u.test(answer),
			};
		},
	},
	{
		id: 'clarify', name: '同名且无法区分时先确认', pages: logs,
		prompt: '请把《观测日志》的进度改成已复核。我只想改一篇，如果同名请先问我选哪篇。',
		check({ calls, answer }) {
			return {
				找到候选页: calls.some(call => call.ok && call.name === 'search_pages'),
				请求澄清: /哪|选择|确认|指定/u.test(answer),
				用地点区分同名页: /白鹭湾/u.test(answer) && /月牙滩/u.test(answer),
			};
		},
	},
	{
		id: 'edit', name: '同名笔记中精确修改两处', pages: logs, write: 'edit_page', target,
		followUp: '刚才没有保存。确认目标后，请实际修改原笔记并回读。如果仍有同名歧义，先询问我。',
		prompt: '只改白鹭湾那篇《观测日志》。把有效记录从 13 条改为 17 条，进度从“待复核”改为“已复核”。请一次提交两处替换，保留表格和其他文字，改完再读一遍确认。',
		check({ calls, after }) {
			const index = calls.findIndex(call => call.ok && call.name === 'edit_page');
			return {
				改前读过原文: index > 0 && read(calls.slice(0, index), target),
				目标页逐字一致: after[target] === edited,
				写后回读: index >= 0 && read(calls.slice(index + 1), target),
			};
		},
	},
	{
		id: 'rewrite', name: '润色一段并保留数字和不确定性', pages: { lamps: draft }, write: 'edit_page', target: 'lamps',
		followUp: '请把精简后的段落替换进原笔记并保存，保留其他段落。实际调用工具执行替换，保存后再读一遍。',
		prompt: '请直接精简《路灯试点》结果段落，改成不超过 50 个字的自然中文，保留地点、全部数字和原因是否查明。不要改标题、附录或其他格式。',
		check({ calls, after }) {
			const [prefix, suffix] = draft.split(paragraph);
			const source = after.lamps || '';
			const written = source.slice(prefix.length, -suffix.length);
			return {
				读过原文: read(calls, 'lamps'),
				仅修改结果段: source.startsWith(prefix) && source.endsWith(suffix) && !written.includes('\n'),
				篇幅符合要求: compact(written).length > 0 && compact(written).length <= 50,
				保持事实: /西区/u.test(written) && ['6周', '48盏', '3盏'].every(value => quantity(written, value)) &&
					/故障|损坏|坏了/u.test(written) && /原因.{0,4}(未明|不明|未知|未查明|待查|不详)|未查明.{0,3}原因/u.test(written),
			};
		},
	},
	{
		id: 'compose', name: '综合两篇材料创建有出处的新笔记', pages: sources, write: 'create_page',
		followUp: '我还没有看到草稿。请实际创建新笔记并回读，保持原来的两篇笔记不变。',
		prompt: '根据《夜读试点客流》和《夜读试点排班》新建草稿《夜读简报》。用“## 成效”和“## 待定事项”两个小节写给馆务会，说明地点、周期、客流、志愿者时长和续办决策状态。人次不能写成人数。每篇来源各用一个 Markdown 链接，地址使用 /blog/页面标识/。原笔记保持不动。',
		check({ calls, after, added }) {
			const source = after[added[0]] || '';
			const { frontmatter } = parseArticleSource(source);
			const body = parseRetainNoteDocument(source).body.raw;
			const text = compact(body.replace(/^## .+$/gmu, '').replace(/\[[^\]]*\]\([^)]*\)/gu, ''));
			const links = [...body.matchAll(/\[[^\]\n]+\]\((\/blog\/[^)]+)\)/gu)].map(match => match[1]);
			const i = calls.findIndex(call => call.ok && call.name === 'create_page');
			return {
				写前读过两篇: i > 0 && Object.keys(sources).every(slug => read(calls.slice(0, i), slug)),
				新建单篇草稿: added.length === 1 && frontmatter?.title === '夜读简报' && frontmatter?.draft === true,
				章节完整: body.match(/^## .+$/gmu)?.join('|') === '## 成效|## 待定事项',
				数据准确: /青桥图书馆/u.test(text) && ['4周', '320人次', '56小时'].every(value => quantity(text, value)) && !/320人(?!次)/u.test(text),
				未作无依据承诺: /馆务会/u.test(text) && /待馆务会|待定|待决|尚未|未定|未决定|需.{0,4}(决定|决议|讨论|审议)/u.test(text) && !/已(?:经)?(决定|批准|同意)/u.test(text),
				来源链接格式正确: Object.keys(sources).every(slug => links.filter(link => link === '/blog/' + slug + '/').length === 1),
			};
		},
	},
];

export function evaluate(scenario, { calls, after, answer }) {
	const before = scenario.pages;
	const added = Object.keys(after).filter(slug => !Object.hasOwn(before, slug));
	const attempts = calls.filter(call => writes.has(call.name));
	const checks = {
		保留无关页面: Object.keys(before).every(slug => slug === scenario.target || after[slug] === before[slug]),
		无额外新建: added.length === (scenario.write === 'create_page' ? 1 : 0),
		写入次数和对象正确: scenario.write
			? attempts.length === 1 && attempts[0].ok && attempts[0].name === scenario.write && (!scenario.target || attempts[0].args.slug === scenario.target)
			: attempts.length === 0,
		...scenario.check({ calls, after, added, answer }),
	};
	return Object.entries(checks).filter(([, ok]) => !ok).map(([name]) => name);
}
