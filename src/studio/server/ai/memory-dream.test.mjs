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
	const settingsFile = join(root, '.studio-settings.json');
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
