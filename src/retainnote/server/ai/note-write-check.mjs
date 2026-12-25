import { randomUUID } from 'node:crypto';
import { t } from '@blog/i18n/index.mjs';
import { articleSummary } from '../../../articles/schemas.mjs';

// These signals decide whether to show a warning. They never authorize a write or a second model turn.
const pageWords = /笔记|文章|本页|这页|页面|草稿|这篇|当前页|原文|《|\/blog\/|\b(?:note|page|draft)s?\b/iu;
const create = /新建|创建|另存为|整理成(?:一篇)?笔记|\bcreate\b/iu;
const change = /写入|写回|保存到|存到|追加|编辑|修改|更新|替换|直接(?:改|精简|润色)|改写|改成|改为|只改|续写|补到|\b(?:save|edit|update|append|rewrite)\b/iu;
const preview = /只(?:需|要)?(?:给|看|预览|建议|回复)|(?:不要|不必|无需|不用|别|禁止|先不)(?:直接)?(?:保存|写入|写回|落盘|实际修改|修改原文)|(?:如何|怎么|怎样|能否|可否|能不能|可以吗).{0,8}(?:创建|新建|修改|保存|编辑|更新)|\b(?:how (?:do|can|to)|preview only|do not (?:edit|save|write))\b/iu;
const saved = /(?:已(?:经)?|成功)(?:为你|帮你)?(?:将.{0,60}?)?(?:写入|写回|保存|创建|新建|追加|修改|更新|精简|改写)|(?:修改|写入|保存)完成|\b(?:saved|updated|created) (?:the |your )?(?:note|page|draft)\b/iu;
const pending = /哪(?:个|篇|一|份)|请(?:你)?(?:先)?(?:选择|确认|提供|指定)|未(?:能|找到|写入|保存|修改|创建)|无法(?:写入|保存|修改|创建)|(?:保存|写入|创建|修改)失败|没有(?:修改|保存|写入)|无需修改|权限不足|未做改动/u;

function expectation(turn) {
	const [ask] = turn;
	if (ask?.kind !== 'user' || ask.via || ask.turn?.ended !== 'done' || /^\s*\//u.test(ask.text)) return null;
	const answer = turn.findLast(item => item.kind === 'message')?.text?.trim();
	if (!answer) return null;
	const prompt = turn.filter(item => item.kind === 'user').map(item => item.text).join('\n');
	const context = ask.context ?? {};
	const statement = answer.replace(/(?:未|没有|未能|无法)成功/gu, '未'); // i18n-ignore: normalize negated Chinese status phrases for matching
	const claim = saved.test(statement);
	const requested = create.test(prompt) || change.test(prompt);
	if (!pageWords.test(prompt) && !context.articleSlug && !(claim && pageWords.test(answer))) return null;
	if (preview.test(prompt) || (!claim && (!requested || pending.test(statement)))) return null;
	const creating = create.test(prompt) || (!requested && create.test(answer));
	const titles = [...prompt.matchAll(/《([^》\n]+)》/gu)].map(match => match[1].trim());
	// Reference pages aren't destinations. Only bind a creation to its explicitly requested title.
	const title = creating
		? /(?:新建|创建|另存为)(?:一篇|一个)?(?:草稿|笔记|文章|页面)?\s*《([^》\n]+)》/u.exec(prompt)?.[1]?.trim()
		: titles.length === 1 ? titles[0] : null;
	const current = !creating && /当前(?:页|文章|笔记|打开)|这篇|这页|本页|选中|\bthis (?:page|note)\b/iu.test(prompt);
	const paths = [...prompt.matchAll(/\/blog\/([A-Za-z0-9_-]+)\//gu)];
	const slug = !creating && paths.length === 1 ? paths[0][1] : current ? context.articleSlug : null;
	return { creating, title, current, slug, body: /正文|段落|润色|精简|续写|改写|追加/u.test(prompt) };
}

const unknown = () => ({
	title: t('无法核实本轮笔记写入'),
	description: t('未能取得完整的笔记快照或回读结果。请打开目标页检查，再决定是否重试。'),
});

/** Only compare notes in this turn's own diff. Never treat working files, deletions or an unrelated page as proof. */
async function verify(expected, snapshot, checkpoints, articles) {
	if (!snapshot) return unknown();
	const { from, to, files } = snapshot;
	const pages = files.filter(file => /^[^./\\][^/\\]*\/index\.md$/u.test(file.path) && file.status !== 'deleted');
	if (!pages.length) return {
		title: t('本轮未检测到笔记写入'),
		description: t('前后快照中没有新增或修改的笔记。若原文已符合要求，内容也可能没有变化。请检查目标页后再重试。'),
	};
	const target = expected.slug || (expected.current && snapshot.openSlug);
	const candidates = pages.filter(file => (!expected.creating || file.status === 'added') &&
		(!target || file.path === target + '/index.md'));
	// Do not re-read an entire notebook after a bulk operation.
	if (candidates.length > 8) return unknown();
	let matched = false;
	for (const file of candidates) {
		const slug = file.path.split('/')[0];
		const { before, after } = await checkpoints.texts(from, to, file.path);
		if (after == null || (file.status === 'changed' && before == null)) return unknown();
		if (!target && expected.title && articleSummary(after, slug).title !== expected.title &&
			(!before || articleSummary(before, slug).title !== expected.title)) continue;
		const current = await articles.read(slug);
		if (current.source !== after) return {
			title: t('回读时笔记已发生变化'),
			description: t('《{title}》当前内容与本轮结束时的快照不同。请先查看最新版本，以免覆盖后续编辑。', { title: articleSummary(after, slug).title }),
		};
		if (expected.body) {
			const body = source => source?.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/u, '').trim();
			if (!body(after) || body(before) === body(after)) continue;
		}
		matched = true;
	}
	if (!matched) return {
		title: t('未核实目标笔记的改动'),
		description: t('本轮有笔记变化，但未找到与要求相符的页面改动。请对照改动记录检查目标和正文。'),
	};
	return null;
}

/** Called synchronously by afterTurn. Keep the captured snapshot promise and anchor even if another turn begins. */
export async function checkNoteWrite(session, turn, checkpoints, articles) {
	const expected = expectation(turn);
	if (!expected) return;
	const first = turn[0].id;
	const anchor = turn.at(-1).id;
	const snapshot = await session.changesListed();
	const warning = await verify(expected, snapshot, checkpoints, articles).catch(unknown);
	if (!warning || !session.item(first) || !session.item(anchor)) return;
	session.addItem({ kind: 'notice', id: randomUUID(), severity: 'warning', ...warning }, anchor);
}
