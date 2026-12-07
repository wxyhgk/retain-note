import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { AgentMemory } from './agent-memory.mjs';
import { applied, lastDue, MemoryDream, validProposals } from './memory-dream.mjs';

const INDEX = '# 记忆\n\n- 2026-11-01 计算用 xtb 6.6（来源 chat-20261101-090000；已确认）\n- 2026-11-02 图都放在 assets/（来源 chat-20261102-090000；已确认）\n';
const CHAT = 'chat-20261122-101500';
const SAID = '```ask\n现在改用 xtb 6.7 了，6.6 的结果别再用\n```\n\n好的，记下了。';

/** A stand-in for DeepSeek's Anthropic API answering `proposals` (or failing with `status`); what it is asked kept. */
async function fakeModel(t, { proposals = [], status = 200 } = {}) {
	const asked = [];
	const server = createServer((request, response) => {
		let body = '';
		request.on('data', (chunk) => (body += chunk));
		request.on('end', () => {
			asked.push({ url: request.url, headers: request.headers, body: JSON.parse(body) });
			response.writeHead(status, { 'content-type': 'application/json' });
			response.end(status === 200 ? JSON.stringify({ type: 'message', role: 'assistant', content: [{ type: 'thinking', thinking: '…' }, { type: 'text', text: JSON.stringify({ proposals }) }] }) : '{"error":"busy"}');
		});
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => new Promise((resolve) => server.close(resolve)));
	return { url: `http://127.0.0.1:${server.address().port}`, asked };
}

const deepseek = (url) => ({ panelModels: { provider: 'claude-account', services: { deepseek: { apiKey: 'test-key', baseUrl: url } } } });

/** The notes' memory (its index), a conversation had (unless `chats` is false), the settings; the 整理 over them. */
async function setUp(t, { settings = {}, chats = true, localOnly = false, now } = {}) {
	const root = await mkdtemp(join(tmpdir(), 'memory-dream-'));
	const settingsFile = join(root, '.retainnote-settings.json');
	const chatsRoot = join(root, 'chats');
	await writeFile(settingsFile, JSON.stringify(settings));
	await mkdir(join(root, 'memory'), { recursive: true });
	await writeFile(join(root, 'memory', 'MEMORY.md'), INDEX);
	if (chats) {
		await mkdir(join(chatsRoot, CHAT), { recursive: true });
		await writeFile(join(chatsRoot, CHAT, 'index.md'), `---\ntitle: "xtb"\n---\n\n${SAID}\n`);
	}
	const memory = new AgentMemory({ folder: join(root, 'memory') });
	const dream = new MemoryDream({ settingsFile, memory, chatsRoot, file: join(chatsRoot, 'memory-dream.json'), localOnly, ...(now ? { now } : {}) });
	t.after(async () => {
		memory.stop();
		dream.stop();
		await rm(root, { recursive: true, force: true });
	});
	return { root, memory, dream, chatsRoot, index: join(root, 'memory', 'MEMORY.md') };
}

const fix = {
	file: 'MEMORY.md',
	action: 'replace',
	old: '- 2026-11-01 计算用 xtb 6.6（来源 chat-20261101-090000；已确认）',
	new: '- 2026-11-22 计算用 xtb 6.7，6.6 的结果不再用（来源 chat-20261122-101500；已确认）',
	why: '作者说改用 6.7 了',
	source: CHAT,
	evidence: '现在改用 xtb 6.7 了，6.6 的结果别再用',
};

test('only proposals that hold are kept: lines there word for word, evidence in the conversation named', () => {
	const files = new Map([['MEMORY.md', INDEX]]);
	const chats = new Map([[CHAT, SAID]]);
	const kept = validProposals(
		[
			fix,
			// Lines not in the file (the model rewrote them).
			{ ...fix, old: '- 计算用 xtb 6.6' },
			// Evidence not said in that conversation.
			{ ...fix, old: '- 2026-11-02 图都放在 assets/（来源 chat-20261102-090000；已确认）', action: 'delete', evidence: '图片以后放 figures/' },
			// A conversation not read this time.
			{ file: 'lessons.md', action: 'add', new: '- 6.6 的结果别用', why: '…', source: 'chat-20261121-080000', evidence: '现在改用 xtb 6.7 了' },
			// Outside the folder, or not Markdown.
			{ ...fix, file: '../notes.md' },
			{ ...fix, file: 'MEMORY.txt' },
			// Already there.
			{ file: 'MEMORY.md', action: 'add', new: '- 2026-11-02 图都放在 assets/（来源 chat-20261102-090000；已确认）', why: '…', source: CHAT, evidence: '现在改用 xtb 6.7 了' },
			// The same lines changed twice: the first kept.
			{ ...fix, new: '- 计算用 xtb 6.7' },
			// A tidy-up quotes the memory itself (punctuation and spaces aside), and brings nothing new: what it moves is
			// there; a duplicate deleted is there twice; a merge no longer than the two lines.
			{ file: 'projects/figures.md', action: 'add', new: '- 图都放在 assets/', why: '挪出索引', source: 'memory', evidence: '「图都放在 assets/ ，」' },
			{ file: 'lessons.md', action: 'add', new: '- 图都放在 figures/', why: '挪出索引', source: 'memory', evidence: '图都放在 assets/' },
			{ file: 'MEMORY.md', action: 'delete', old: '- 2026-11-02 图都放在 assets/（来源 chat-20261102-090000；已确认）', why: '重复', source: 'memory', evidence: '图都放在 assets/' },
			{ file: 'MEMORY.md', action: 'replace', old: '- 2026-11-02 图都放在 assets/（来源 chat-20261102-090000；已确认）', new: '- 图都放在 assets/，代码放在 code/，数据放在 data/，计算放在 runs/，草稿放在 drafts/，一切都按这个来，不再更改', why: '合并', source: 'memory', evidence: '图都放在 assets/' },
			// Too little evidence.
			{ file: 'lessons.md', action: 'add', new: '- 用 6.7', why: '…', source: CHAT, evidence: '6.7' },
		],
		{ files, chats },
	);
	assert.deepEqual(kept.map((proposal) => [proposal.file, proposal.action]), [['MEMORY.md', 'replace'], ['projects/figures.md', 'add']]);
	assert.equal(kept[0].new, fix.new);
});

test('applied: replace, delete (the line with its end), add (at the end; begun if none)', () => {
	assert.equal(applied(INDEX, fix), INDEX.replace(fix.old, fix.new));
	assert.equal(applied(INDEX, { action: 'delete', old: fix.old }), '# 记忆\n\n- 2026-11-02 图都放在 assets/（来源 chat-20261102-090000；已确认）\n');
	assert.equal(applied('# x', { action: 'add', new: '- a' }), '# x\n- a\n');
	assert.equal(applied(null, { action: 'add', new: '- a' }), '- a\n');
	assert.equal(applied('# x\n', { action: 'delete', old: '- gone' }), null);
	assert.equal(applied(null, fix), null);
});

test('when it is due: the last 03:00 on this machine’s clock', () => {
	const at = { hour: 3, minute: 0 };
	assert.equal(lastDue(new Date(2026, 10, 22, 9, 30).getTime(), at), new Date(2026, 10, 22, 3, 0).getTime());
	assert.equal(lastDue(new Date(2026, 10, 22, 2, 59).getTime(), at), new Date(2026, 10, 21, 3, 0).getTime());
});

test('a run: the model asked with the memory and the conversation; only the proposals that hold kept, none applied', async (t) => {
	const model = await fakeModel(t, { proposals: [fix, { ...fix, old: '- 不在文件里', new: '- x' }] });
	const { dream, index } = await setUp(t, { settings: deepseek(model.url) });
	const run = await dream.run();
	assert.equal(run.status, 'proposed');
	assert.equal(run.read, 1);
	assert.equal(run.proposed, 1);
	assert.equal(model.asked.length, 1);
	const [{ url, headers, body }] = model.asked;
	assert.equal(url, '/v1/messages');
	assert.equal(headers['x-api-key'], 'test-key');
	assert.equal(body.model, 'deepseek-flash');
	assert.match(body.messages[0].content, /<memory path="MEMORY.md">\n# 记忆/u);
	assert.match(body.messages[0].content, new RegExp(`<conversation id="${CHAT}">[^]*现在改用 xtb 6.7 了`, 'u'));
	assert.equal(await readFile(index, 'utf8'), INDEX, 'nothing applied by itself');
	const shown = await dream.shown();
	assert.equal(shown.proposals.length, 1);
	assert.equal(shown.lastRun.status, 'proposed');

	// Run again at once: nothing said since, the model not asked.
	const again = await dream.run();
	assert.equal(again.status, 'nothing-new');
	assert.equal(model.asked.length, 1);
	assert.equal((await dream.shown()).proposals.length, 1, 'the one waiting still waits');
});

test('nothing said since: the model not asked at all', async (t) => {
	const model = await fakeModel(t, { proposals: [fix] });
	const { dream } = await setUp(t, { settings: deepseek(model.url), chats: false });
	assert.equal((await dream.run()).status, 'nothing-new');
	assert.equal(model.asked.length, 0);
});

test('accepted: applied to the file; rejected: dropped and not proposed again; gone stale: dropped, said', async (t) => {
	const model = await fakeModel(t, { proposals: [fix, { file: 'lessons.md', action: 'add', new: '- 2026-11-22 xtb 6.6 的结果不可信（来源 chat-20261122-101500；待确认）', why: '作者说别再用', source: CHAT, evidence: '6.6 的结果别再用' }] });
	const { dream, index, root, chatsRoot } = await setUp(t, { settings: deepseek(model.url) });
	await dream.run();
	const [first, second] = (await dream.shown()).proposals;
	assert.equal((await dream.answer(first.id, true)).accepted, true);
	assert.equal(await readFile(index, 'utf8'), INDEX.replace(fix.old, fix.new));
	await dream.answer(second.id, false);
	assert.equal((await dream.shown()).proposals.length, 0);
	await assert.rejects(readFile(join(root, 'memory', 'lessons.md'), 'utf8'), 'not written');

	// Said again in a conversation since: the one said 不要 to not proposed again; the first, its lines gone, dropped.
	const later = Date.now() / 1000 + 5;
	await utimes(join(chatsRoot, CHAT, 'index.md'), later, later);
	await writeFile(index, INDEX);
	await dream.run();
	const waiting = (await dream.shown()).proposals;
	assert.deepEqual(waiting.map((proposal) => proposal.file), ['MEMORY.md']);
	await writeFile(index, '# 记忆\n');
	await assert.rejects(dream.answer(waiting[0].id, true), (error) => error.statusCode === 409 && /不在 MEMORY.md 里/u.test(error.message));
	assert.equal((await dream.shown()).proposals.length, 0, 'the stale one dropped');
	assert.equal(await readFile(index, 'utf8'), '# 记忆\n');
});

test('the browser tests’ server: a model not on this machine never asked; none at all: 现在整理 refused, the schedule silent', async (t) => {
	const { dream } = await setUp(t, { settings: deepseek('https://api.deepseek.com/anthropic'), localOnly: true });
	assert.equal((await dream.shown()).model, null);
	await assert.rejects(dream.run(), (error) => error.statusCode === 400);
	await assert.rejects(dream.begin(), (error) => error.statusCode === 400);
	assert.equal(await dream.tick(), null);
});

test('the schedule: due once a day after 03:00; off, never; a failed run kept with its error, tried again an hour on', async (t) => {
	let now = new Date(2026, 10, 22, 2, 0).getTime();
	const model = await fakeModel(t, { status: 503 });
	const { dream } = await setUp(t, { settings: deepseek(model.url), now: () => now });
	// Not run before: due at once (the last 03:00 was yesterday's).
	const first = await dream.tick();
	assert.equal(first.status, 'failed');
	assert.match(first.error, /503/u);
	assert.doesNotMatch(first.error, /test-key/u);
	assert.equal((await dream.shown()).lastRun.status, 'failed');
	now += 10 * 60_000;
	assert.equal(await dream.tick(), null, 'not again at once');
	now += 60 * 60_000;
	assert.equal((await dream.tick()).status, 'failed', 'again an hour on');
	assert.equal(model.asked.length, 2);

	await dream.set({ on: false });
	now = new Date(2026, 10, 23, 4, 0).getTime();
	assert.equal(await dream.tick(), null, 'off');
	await dream.set({ on: true });
	const run = await dream.tick();
	assert.equal(run.trigger, 'schedule');
	now += 60_000;
	assert.equal(await dream.tick(), null);
});

// 自动了解我: the notes changed since the last run read too; what they suggest checked against what was read of them.

const NOTE = 'note:solvation';
const NOTE_TEXT = '# 溶剂化自由能\ntags: 计算, 溶剂\n\n这个月在算有机小分子的溶剂化自由能，全部用 SMD 模型和 B3LYP-D3/6-31G** 基组。\n\n12 月 15 日之前要交组会报告。\n\nΔG 大约是 -40 kcal/mol，误差 1.23 kcal/mol。';
const aboutMe = {
	file: 'about-me.md',
	action: 'add',
	new: '- 2026-11-22 在算有机小分子的溶剂化自由能，用 SMD + B3LYP-D3/6-31G**（来源 note:solvation；已确认）',
	why: '笔记里写着他在做什么',
	source: NOTE,
	evidence: '全部用 SMD 模型和 B3LYP-D3/6-31G** 基组',
};

test('from a note: kept when its evidence is in what was read of it, 待确认 whatever the model says; invented evidence, a note not read, dropped', () => {
	const files = new Map([['MEMORY.md', INDEX]]);
	const notes = new Map([[NOTE, NOTE_TEXT]]);
	const kept = validProposals(
		[
			aboutMe,
			// The index points there (a line of its own).
			{ file: 'MEMORY.md', action: 'add', new: '- 2026-11-22 作者在做什么、用什么方法：见 about-me.md（来源 note:solvation；待确认）', why: '指过去', source: NOTE, evidence: '12 月 15 日之前要交组会报告' },
			// Not in the note: made up.
			{ ...aboutMe, file: 'projects/solvation.md', evidence: '已经全部算完了，下周写论文' },
			// A note not read this time, or not a note's name.
			{ ...aboutMe, file: 'projects/a.md', source: 'note:other' },
			{ ...aboutMe, file: 'projects/b.md', source: 'note:../x' },
		],
		{ files, chats: new Map(), notes },
	);
	assert.deepEqual(kept.map((proposal) => proposal.file), ['about-me.md', 'MEMORY.md']);
	assert.match(kept[0].new, /（来源 note:solvation；待确认）$/u, 'what a note suggests is to be confirmed');
});

test('numbers, signs, decimal points and a basis set’s stars compared as they are', () => {
	const files = new Map([['MEMORY.md', '# 记忆\n\n- 2026-11-01 优化用 6-31G* 基组（来源 chat-20261101-090000；已确认）\n']]);
	const notes = new Map([[NOTE, NOTE_TEXT]]);
	const proposal = (more) => ({ file: 'about-me.md', action: 'add', why: '…', source: NOTE, ...more });
	const kept = validProposals(
		[
			// The note says 6-31G**, -40, 1.23: evidence that drops a star, a sign, a point is not in it.
			proposal({ new: '- a', evidence: 'B3LYP-D3/6-31G* 基组' }),
			proposal({ new: '- b', evidence: '大约是 40 kcal/mol' }),
			proposal({ new: '- c', evidence: '误差 123 kcal/mol' }),
			proposal({ new: '- d', evidence: 'ΔG 大约是 -4' }),
			// A line with 6-31G** is not the one with 6-31G* there already.
			{ file: 'MEMORY.md', action: 'add', new: '- 2026-11-22 优化用 6-31G** 基组（来源 note:solvation；待确认）', why: '…', source: NOTE, evidence: 'B3LYP-D3/6-31G** 基组' },
			// The same line with an en dash for the hyphen: there already.
			{ file: 'MEMORY.md', action: 'add', new: '- 2026–11–01 优化用 6–31G* 基组（来源 chat–20261101–090000；已确认）', why: '…', source: CHAT, evidence: '现在改用 xtb 6.7 了' },
		],
		{ files, chats: new Map([[CHAT, SAID]]), notes },
	);
	assert.deepEqual(kept.map((each) => each.new), ['- 2026-11-22 优化用 6-31G** 基组（来源 note:solvation；待确认）']);
	// And 6-31G* changed into 6-31G** is a change (not the same line, compared plain).
	const changed = validProposals([{ file: 'MEMORY.md', action: 'replace', old: '- 2026-11-01 优化用 6-31G* 基组（来源 chat-20261101-090000；已确认）', new: '- 2026-11-01 优化用 6-31G** 基组（来源 note:solvation；待确认）', why: '笔记里用的是 6-31G**', source: NOTE, evidence: 'B3LYP-D3/6-31G** 基组' }], { files, chats: new Map(), notes });
	assert.equal(changed.length, 1);
});

test('a line rewritten brings no word that is neither in the lines it replaces nor in its evidence', () => {
	const files = new Map([['MEMORY.md', INDEX]]);
	const chats = new Map([[CHAT, SAID]]);
	const replace = (added) => ({ ...fix, new: added });
	const kept = validProposals(
		[
			// Words of the old line and of the evidence, joined: kept.
			replace('- 2026-11-22 计算改用 xtb 6.7，6.6 的结果不再用（来源 chat-20261122-101500；已确认）'),
			// A fact nobody said: GFN2, a number not there (6.8), words not there (精度更高).
			replace('- 2026-11-22 计算用 xtb 6.7 的 GFN2（来源 chat-20261122-101500；已确认）'),
			replace('- 2026-11-22 计算用 xtb 6.8（来源 chat-20261122-101500；已确认）'),
			replace('- 2026-11-22 计算用 xtb 6.7，精度更高（来源 chat-20261122-101500；已确认）'),
		].map((each, index) => ({ ...each, file: index ? `x${index}.md` : 'MEMORY.md' })),
		{ files: new Map([...files, ['x1.md', INDEX], ['x2.md', INDEX], ['x3.md', INDEX]]), chats },
	);
	assert.deepEqual(kept.map((each) => each.file), ['MEMORY.md']);
	// A pointer left in the index: the file it points to may be named.
	const moved = validProposals(
		[{ file: 'MEMORY.md', action: 'replace', old: '- 2026-11-02 图都放在 assets/（来源 chat-20261102-090000；已确认）', new: '- 2026-11-02 图：见 projects/figures.md', why: '挪出索引', source: 'memory', evidence: '图都放在 assets/' }, { file: 'projects/figures.md', action: 'add', new: '- 2026-11-02 图都放在 assets/（来源 chat-20261102-090000；已确认）', why: '挪出索引', source: 'memory', evidence: '图都放在 assets/' }],
		{ files, chats },
	);
	assert.equal(moved.length, 2);
});

test('the author’s preferences: never taken out; changed only with their words for it', () => {
	const preferences = '# 作者的偏好\n\n- 2026-10-24 回复一律用中文。\n- 2026-10-25 回复一律用中文。\n- 2026-10-26 公式不要自动编号。\n';
	const files = new Map([['MEMORY.md', INDEX], ['preferences.md', preferences]]);
	const chats = new Map([[CHAT, '```ask\n公式还是自动编号吧，回复一律用中文\n```']]);
	const kept = validProposals(
		[
			// A duplicate, taken out as a tidy-up: no.
			{ file: 'preferences.md', action: 'delete', old: '- 2026-10-25 回复一律用中文。', why: '重复', source: 'memory', evidence: '回复一律用中文' },
			// Two merged into one (one taken out): no.
			{ file: 'preferences.md', action: 'replace', old: '- 2026-10-24 回复一律用中文。\n- 2026-10-25 回复一律用中文。', new: '- 2026-10-24 回复一律用中文。', why: '合并', source: CHAT, evidence: '回复一律用中文' },
			// Changed as a tidy-up of the memory alone: no.
			{ file: 'preferences.md', action: 'replace', old: '- 2026-10-26 公式不要自动编号。', new: '- 2026-10-26 公式不要编号。', why: '短一点', source: 'memory', evidence: '公式不要自动编号' },
			// Changed by what the author said: yes.
			{ file: 'preferences.md', action: 'replace', old: '- 2026-10-26 公式不要自动编号。', new: '- 2026-11-22 公式自动编号。', why: '作者改主意了', source: CHAT, evidence: '公式还是自动编号吧' },
		],
		{ files, chats },
	);
	assert.deepEqual(kept.map((each) => [each.file, each.action, each.source]), [['preferences.md', 'replace', CHAT]]);
});

test('a run changes or takes out a fifth of the entries at most (four at least); what it adds is not counted', () => {
	const lines = Array.from({ length: 25 }, (_, index) => `- 2026-11-01 第 ${index + 1} 条：xtb 6.6 的结果（来源 chat-20261101-090000；已确认）`);
	const files = new Map([['MEMORY.md', `# 记忆\n\n${lines.join('\n')}\n`]]);
	const chats = new Map([[CHAT, SAID]]);
	const deletes = lines.slice(0, 8).map((old) => ({ file: 'MEMORY.md', action: 'delete', old, why: '6.6 的结果别再用', source: CHAT, evidence: '6.6 的结果别再用' }));
	const adds = [1, 2, 3].map((index) => ({ file: `projects/p${index}.md`, action: 'add', new: `- 2026-11-22 改用 xtb 6.7 了（来源 ${CHAT}；已确认）`, why: '…', source: CHAT, evidence: '现在改用 xtb 6.7 了' }));
	const kept = validProposals([...deletes, ...adds], { files, chats });
	assert.equal(kept.filter((each) => each.action === 'delete').length, 5, '25 entries: 5 at most');
	assert.equal(kept.filter((each) => each.action === 'add').length, 3);
	// Two lines replaced at once count as two.
	const two = { file: 'MEMORY.md', action: 'replace', old: `${lines[0]}\n${lines[1]}`, new: `${lines[0]}\n${lines[1]}\n- 2026-11-22 现在改用 xtb 6.7 了`, why: '…', source: CHAT, evidence: '现在改用 xtb 6.7 了' };
	assert.equal(validProposals([two, ...deletes.slice(2)], { files, chats }).length, 4);
	// A small memory: four still.
	assert.equal(validProposals(deletes.slice(0, 6), { files: new Map([['MEMORY.md', lines.slice(0, 6).join('\n')]]), chats }).length, 4);
});

/** A note of the copy of blog/ in `root`, written, its time set `ago` ms back. */
async function writeNote(root, slug, text, ago = 0) {
	await mkdir(join(root, 'blog', slug), { recursive: true });
	const file = join(root, 'blog', slug, 'index.md');
	await writeFile(file, text);
	const at = (Date.now() - ago) / 1000;
	await utimes(file, at, at);
}

test('a run reads the notes changed since (the first time, a fortnight), the newest first, capped; huge ones only their start', async (t) => {
	const model = await fakeModel(t, { proposals: [aboutMe, { ...aboutMe, file: 'projects/x.md', evidence: '这句笔记里没有' }] });
	const root = await mkdtemp(join(tmpdir(), 'memory-dream-notes-'));
	// Never failing (something of the test's may still be writing there; node:test skips the cleanups after one
	// that throws, and what they close would keep the file's process going).
	t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch((error) => console.warn(`[test] ${error.message}`)));
	const day = 24 * 60 * 60_000;
	await writeNote(root, 'solvation', `---\ntitle: "溶剂化自由能"\ntags: [计算, 溶剂]\n---\n\n${NOTE_TEXT.split('\n\n').slice(1).join('\n\n')}\n`, 60_000);
	await writeNote(root, 'old-note', '---\ntitle: "一个月前的"\n---\n\n很早以前写的。\n', 30 * day);
	await writeNote(root, 'ocr-book', `---\ntitle: "识别出来的书"\n---\n\n${'识别出来的文字。'.repeat(20_000)}\n`, 2 * 60 * 60_000);
	for (let index = 0; index < 12; index += 1) await writeNote(root, `long-${index}`, `---\ntitle: "长笔记 ${index}"\n---\n\n${'这是一段很长的笔记。'.repeat(1000)}\n`, (3 + index) * 60 * 60_000);
	await writeNote(root, 'not-a-slug_', '不是笔记的文件夹。\n');
	const settingsFile = join(root, '.retainnote-settings.json');
	await writeFile(settingsFile, JSON.stringify(deepseek(model.url)));
	const memory = new AgentMemory({ folder: join(root, 'memory') });
	const dream = new MemoryDream({ settingsFile, memory, chatsRoot: join(root, 'chats'), notesRoot: join(root, 'blog'), file: join(root, 'chats', 'memory-dream.json') });
	t.after(() => (memory.stop(), dream.stop()));

	// No conversation had: the notes alone are worth a run.
	const run = await dream.run();
	assert.equal(run.status, 'proposed');
	assert.equal(run.read, 0);
	assert.equal(run.proposed, 1, 'only the proposal whose evidence is in the note');
	const content = model.asked[0].body.messages[0].content;
	const slugs = [...content.matchAll(/<note slug="([^"]+)"/gu)].map((found) => found[1]);
	assert.equal(slugs[0], 'solvation', 'the newest first');
	assert.match(content, /<note slug="solvation" title="溶剂化自由能" changed="\d{4}-\d\d-\d\d">\n# 溶剂化自由能\ntags: 计算, 溶剂\n\n这个月在算/u);
	assert.ok(slugs.includes('ocr-book'));
	assert.ok(!slugs.includes('old-note'), 'changed before the fortnight');
	assert.ok(!slugs.includes('not-a-slug_'));
	assert.ok(slugs.length < 15, 'capped: not every long note');
	assert.equal(run.notes, slugs.length);
	const ocr = /<note slug="ocr-book"[^>]*>\n([^]*?)\n<\/note>/u.exec(content)[1];
	assert.ok(ocr.length < 1000, 'a huge note: only its start');
	const notesRead = [...content.matchAll(/<note [^>]*>\n([^]*?)\n<\/note>/gu)].reduce((sum, found) => sum + found[1].length, 0);
	assert.ok(notesRead <= 40_000 + 20, `${notesRead} read of the notes`);
	assert.match(model.asked[0].body.system, /只记记忆里还没有/u, 'told what to learn from the notes');
	const [waiting] = (await dream.shown()).proposals;
	assert.equal(waiting.source, NOTE);
	assert.match(waiting.new, /待确认/u);

	// Nothing changed since: the model not asked; a note written again: read again (only it).
	assert.equal((await dream.run()).status, 'nothing-new');
	assert.equal(model.asked.length, 1);
	await writeNote(root, 'old-note', '---\ntitle: "一个月前的"\n---\n\n今天又改了一句。\n', -5000);
	const again = await dream.run();
	assert.equal(again.notes, 1);
	assert.match(model.asked[1].body.messages[0].content, /<note slug="old-note"/u);

	// 同意: written, its source the note (改动记录 names it).
	await dream.answer(waiting.id, true);
	assert.match(await readFile(join(root, 'memory', 'about-me.md'), 'utf8'), /来源 note:solvation；待确认/u);
});
