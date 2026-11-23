import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { DailyBrief } from '../notify/daily-brief.mjs';
import { InterestFinder } from '../notify/interest-finder.mjs';
import { briefOf, doingOf, papersOf, Today } from './today.mjs';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** 2026-11-23 15:00 on this machine's clock. */
const NOW = new Date(2026, 10, 23, 15, 0).getTime();
const iso = (ms) => new Date(ms).toISOString();

/** A conversation as AgentSessions holds it: its state, its items, its summary's title. */
function session(id, title, state, items = [], updated = NOW - HOUR) {
	return { id, state, items, updated: iso(updated), summary: () => ({ title }) };
}

/** A page of blog/, written at `at`. */
async function page(blogRoot, slug, title, at, icon = '') {
	await mkdir(join(blogRoot, slug), { recursive: true });
	const file = join(blogRoot, slug, 'index.md');
	await writeFile(file, `---\ntitle: ${title}\n${icon ? `icon: ${icon}\n` : ''}---\n\n正文\n`);
	await utimes(file, at / 1000, at / 1000);
}

/** A run of a calculation of a page, as job-runs.mjs keeps it. */
async function run(blogRoot, slug, id, name, record) {
	const folder = join(blogRoot, slug, 'assets', 'jobs', id, name);
	await mkdir(folder, { recursive: true });
	await writeFile(join(folder, 'run.json'), JSON.stringify({ format: 1, id, run: name, program: 'xtb', host: 'local', hostLabel: '本机', created: iso(NOW - 2 * HOUR), started: null, finished: null, error: null, ...record }));
}

/**
 * Notes: pages, calculations (one running, one done today, one failed today, one done yesterday); today's brief and
 * papers found, kept as the brief and the finder keep them; conversations (one asking leave, one at work, one idle); the
 * memory's proposals, today's tasks, QQ connected. The Today over them, its clock `clock.now`.
 */
async function setUp(t, { clock = { now: NOW } } = {}) {
	const root = await mkdtemp(join(tmpdir(), 'today-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const blogRoot = join(root, 'blog');
	const chatsRoot = join(root, 'chats');
	const settingsFile = join(root, '.studio-settings.json');
	await writeFile(settingsFile, '{}');
	for (let at = 0; at < 8; at += 1) await page(blogRoot, `note-${at}`, `笔记 ${at}`, NOW - (at + 1) * HOUR);
	await page(blogRoot, 'benzene', '苯加氢', NOW - 30 * MINUTE, '⚗️');
	await run(blogRoot, 'benzene', 'ts', '20261123-140000', { title: '过渡态', molecule: 'C6H8', state: 'running', started: iso(NOW - 25 * MINUTE) });
	await run(blogRoot, 'benzene', 'opt', '20261123-090000', { title: '预优化', state: 'done', started: iso(NOW - 6 * HOUR), finished: iso(NOW - 5 * HOUR) });
	await run(blogRoot, 'note-3', 'freq', '20261123-100000', { state: 'failed', started: iso(NOW - 5 * HOUR), finished: iso(NOW - 4 * HOUR), error: 'SCF 不收敛' });
	await run(blogRoot, 'note-3', 'freq', '20261122-100000', { state: 'done', started: iso(NOW - 29 * HOUR), finished: iso(NOW - 28 * HOUR) });
	await mkdir(join(chatsRoot, 'briefs'), { recursive: true });
	await writeFile(join(chatsRoot, 'briefs', '2026-11-23.md'), '# 简报 2026-11-23\n\n**昨天做了什么**\n- 找到了苯加氢的过渡态。\n\n**今天要注意**\n- 组会报告 11-25 交。\n- 对话「基组」在等你。\n');
	await mkdir(join(chatsRoot, 'found'), { recursive: true });
	await writeFile(join(chatsRoot, 'found', '2026-11-23.md'), '# 可能感兴趣的 2026-11-23\n\n1. **[Finding transition states fast](https://arxiv.org/abs/2611.04242v1)**\n   A. Author · 2026-11-22 · arXiv\n   为什么和你有关（过渡态搜索）：讲的就是过渡态搜索\n2. **[Solvation, again](https://example.org/solvation)**\n   网页\n   为什么和你有关（溶剂化）：溶剂化模型\n');

	const sessions = [
		session('chat-asking', '基组怎么选', 'running', [{ kind: 'user', id: 'u1', text: '算一下' }, { kind: 'permission', id: 'p1', title: 'xtb opt.xyz', chosen: null }, { kind: 'question', id: 'q1', message: '用哪个基组？', answer: null }], NOW - 10 * MINUTE),
		session('chat-busy', '苯的过渡态', 'running', [{ kind: 'user', id: 'u2', text: '找过渡态' }, { kind: 'tool', id: 't1', title: 'crest ts.xyz --gfn2', status: 'in_progress' }], NOW - 3 * MINUTE),
		session('chat-idle', '闲聊', 'idle', [{ kind: 'user', id: 'u3', text: '你好' }, { kind: 'message', id: 'm1', text: '你好。' }]),
	];
	const conversations = { live: () => sessions };
	const today = new Today({
		conversations: /** @type {any} */ (conversations),
		blogRoot,
		dailyBrief: new DailyBrief({ settingsFile, chatsRoot, blogRoot }),
		interestFinder: new InterestFinder({ settingsFile, chatsRoot, blogRoot }),
		memoryDream: { shown: async () => ({ proposals: [{ id: 'a' }, { id: 'b' }] }) },
		automations: /** @type {any} */ ({ list: async () => ({ tasks: [{ id: 'later', name: '晚上整理', enabled: true, nextRunAt: NOW + 5 * HOUR }, { id: 'soon', name: '看 arXiv', enabled: true, nextRunAt: NOW + HOUR }, { id: 'tomorrow', name: '明天的', enabled: true, nextRunAt: NOW + 20 * HOUR }, { id: 'off', name: '关着的', enabled: false, nextRunAt: NOW + 2 * HOUR }] }) }),
		qq: { shown: async () => ({ state: 'connected' }) },
		now: () => clock.now,
		tellAfter: 10,
	});
	t.after(() => today.stop());
	return { today, sessions, blogRoot, clock };
}

test('今天: the conversations waiting and at work, the calculations, the brief, papers, proposals, pages and tasks of today', async (t) => {
	const { today } = await setUp(t);
	const shown = await today.shown();
	assert.equal(shown.date, '2026-11-23');
	assert.equal(shown.now, NOW);
	// Waiting: what it asks first, how many, since when (not seen asked here: when it was last spoken in).
	assert.deepEqual(shown.waiting, [{ id: 'chat-asking', title: '基组怎么选', kind: 'permission', what: 'xtb opt.xyz', count: 2, since: NOW - 10 * MINUTE }]);
	// At work: the latest first, each what it is doing.
	assert.deepEqual(
		shown.running.map(({ id, doing }) => ({ id, doing })),
		[
			{ id: 'chat-busy', doing: { kind: 'tool', title: 'crest ts.xyz --gfn2', toolKind: 'other' } },
			{ id: 'chat-asking', doing: null },
		],
	);
	// Calculations: running, done today, failed today; yesterday's not.
	assert.deepEqual(
		shown.jobs.running.map(({ slug, article, id, title, molecule, state, started }) => ({ slug, article, id, title, molecule, state, started })),
		[{ slug: 'benzene', article: '苯加氢', id: 'ts', title: '过渡态', molecule: 'C6H8', state: 'running', started: NOW - 25 * MINUTE }],
	);
	assert.deepEqual(shown.jobs.done.map((job) => `${job.slug}/${job.id}`), ['benzene/opt']);
	assert.deepEqual(shown.jobs.failed.map((job) => ({ article: job.article, error: job.error })), [{ article: '笔记 3', error: 'SCF 不收敛' }]);
	// The brief: its first lines, more to read.
	assert.deepEqual(shown.brief.lines, ['**昨天做了什么**', '- 找到了苯加氢的过渡态。', '**今天要注意**']);
	assert.equal(shown.brief.more, true);
	assert.match(shown.brief.text, /^\*\*昨天做了什么\*\*/u);
	assert.deepEqual(shown.found, {
		date: '2026-11-23',
		count: 2,
		papers: [
			{ title: 'Finding transition states fast', url: 'https://arxiv.org/abs/2611.04242v1', meta: 'A. Author · 2026-11-22 · arXiv', why: '为什么和你有关（过渡态搜索）：讲的就是过渡态搜索' },
			{ title: 'Solvation, again', url: 'https://example.org/solvation', meta: '网页', why: '为什么和你有关（溶剂化）：溶剂化模型' },
		],
	});
	assert.deepEqual(shown.memory, { proposals: 2 });
	// The pages written in last, six of them.
	assert.deepEqual(shown.recent.map((entry) => entry.slug), ['benzene', 'note-0', 'note-1', 'note-2', 'note-3', 'note-4']);
	assert.deepEqual(shown.recent[0], { slug: 'benzene', title: '苯加氢', icon: '⚗️', modified: NOW - 30 * MINUTE });
	// Today's tasks still to run, in order (not tomorrow's, not one turned off).
	assert.deepEqual(shown.scheduled, [{ id: 'soon', name: '看 arXiv', at: NOW + HOUR }, { id: 'later', name: '晚上整理', at: NOW + 5 * HOUR }]);
	assert.deepEqual(shown.qq, { state: 'connected' });

	// Light: only the status line's.
	const light = await today.shown({ light: true });
	assert.deepEqual(Object.keys(light).sort(), ['date', 'jobs', 'now', 'qq', 'running', 'waiting']);
	assert.deepEqual(Object.keys(light.jobs), ['running']);
});

test('another day: yesterday’s brief and papers are not today’s', async (t) => {
	const { today, clock } = await setUp(t);
	clock.now = NOW + 24 * HOUR;
	const shown = await today.shown();
	assert.equal(shown.brief, null);
	assert.equal(shown.found, null);
	assert.deepEqual(shown.jobs.done, []);
	assert.deepEqual(shown.jobs.failed, []);
	// Still running.
	assert.equal(shown.jobs.running.length, 1);
});

test('kept a few seconds; a change of a conversation forgets it, says when it began, and is told once', async (t) => {
	const { today, sessions, clock } = await setUp(t);
	const first = await today.shown({ light: true });
	assert.equal(await today.shown({ light: true }), first, 'the same answer, kept');
	const told = [];
	today.subscribe((parts) => told.push(parts));

	// Leave asked here and now: since then. A turn begun: at work since then.
	clock.now = NOW + MINUTE;
	const asking = sessions[2];
	asking.state = 'running';
	asking.items.push({ kind: 'user', id: 'u4', text: '再算' }, { kind: 'permission', id: 'p9', title: 'rm -rf scratch', chosen: null });
	today.observe(asking, { type: 'session', session: { state: 'running' } });
	today.observe(asking, { type: 'item', item: asking.items.at(-1) });
	const after = await today.shown({ light: true });
	assert.notEqual(after, first);
	assert.deepEqual(after.waiting.find((entry) => entry.id === 'chat-idle'), { id: 'chat-idle', title: '闲聊', kind: 'permission', what: 'rm -rf scratch', count: 1, since: NOW + MINUTE });
	assert.equal(after.running.find((entry) => entry.id === 'chat-idle').since, NOW + MINUTE);
	await new Promise((resolve) => setTimeout(resolve, 40));
	assert.deepEqual(told, [['ai']]);

	// Streamed words, a step's output as it comes: no change to tell; a step begun, or over, is.
	today.observe(asking, { type: 'append', id: 'm1', text: '…' });
	today.observe(asking, { type: 'item', item: { kind: 'tool', id: 't9', title: 'ls', status: 'in_progress' } });
	await new Promise((resolve) => setTimeout(resolve, 40));
	today.observe(asking, { type: 'item', item: { kind: 'tool', id: 't9', title: 'ls', status: 'in_progress', output: 'a' } });
	await new Promise((resolve) => setTimeout(resolve, 40));
	today.observe(asking, { type: 'item', item: { kind: 'tool', id: 't9', title: 'ls', status: 'completed' } });
	await new Promise((resolve) => setTimeout(resolve, 40));
	assert.deepEqual(told, [['ai'], ['ai'], ['ai']]);
});

test('a calculation’s record changed on disk: read again, told', async (t) => {
	const listeners = new Set();
	const watcher = { subscribe: (listener) => (listeners.add(listener), () => listeners.delete(listener)) };
	const root = await mkdtemp(join(tmpdir(), 'today-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	await page(root, 'water', '水', NOW - HOUR);
	const today = new Today({ conversations: /** @type {any} */ ({ live: () => [] }), blogRoot: root, watcher, now: () => NOW, tellAfter: 10 });
	t.after(() => today.stop());
	assert.deepEqual((await today.shown({ light: true })).jobs.running, []);
	const told = [];
	today.subscribe((parts) => told.push(parts));
	await run(root, 'water', 'opt', '20261123-145000', { state: 'running', started: iso(NOW - 5 * MINUTE) });
	for (const listener of listeners) listener([{ slug: 'water', paths: ['assets/jobs/opt/20261123-145000/run.json', 'assets/jobs/opt/20261123-145000/xtb.out'] }]);
	assert.deepEqual((await today.shown({ light: true })).jobs.running.map((job) => job.article), ['水']);
	await new Promise((resolve) => setTimeout(resolve, 40));
	assert.deepEqual(told, [['jobs']]);
	// Nothing at all: each part empty, no QQ.
	const shown = await today.shown();
	assert.deepEqual({ waiting: shown.waiting, running: shown.running, brief: shown.brief, found: shown.found, memory: shown.memory, scheduled: shown.scheduled, qq: shown.qq }, { waiting: [], running: [], brief: null, found: null, memory: { proposals: 0 }, scheduled: [], qq: null });
});

test('the brief’s first lines, the papers of a digest, what a conversation at work is doing', () => {
	assert.equal(briefOf(null, '2026-11-23'), null);
	assert.equal(briefOf({ date: '2026-11-22', text: '# 简报\n\n昨天的' }, '2026-11-23'), null);
	assert.deepEqual(briefOf({ date: '2026-11-23', text: '# 简报 2026-11-23\n\n一句。\n' }, '2026-11-23'), { date: '2026-11-23', text: '一句。', lines: ['一句。'], more: false });
	assert.deepEqual(papersOf('1. **[A](javascript:alert(1))**\n2. **[B](https://b.org/x)**\n3. **[C](https://c.org)**\n   meta'), [
		{ title: 'B', url: 'https://b.org/x', meta: '', why: '' },
		{ title: 'C', url: 'https://c.org', meta: 'meta', why: '' },
	]);
	const at = (items) => doingOf({ items });
	assert.deepEqual(at([{ kind: 'user', text: 'x' }, { kind: 'thought', text: '…' }]), { kind: 'thinking' });
	assert.deepEqual(at([{ kind: 'user', text: 'x' }, { kind: 'message', text: '…' }]), { kind: 'writing' });
	assert.equal(at([{ kind: 'user', text: 'x' }, { kind: 'tool', title: 'ls', status: 'completed' }]), null);
	// Before what the author said last: not this turn's.
	assert.equal(at([{ kind: 'message', text: '旧的' }, { kind: 'user', text: 'x' }]), null);
});
