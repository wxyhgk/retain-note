import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { AgentMemory } from '../ai/agent-memory.mjs';
import { briefContent, chatGist, DailyBrief, datesSoon, waitingIn } from './daily-brief.mjs';
import { Notifier } from './notifier.mjs';
import { lastDue } from './scheduled-run.mjs';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
/** 2026-11-22 09:00 on this machine's clock. */
const MORNING = new Date(2026, 10, 22, 9, 0).getTime();
const CHAT = 'chat-20261121-153000';

/** A stand-in for DeepSeek's Anthropic API answering `answer`; what it is asked kept. */
async function fakeModel(t, answer = '**昨天做了什么**\n- 算了苯的过渡态。') {
	const asked = [];
	const server = createServer((request, response) => {
		let body = '';
		request.on('data', (chunk) => (body += chunk));
		request.on('end', () => {
			asked.push(JSON.parse(body));
			response.writeHead(200, { 'content-type': 'application/json' });
			response.end(JSON.stringify({ type: 'message', role: 'assistant', content: [{ type: 'text', text: answer }] }));
		});
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => new Promise((resolve) => (server.close(resolve), server.closeAllConnections())));
	return { url: `http://127.0.0.1:${server.address().port}`, asked };
}

const deepseek = (url) => ({ panelModels: { provider: 'claude-account', services: { deepseek: { apiKey: 'test-key', baseUrl: url } } } });

/**
 * Notes (a page with a calculation that failed yesterday), a conversation had yesterday (unless `chat` is false), the
 * memory (a deadline in three days), the settings; the brief over them, its notices to a channel that keeps them.
 */
async function setUp(t, { settings = {}, chat = true, memoryText = null, localOnly = false, clock = { now: MORNING }, waiting = async () => [], scheduled = async () => [] } = {}) {
	const root = await mkdtemp(join(tmpdir(), 'daily-brief-'));
	const settingsFile = join(root, '.retainnote-settings.json');
	const blogRoot = join(root, 'blog');
	const chatsRoot = join(root, 'chats');
	// Told at the Mac too, so a notice reaches the channel.
	await writeFile(settingsFile, JSON.stringify({ notify: { always: true }, ...settings }));
	await mkdir(join(root, 'memory'), { recursive: true });
	await writeFile(join(root, 'memory', 'MEMORY.md'), memoryText ?? '# 记忆\n\n- 2026-11-01 苯的项目：算到第三步\n- 2026-11-20 组会报告 2026-11-25 交（来源 chat-x；已确认）\n- 2026-11-02 论文 2027-03-01 投稿\n');
	if (chat) {
		await mkdir(join(chatsRoot, CHAT), { recursive: true });
		const page = join(chatsRoot, CHAT, 'index.md');
		await writeFile(page, '---\ntitle: "苯的过渡态"\npubDate: 2026-11-21\ndraft: true\n---\n\n```ask\n帮我找苯加氢的过渡态\n```\n\n好的，先用 xtb 预优化。\n\n```ask\n结果怎么样？\n```\n\n过渡态找到了，虚频 -512 cm⁻¹。\n');
		await utimes(page, (MORNING - 18 * HOUR) / 1000, (MORNING - 18 * HOUR) / 1000);
	}
	const run = join(blogRoot, 'benzene', 'assets', 'jobs', 'ts', '001');
	await mkdir(run, { recursive: true });
	await writeFile(join(blogRoot, 'benzene', 'index.md'), '---\ntitle: 苯加氢\npubDate: 2026-11-01\n---\n\n正文\n');
	await writeFile(join(run, 'run.json'), JSON.stringify({ id: 'ts', run: '001', program: 'xtb', host: 'local', hostLabel: '本机', state: 'failed', error: 'SCF 不收敛', finished: new Date(MORNING - 10 * HOUR).toISOString() }));
	const memory = new AgentMemory({ folder: join(root, 'memory') });
	const notices = [];
	const notifier = new Notifier({ settingsFile, now: () => clock.now });
	notifier.addChannel({ name: 'test', ready: () => true, send: async (notice) => void notices.push(notice) });
	const brief = new DailyBrief({ settingsFile, chatsRoot, blogRoot, memory, notifier, waiting, scheduled, localOnly, now: () => clock.now });
	t.after(async () => {
		memory.stop();
		brief.stop();
		notifier.stop();
		await rm(root, { recursive: true, force: true });
	});
	return { root, brief, notices, chatsRoot, settingsFile, clock };
}

test('a conversation page as the brief tells it: title, the asks, how it ended; never spoken to, nothing', () => {
	const gist = chatGist('---\ntitle: "苯"\n---\n\n````ask\n有 ``` 的问题\n````\n\n回答\n\n![](ai/pictures/a.png)\n');
	assert.deepEqual(gist, { title: '苯', asks: ['有 ``` 的问题'], answer: '回答' });
	assert.equal(chatGist('---\ntitle: "空"\n---\n\n'), null);
});

test('dates coming up in the memory: the next fortnight, not an entry’s own day', () => {
	const soon = datesSoon(new Map([['MEMORY.md', '- 2026-11-22 今天写的一条\n- 2026-11-20 报告 2026-11-25 交\n- 投稿 2027-03-01\n- 11月30日 答辩']]), MORNING);
	assert.deepEqual(soon.map((entry) => entry.line), ['- 2026-11-20 报告 2026-11-25 交', '- 11月30日 答辩']);
});

test('nothing at all to tell: no content for the model', () => {
	assert.equal(briefContent({ now: MORNING, chats: [], jobs: [], index: '# 记忆', soon: [], waiting: [], scheduled: [] }), null);
});

test('the brief: made of the material by the cheap model, kept by its day, sent once with its key', async (t) => {
	const model = await fakeModel(t);
	const { brief, notices, chatsRoot } = await setUp(t, {
		settings: deepseek(model.url),
		waiting: async () => [{ id: 'x', title: '改图', what: ['要写 blog/a/index.md'] }],
		scheduled: async () => [{ name: '看 arXiv', at: MORNING + 2 * HOUR }],
	});
	const run = await brief.tick();
	assert.equal(run.status, 'made');
	assert.equal(run.told, 'sent');
	assert.equal(model.asked.length, 1);
	const { system, messages, model: asked } = model.asked[0];
	assert.equal(asked, 'deepseek-flash');
	assert.match(system, /只用材料里写着的事/u);
	const content = messages[0].content;
	assert.match(content, /今天是 2026-11-22（星期日）/u);
	assert.match(content, /<conversation id="chat-20261121-153000" title="苯的过渡态">\n作者问：帮我找苯加氢的过渡态\n作者问：结果怎么样？\n最后的回答：过渡态找到了/u);
	assert.match(content, /《苯加氢》里的计算 ts（xtb，在 本机）：失败：SCF 不收敛/u);
	assert.match(content, /<dates-soon>\n- - 2026-11-20 组会报告 2026-11-25 交/u);
	assert.doesNotMatch(content, /<dates-soon>[^<]*2027-03-01/u);
	assert.match(content, /对话「改图」在等你：要写 blog\/a\/index.md/u);
	assert.match(content, /- 11:00 看 arXiv/u);

	assert.equal(await readFile(join(chatsRoot, 'briefs', '2026-11-22.md'), 'utf8'), '# 简报 2026-11-22\n\n**昨天做了什么**\n- 算了苯的过渡态。\n');
	assert.deepEqual(notices, [{ kind: 'brief', title: '今天的简报（2026-11-22）', body: '**昨天做了什么**\n- 算了苯的过渡态。', key: 'brief:2026-11-22' }]);
	assert.deepEqual((await brief.shown()).latest, { date: '2026-11-22', text: '# 简报 2026-11-22\n\n**昨天做了什么**\n- 算了苯的过渡态。\n' });

	// Due no more today; by hand it is made again, but the phone told once.
	assert.equal(await brief.tick(), null);
	const again = await brief.run();
	assert.equal(again.status, 'made');
	assert.equal(again.told, 'again');
	assert.equal(notices.length, 1);
});

test('nothing new: no brief (by default), or a one-line one; the model never asked', async (t) => {
	const model = await fakeModel(t);
	const quiet = await setUp(t, { settings: deepseek(model.url), chat: false, memoryText: '# 记忆\n\n- 2026-11-01 苯的项目\n' });
	// The calculation was more than a day ago.
	quiet.clock.now = MORNING + 2 * DAY;
	const run = await quiet.brief.tick();
	assert.equal(run.status, 'nothing');
	assert.equal(model.asked.length, 0);
	assert.deepEqual(quiet.notices, []);
	assert.equal((await quiet.brief.shown()).latest, null);

	const line = await setUp(t, { settings: { ...deepseek(model.url), dailyBrief: { whenNothing: 'line' } }, chat: false, memoryText: '# 记忆\n' });
	line.clock.now = MORNING + 2 * DAY;
	assert.equal((await line.brief.tick()).status, 'made');
	assert.equal(model.asked.length, 0);
	assert.equal(line.notices[0].body, '昨天没有新的对话和计算，今天也没有到期或在等你的事。');
	assert.equal(line.notices[0].key, 'brief:2026-11-24');
});

test('the schedule: at its time, once; slept through for days, caught up once; failed, tried again an hour on', async (t) => {
	let fail = false;
	const asked = [];
	const server = createServer((request, response) => {
		request.resume();
		request.on('end', () => {
			asked.push(1);
			response.writeHead(fail ? 503 : 200, { 'content-type': 'application/json' });
			response.end(fail ? '{"error":"busy"}' : JSON.stringify({ content: [{ type: 'text', text: '简报' }] }));
		});
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => new Promise((resolve) => (server.close(resolve), server.closeAllConnections())));
	const { brief, clock } = await setUp(t, { settings: { ...deepseek(`http://127.0.0.1:${server.address().port}`), dailyBrief: { whenNothing: 'line' } }, memoryText: '# 记忆\n' });

	assert.equal(lastDue(MORNING, { at: { hour: 8, minute: 0 } }), new Date(2026, 10, 22, 8, 0).getTime());
	assert.equal(lastDue(MORNING, { at: { hour: 8, minute: 0 }, every: 'week', weekday: 1 }), new Date(2026, 10, 16, 8, 0).getTime());

	assert.equal((await brief.tick()).status, 'made');
	assert.equal(await brief.tick(), null);
	// The next morning before eight: not yet; after: once.
	clock.now = MORNING + DAY - 2 * HOUR;
	assert.equal(await brief.tick(), null);
	clock.now = MORNING + DAY;
	assert.ok(await brief.tick());
	assert.equal(await brief.tick(), null);
	// Asleep three days, woken in the afternoon: one brief, not three.
	clock.now = MORNING + 4 * DAY + 6 * HOUR;
	assert.ok(await brief.tick());
	assert.equal(await brief.tick(), null);
	assert.equal(asked.length, 1, 'the later ones had nothing new: one line, no model');

	// A failed one: not again at once, again an hour on.
	fail = true;
	clock.now = MORNING + 5 * DAY;
	await writeFile(join(brief.chatsRoot, CHAT, 'index.md'), '---\ntitle: "新"\n---\n\n```ask\n再算一次\n```\n\n好。\n');
	await utimes(join(brief.chatsRoot, CHAT, 'index.md'), (clock.now - HOUR) / 1000, (clock.now - HOUR) / 1000);
	const failed = await brief.tick();
	assert.equal(failed.status, 'failed');
	assert.match(failed.error, /503/u);
	clock.now += 30 * 60_000;
	assert.equal(await brief.tick(), null);
	fail = false;
	clock.now += 40 * 60_000;
	assert.equal((await brief.tick()).status, 'made');
});

test('no key, off, or (a test server) a model not of this machine: nothing done', async (t) => {
	const none = await setUp(t);
	assert.equal(await none.brief.tick(), null);
	assert.equal((await none.brief.shown()).model, null);
	await assert.rejects(none.brief.run(), { statusCode: 400 });

	const model = await fakeModel(t);
	const off = await setUp(t, { settings: { ...deepseek(model.url), dailyBrief: { on: false } } });
	assert.equal(await off.brief.tick(), null);

	const remote = await setUp(t, { settings: deepseek('https://api.deepseek.invalid/anthropic'), localOnly: true });
	assert.equal(await remote.brief.tick(), null);
	await assert.rejects(remote.brief.run(), { statusCode: 400 });
	assert.deepEqual(remote.notices, []);
	assert.equal(model.asked.length, 0);
});

test('settings: time and what to do when there is nothing, checked', async (t) => {
	const { brief } = await setUp(t);
	assert.deepEqual(await brief.set({ at: '7:30', whenNothing: 'line' }).then(({ on, at, whenNothing }) => ({ on, at, whenNothing })), { on: true, at: '07:30', whenNothing: 'line' });
	await assert.rejects(brief.set({ at: '25:00' }), { statusCode: 400 });
	await assert.rejects(brief.set({ whenNothing: 'loud' }), { statusCode: 400 });
});

test('the conversations waiting on the author: a permission not chosen, a question not answered', async () => {
	const sessions = new Map([
		['a', { items: [{ kind: 'permission', title: '写文件', chosen: null }] }],
		['b', { items: [{ kind: 'permission', title: '旧的', chosen: 'allow' }] }],
		['c', { items: [{ kind: 'question', message: '用哪个基组？', answer: null }] }],
	]);
	const conversations = {
		list: async () => [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'c', title: 'C' }, { id: 'kept', title: 'K' }],
		get: (id) => {
			if (!sessions.has(id)) throw new Error('none');
			return sessions.get(id);
		},
	};
	assert.deepEqual(await waitingIn(/** @type {any} */ (conversations)), [
		{ id: 'a', title: 'A', what: ['写文件'] },
		{ id: 'c', title: 'C', what: ['用哪个基组？'] },
	]);
});
