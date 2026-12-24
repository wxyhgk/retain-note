import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { ChatDigest, digestMarkdown, readDigestMarkdown, transcriptOf, turnsWorth, validDigest, verbatim, wordsOf } from './chat-digest.mjs';
import { ChatLibrary } from './chat-library.mjs';
import { ChatSettled } from './chat-settled.mjs';

let counter = 0;
const id = (kind) => `${kind}-${(counter += 1)}`;
const user = (text, more = {}) => ({ kind: 'user', id: id('u'), text, ...more });
const message = (text, more = {}) => ({ kind: 'message', id: id('m'), text, ...more });
const tool = (command, more = {}) => ({ kind: 'tool', id: id('t'), title: command, toolKind: 'execute', status: 'completed', content: [], locations: [], rawInput: { command }, output: '', exitCode: 0, ...more });

/** A conversation of two real turns: a basis set, an energy, a command, an error put right. */
function chemistry() {
	return [
		user('水分子用什么方法优化比较好？'),
		message('建议先用 B3LYP/6-31G* 优化，收敛标准用 Opt=Tight。优化后能量是 -76.408 Hartree。'),
		user('跑一下'),
		tool('g16 < water.gjf > water.log', { status: 'failed', output: 'Error termination: convergence failure' }),
		message('第一次 SCF 不收敛，改用 SCF=XQC 后通过了，能量 -76.4083 Hartree，虚频 0 个。还没做频率校正。'),
	];
}

/** A stand-in for DeepSeek's Anthropic API: answers what `reply(content)` gives; what it is asked kept. */
async function fakeModel(t, reply) {
	const asked = [];
	const server = createServer((request, response) => {
		let body = '';
		request.on('data', (chunk) => (body += chunk));
		request.on('end', () => {
			const parsed = JSON.parse(body);
			const content = parsed.messages[0].content;
			asked.push({ system: parsed.system, content });
			response.writeHead(200, { 'content-type': 'application/json' });
			response.end(JSON.stringify({ type: 'message', role: 'assistant', content: [{ type: 'text', text: JSON.stringify(reply(content)) }], stop_reason: 'end_turn' }));
		});
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => new Promise((resolve) => server.close(resolve)));
	return { url: `http://127.0.0.1:${server.address().port}`, asked };
}

/** The number given the item whose line in the transcript has `words`. */
const refOf = (content, words) => new RegExp(`^\\[([uat]\\d+)\\][^\\n]*${words.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}`, 'mu').exec(content)?.[1] ?? 'none';

/** A 要点 of the chemistry conversation, good lines and bad. */
function chemistryReply(content) {
	const first = refOf(content, 'B3LYP/6-31G*');
	const second = refOf(content, 'SCF=XQC');
	const run = refOf(content, 'g16');
	return {
		conclusions: [{ text: '水分子用 B3LYP/6-31G* 优化，加 SCF=XQC 才收敛。', from: second }, { text: '编号不存在的一条', from: 'a999' }],
		numbers: [
			{ text: '基组 6-31G*', value: '6-31G*', from: first },
			{ text: '基组写成了 6-31G**', value: '6-31G**', from: first },
			{ text: '能量 -76.408 Hartree', value: '-76.408 Hartree', from: first },
			{ text: '能量 76.408（丢了负号）', value: '76.408', from: first },
			{ text: '能量 -76.40（少了一位）', value: '-76.40', from: second },
			{ text: '最终能量', value: '-76.4083   Hartree', from: second },
		],
		commands: [{ text: '运行 Gaussian', code: 'g16 < water.gjf > water.log', from: run }, { text: '编的命令', code: 'g16 --fast', from: run }],
		pitfalls: [{ problem: 'SCF 不收敛', fix: '改用 SCF=XQC', from: second }],
		open: [{ text: '还没做频率校正', from: second }],
	};
}

async function setUp(t, { settings, sessions = [], localOnly = false, max } = {}) {
	const root = await mkdtemp(join(tmpdir(), 'chat-digest-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const settingsFile = join(root, '.retainnote-settings.json');
	await writeFile(settingsFile, JSON.stringify(settings ?? {}));
	const library = new ChatLibrary({ file: join(root, 'library.json') });
	const byId = new Map(sessions.map((session) => [session.id, session]));
	const conversations = {
		async find(id) {
			const session = byId.get(id);
			if (!session) throw Object.assign(new Error('没有这个对话'), { statusCode: 404 });
			return session;
		},
	};
	const digest = new ChatDigest({ settingsFile, library, conversations, localOnly, now: () => Date.UTC(2026, 10, 22, 2, 30), ...(max ? { max } : {}) });
	return { library, digest, byId };
}

const keyed = (url) => ({ panelModels: { services: { deepseek: { apiKey: 'test-key', baseUrl: url } } } });
const session = (items, more = {}) => ({ id: id('chat'), state: 'idle', items, summary: () => ({ title: '水分子优化' }), ...more });

test('verbatim: whitespace aside, the number or name exactly, not part of a longer one', () => {
	assert.equal(verbatim('6-31G*', '用 B3LYP/6-31G* 优化'), true);
	assert.equal(verbatim('6-31G*', '用 B3LYP/6-31G** 优化'), false);
	assert.equal(verbatim('6-31G**', '用 B3LYP/6-31G* 优化'), false);
	assert.equal(verbatim('-40', '温度 -40 ℃'), true);
	assert.equal(verbatim('40', '温度 -40 ℃'), false);
	assert.equal(verbatim('-40', '温度 -401 ℃'), false);
	assert.equal(verbatim('2.5', '步长 2.50'), false);
	assert.equal(verbatim('2.5', '步长 2.5。'), true);
	assert.equal(verbatim('B3LYP', 'B3LYP-D3(BJ)'), false);
	assert.equal(verbatim('B3LYP-D3(BJ)', '用 B3LYP-D3(BJ)/def2-TZVP'), true);
	assert.equal(verbatim('xtb mol.xyz  --opt', 'xtb mol.xyz\n--opt tight'), true);
	assert.equal(verbatim('', 'anything'), false);
});

test('validDigest: lines from items given only, numbers and commands exactly in their item, none twice, so many at most', () => {
	const items = chemistry();
	const { text, refs } = transcriptOf(items);
	const kept = validDigest(chemistryReply(text), refs);
	assert.deepEqual(kept.conclusions.map((entry) => entry.from), [items[4].id]);
	assert.deepEqual(kept.numbers.map((entry) => entry.value), ['6-31G*', '-76.408 Hartree', '-76.4083 Hartree']);
	// A line that does not say its number is the number alone.
	assert.equal(kept.numbers[2].text, '-76.4083 Hartree');
	assert.deepEqual(kept.commands, [{ text: '运行 Gaussian', code: 'g16 < water.gjf > water.log', from: items[3].id }]);
	assert.deepEqual(kept.pitfalls, [{ problem: 'SCF 不收敛', fix: '改用 SCF=XQC', from: items[4].id }]);
	assert.deepEqual(validDigest(null, refs).numbers, []);
	const many = { open: Array.from({ length: 10 }, (_, at) => ({ text: `第 ${at} 件`, from: refOf(text, 'B3LYP') })) };
	assert.equal(validDigest(many, refs).open.length, 4);
	assert.equal(validDigest({ open: [{ text: '一样', from: refOf(text, 'B3LYP') }, { text: '一样', from: refOf(text, 'SCF=XQC') }] }, refs).open.length, 1);
});

test('transcriptOf: thinking and reading left out, failed output kept short; a long one cut to its start, end and the turns that tell', () => {
	const items = [user('看看文件'), { kind: 'thought', id: 'th', text: '想一想' }, tool('cat a.txt', { toolKind: 'read' }), message('看过了，没问题，可以接着往下做下一步了。这一段话够长，算是有内容的回答了吧。')];
	const { text } = transcriptOf(items);
	assert.doesNotMatch(text, /想一想|cat a\.txt/u);
	// The notes' lines an answer cites are not its words: not given (not taken for the transcript's [a4]), not checked against.
	const cited = transcriptOf([user('HF 怎么收敛'), message('用 DIIS 加速 [hf-notes#L12-L18]，能量 -76.408 Hartree [hf-notes#L30]。这一段话够长，算是有内容的回答了吧。')]);
	assert.match(cited.text, /用 DIIS 加速，能量 -76\.408 Hartree。/u);
	assert.doesNotMatch(cited.text, /#L/u);
	assert.equal(wordsOf(message('结论 [hf#L3]。')), '结论。');
	const long = [];
	for (let turn = 1; turn <= 40; turn += 1) {
		long.push(user(`第 ${turn} 个问题`));
		long.push(message(turn === 20 ? `关键：用 def2-TZVP，能量 -153.2241 Hartree。${'。'.repeat(1400)}` : `第 ${turn} 轮的回答，${'闲聊'.repeat(700)}`));
	}
	const cut = transcriptOf(long, { max: 12_000 });
	assert.ok(cut.text.length <= 12_000 + 200, `within the cap (${cut.text.length})`);
	assert.match(cut.text, /第 1 个问题/u);
	assert.match(cut.text, /第 40 个问题/u);
	assert.match(cut.text, /def2-TZVP/u, 'the turn with numbers kept');
	assert.match(cut.text, /（这里省略了第 \d+–\d+ 轮）/u);
	assert.equal(cut.turns, 40);
	// Numbers only of what was given.
	assert.ok([...cut.refs.keys()].every((ref) => cut.text.includes(`[${ref}]`)));
});

test('a settled conversation: its 要点 made, checked, kept; again only once it grew', async (t) => {
	const model = await fakeModel(t, chemistryReply);
	const chat = session(chemistry());
	const { library, digest } = await setUp(t, { settings: keyed(model.url), sessions: [chat] });
	const told = [];
	digest.subscribe((id) => told.push(id));
	const settled = new ChatSettled({ quiet: 10 });
	const made = new Promise((resolve) => settled.on((session) => digest.settled(session).then(resolve)));
	settled.turnOver(chat);
	const kept = await made;
	assert.ok(kept);
	assert.equal(model.asked.length, 1);
	assert.match(model.asked[0].system, /只输出一个 JSON 对象/u);
	assert.doesNotMatch(model.asked[0].system, /作者做计算化学/u);
	assert.match(model.asked[0].content, /<title>水分子优化<\/title>/u);
	const stored = await library.digest(chat.id);
	assert.equal(stored.upTo, chat.items.at(-1).id);
	assert.equal(stored.turns, 2);
	assert.equal(stored.trigger, 'settled');
	assert.ok(stored.size.input > 0 && stored.size.output > 0);
	assert.deepEqual(stored.numbers.map((entry) => entry.value), ['6-31G*', '-76.408 Hartree', '-76.4083 Hartree']);
	assert.ok(told.includes(chat.id));

	const shown = await digest.shown(chat.id);
	assert.equal(shown.stale, 0);
	assert.equal(shown.worth, true);
	assert.match(shown.markdown, /^## 水分子优化：要点\n\n截至 2026-11-22 \d\d:30\n\n### 结论\n\n- 水分子/u);
	assert.match(shown.markdown, /- 运行 Gaussian：`g16 < water\.gjf > water\.log`/u);
	assert.match(shown.markdown, /- SCF 不收敛 → 改用 SCF=XQC/u);
	assert.equal(await readDigestMarkdown(library, chat.id, { level: 3 }), digestMarkdown(stored, { level: 3 }));
	assert.equal(await readDigestMarkdown(library, 'none'), '');

	// Settled again with nothing new: not asked.
	assert.equal(await digest.settled(chat), null);
	assert.equal(model.asked.length, 1);
	// Spoken to again: stale by one, then made again once it settles.
	chat.items.push(user('再算一下频率'), message('频率算完了，没有虚频，ZPE 是 0.0213 Hartree，热校正也有了。'));
	assert.equal((await digest.shown(chat.id)).stale, 1);
	await digest.settled(chat);
	assert.equal(model.asked.length, 2);
	assert.equal((await library.digest(chat.id)).turns, 3);
	assert.equal((await digest.shown(chat.id)).stale, 0);
});

test('nothing made of a trivial conversation, nor of a scheduled task that found nothing ([quiet])', async (t) => {
	const model = await fakeModel(t, () => ({ conclusions: [] }));
	const trivial = session([user('你好'), message('你好。'), user('谢谢'), message('不客气。')]);
	const quiet = session([user('看看有没有新的'), message('[quiet] 查过了 ChemRxiv，没有新的。'), user('看看有没有新的'), message('查过了，没有新的。', { quiet: 1 })]);
	const { digest } = await setUp(t, { settings: keyed(model.url), sessions: [trivial, quiet] });
	assert.equal(turnsWorth(trivial.items), 0);
	assert.equal(turnsWorth(quiet.items), 0);
	assert.equal(await digest.settled(trivial), null);
	assert.equal(await digest.settled(quiet), null);
	assert.equal(model.asked.length, 0);
	assert.equal((await digest.shown(trivial.id)).worth, false);
	await assert.rejects(digest.make(trivial.id), { statusCode: 400 });
});

test('no DeepSeek key, a stand-in not of this machine for the tests, or turned off: none made, and it says why', async (t) => {
	const model = await fakeModel(t, chemistryReply);
	const chat = session(chemistry());
	const none = await setUp(t, { sessions: [chat] });
	assert.equal(await none.digest.settled(chat), null);
	const shown = await none.digest.shown(chat.id);
	assert.deepEqual([shown.canMake, shown.why, shown.digest], [false, 'no-key', null]);
	await assert.rejects(none.digest.make(chat.id), (error) => error.statusCode === 400 && /便宜的模型/u.test(error.message));

	const away = await setUp(t, { settings: keyed('https://api.deepseek.com/anthropic'), sessions: [chat], localOnly: true });
	assert.equal(await away.digest.settled(chat), null);
	assert.equal((await away.digest.shown(chat.id)).canMake, false);

	const off = await setUp(t, { settings: { ...keyed(model.url), chatDigest: { on: false } }, sessions: [chat] });
	assert.equal((await off.digest.shown(chat.id)).why, 'off');
	assert.equal(await off.digest.settled(chat), null);
	assert.equal(model.asked.length, 0);
});

test('现在整理: made at once (twice asked, made once); not while it is still answering', async (t) => {
	const model = await fakeModel(t, chemistryReply);
	const chat = session(chemistry());
	const { digest, library } = await setUp(t, { settings: keyed(model.url), sessions: [chat] });
	const [first, second] = await Promise.all([digest.make(chat.id), digest.make(chat.id)]);
	assert.equal(first, second);
	assert.equal(model.asked.length, 1);
	assert.equal((await library.digest(chat.id)).trigger, 'manual');
	chat.state = 'running';
	await assert.rejects(digest.make(chat.id), { statusCode: 409 });
	await assert.rejects(digest.shown('missing'), { statusCode: 404 });
});
