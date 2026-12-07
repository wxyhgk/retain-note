import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { AgentSessions } from '@blog/agents/agent-sessions.mjs';
import { ChatStore } from '@blog/agents/chat-store.mjs';
import { ChatFiling, cleanTitle, placeOf } from './chat-filing.mjs';
import { ChatLibrary } from './chat-library.mjs';
import { useCheapAgent } from './cheap-model.mjs';

const DAY = 24 * 60 * 60_000;
const NOW = Date.parse('2026-11-22T12:00:00Z');

/**
 * A stand-in for DeepSeek's Anthropic API: what it is asked kept; it answers what `answer(content)` gives (an object,
 * as JSON; a string, as it is; a number, that status).
 */
async function fakeModel(t, answer) {
	const asked = [];
	const server = createServer((request, response) => {
		let body = '';
		request.on('data', (chunk) => (body += chunk));
		request.on('end', () => {
			const parsed = JSON.parse(body);
			const content = parsed.messages[0].content;
			asked.push({ system: parsed.system, content, model: parsed.model });
			const given = answer(content);
			if (typeof given === 'number') {
				response.writeHead(given, { 'content-type': 'application/json' });
				response.end('{"error":"no"}');
				return;
			}
			response.writeHead(200, { 'content-type': 'application/json' });
			response.end(JSON.stringify({ type: 'message', role: 'assistant', content: [{ type: 'text', text: typeof given === 'string' ? given : JSON.stringify(given) }], stop_reason: 'end_turn' }));
		});
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => new Promise((resolve) => (server.close(resolve), server.closeAllConnections())));
	return { url: `http://127.0.0.1:${server.address().port}`, asked };
}

/** A conversation kept in chats/: what the author asked, an answer; updated `ago` before NOW. */
const record = (id, { asks = ['看看这篇文章'], answer = '好的。', slug = null, title = asks[0], named = false, ago = 0 } = {}) => ({
	id,
	agent: { id: 'pi', name: 'pi' },
	acpSessionId: null,
	cwd: '/',
	slug,
	title,
	...(named ? { named: true } : {}),
	created: new Date(NOW - ago - 60_000).toISOString(),
	updated: new Date(NOW - ago).toISOString(),
	service: null,
	configOptions: [],
	items: [...asks.flatMap((text, n) => [{ kind: 'user', id: `u${n}`, text }]), { kind: 'message', id: 'm', text: answer }],
	pageThrough: 'm',
});

/** The RetainNote's settings (a DeepSeek key at the stand-in, unless `key` false), chats/ with `records`, the library, the filing. */
async function setUp(t, { model = null, records = [], settings = {}, key = true, localOnly = true, pause = 0 } = {}) {
	const folder = await mkdtemp(join(tmpdir(), 'chat-filing-'));
	const settingsFile = join(folder, '.retainnote-settings.json');
	const panelModels = key ? { panelModels: { services: { deepseek: { apiKey: 'test-key', baseUrl: model?.url ?? 'https://api.deepseek.com/anthropic' } } } } : {};
	await writeFile(settingsFile, JSON.stringify({ ...panelModels, ...settings }));
	const store = new ChatStore(join(folder, 'chats'));
	for (const each of records) await store.save(each);
	const conversations = new AgentSessions({ binFolder: join(folder, 'none'), env: process.env, store });
	const library = new ChatLibrary({ file: join(folder, 'chats', 'library.json'), now: () => NOW });
	const filing = new ChatFiling({ settingsFile, file: join(folder, 'chats', 'chat-filing.json'), library, conversations, articleTitle: async (slug) => (slug === 'hf' ? 'Hartree–Fock 从头推' : null), localOnly, now: () => NOW, pause });
	t.after(async () => {
		filing.stop();
		conversations.closeAll();
		await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
	});
	return { folder, settingsFile, store, conversations, library, filing };
}

const titleOf = async (conversations, id) => (await conversations.list()).find((entry) => entry.id === id);

test('an answered turn gets an AI title immediately and leaves the folder unchanged', async (t) => {
	const model = await fakeModel(t, () => ({ title: 'SCF 收敛排查', newFolder: { name: 'HF' } }));
	const id = 'chat-20261120-100000';
	const { conversations, filing, library, store } = await setUp(t, {
		model, records: [record(id, { asks: ['为什么算不出来？'], answer: 'SCF 振荡，可以试试 DIIS。' })],
	});
	const session = await conversations.find(id);
	const turn = [{ ...session.items[0], context: { article: 'Hartree–Fock 推导' } }, ...session.items.slice(1)];
	const [first, second] = await Promise.all([filing.titleAfterTurn(session, turn), filing.titleAfterTurn(session, turn)]);
	assert.deepEqual(first, { id, title: 'SCF 收敛排查' });
	assert.equal(second, null);
	assert.equal(model.asked.length, 1);
	assert.match(model.asked[0].content, /Hartree–Fock 推导/u);
	assert.match(model.asked[0].content, /SCF 振荡/u);
	assert.equal((await titleOf(conversations, id)).titledBy, 'ai');
	assert.equal((await store.read(id)).title, 'SCF 收敛排查');
	assert.equal((await library.shown()).folders.length, 0);
});

test('when automatic selection has no API, the Agent that answered can name the conversation', async (t) => {
	const id = 'chat-20261120-100000';
	const { conversations, filing } = await setUp(t, { key: false, localOnly: false, records: [record(id)] });
	const asks = [];
	t.after(useCheapAgent(async (agent, request) => {
		asks.push([agent, request.model, request.prompt]);
		return '{"title":"笔记内容审阅"}';
	}));
	const session = await conversations.find(id);
	const turn = [{ ...session.items[0], turn: { agent: { id: 'deepseek-harness' }, model: { value: 'flash' } } }, ...session.items.slice(1)];
	assert.deepEqual(await filing.titleAfterTurn(session, turn), { id, title: '笔记内容审阅' });
	assert.deepEqual(asks.map(([agent, model]) => [agent, model]), [['deepseek-harness', 'flash']]);
	assert.match(asks[0][2], /看看这篇文章/u);
});

test('a manual rename during title generation wins and turning automatic titles off skips the model', async (t) => {
	let modelCalled;
	const called = new Promise((resolve) => { modelCalled = resolve; });
	let provideTitle;
	const pending = new Promise((resolve) => { provideTitle = resolve; });
	let calls = 0;
	const unset = useCheapAgent(async () => {
		calls += 1;
		modelCalled();
		return pending;
	});
	t.after(() => { provideTitle('{}'); unset(); });
	const id = 'chat-20261120-100000';
	const another = 'chat-20261120-110000';
	const { conversations, filing } = await setUp(t, {
		key: false, settings: { cheapModel: { use: 'agent', agent: 'pi' } }, records: [record(id), record(another)],
	});
	const session = await conversations.find(id);
	const naming = filing.titleAfterTurn(session, session.items);
	await called;
	await conversations.rename(id, '我的标题');
	provideTitle('{"title":"模型标题"}');
	assert.equal(await naming, null);
	assert.equal((await titleOf(conversations, id)).title, '我的标题');

	await filing.set({ title: false });
	const other = await conversations.find(another);
	assert.equal(await filing.titleAfterTurn(other, other.items), null);
	assert.equal(calls, 1);
});

test('a settled conversation titled (the article a strong hint) and filed into the folder that fits', async (t) => {
	let hf = null;
	const model = await fakeModel(t, () => ({ title: '「HF 推导：SCF 收敛问题」', folder: hf.id, why: '在推 HF' }));
	const { conversations, library, filing } = await setUp(t, { model, records: [record('chat-20261120-100000', { slug: 'hf', asks: ['看看这篇文章', 'SCF 为什么不收敛'], answer: '试试 DIIS。' })] });
	hf = await library.addFolder({ name: 'HF 推导' });
	const session = await conversations.find('chat-20261120-100000');

	const done = await filing.settled(session);
	assert.deepEqual(done, { titled: true, filed: true, suggested: false, made: false, asked: true });
	assert.equal(model.asked.length, 1);
	assert.match(model.asked[0].content, /《Hartree–Fock 从头推》/u);
	assert.match(model.asked[0].content, /SCF 为什么不收敛/u);
	assert.match(model.asked[0].content, new RegExp(`${hf.id}：HF 推导`, 'u'));
	assert.match(model.asked[0].content, /试试 DIIS/u);
	const listed = await titleOf(conversations, 'chat-20261120-100000');
	assert.equal(listed.title, 'HF 推导：SCF 收敛问题');
	assert.equal(listed.titledBy, 'ai');
	const placed = await library.placed('chat-20261120-100000');
	assert.equal(placed.folder, hf.id);
	assert.equal(placed.by, 'ai');
	assert.deepEqual(placed.was, { folder: null, archived: false });
	assert.equal(placed.tidied, NOW);

	// Settled again: titled and filed already, not asked.
	assert.equal((await filing.settled(session)).asked, false);
	assert.equal(model.asked.length, 1);
	// The agent's own title no longer put over the AI's; the author may still rename it, and theirs is kept.
	await conversations.rename('chat-20261120-100000', '我自己的名字');
	assert.deepEqual(await titleOf(conversations, 'chat-20261120-100000').then((entry) => [entry.title, entry.titledBy]), ['我自己的名字', 'you']);
	assert.equal(await conversations.rename('chat-20261120-100000', 'AI 的', { by: 'ai' }), null);
	assert.equal((await titleOf(conversations, 'chat-20261120-100000')).title, '我自己的名字');
});

test('an author-named conversation keeps its name; one the author placed is never moved', async (t) => {
	const model = await fakeModel(t, () => ({ title: 'AI 起的名字', folder: null, newFolder: { name: '杂项', parent: null }, why: '…' }));
	const { conversations, library, filing } = await setUp(t, { model, records: [record('chat-20261120-100000', { title: '作者的名字', named: true }), record('chat-20261120-110000')] });
	const mine = await library.addFolder({ name: '我的' });
	await library.place(['chat-20261120-110000'], { folder: mine.id }, { by: 'you' });

	// Named and placed by the author: nothing wanted, nothing asked.
	await conversations.rename('chat-20261120-110000', '也是作者的');
	assert.equal((await filing.settled(await conversations.find('chat-20261120-110000'))).asked, false);
	assert.equal(model.asked.length, 0);

	// Named only: filed, not retitled.
	const done = await filing.settled(await conversations.find('chat-20261120-100000'));
	assert.equal(done.titled, false);
	assert.equal(done.made, true);
	assert.match(model.asked[0].content, /要做：归类/u);
	assert.doesNotMatch(model.asked[0].content, /起标题/u);
	assert.equal((await titleOf(conversations, 'chat-20261120-100000')).title, '作者的名字');
	assert.equal((await library.placed('chat-20261120-110000')).folder, mine.id);
});

test('a new folder made when none fits (under a parent, a duplicate name taken as that folder); at most a few a day', async (t) => {
	let answer = null;
	const model = await fakeModel(t, () => answer);
	const ids = Array.from({ length: 9 }, (_, n) => `chat-20261120-1000${String(n).padStart(2, '0')}`);
	const { library, filing, conversations } = await setUp(t, { model, records: ids.map((id) => record(id)) });
	const work = await library.addFolder({ name: '课题' });
	const find = (id) => conversations.find(id);

	answer = { folder: null, newFolder: { name: '溶剂化', parent: work.id }, why: '新方向' };
	assert.equal((await filing.settled(await find(ids[0]))).made, true);
	const { folders } = await library.shown();
	const made = folders.find((folder) => folder.name === '溶剂化');
	assert.equal(made.parent, work.id);
	assert.equal((await library.placed(ids[0])).folder, made.id);

	// The same name beside it again: that folder, none made.
	answer = { folder: null, newFolder: { name: ' 溶剂化 ', parent: work.id }, why: '同类' };
	const again = await filing.settled(await find(ids[1]));
	assert.deepEqual([again.filed, again.made], [true, false]);
	assert.equal((await library.placed(ids[1])).folder, made.id);
	assert.equal((await library.shown()).folders.length, 2);

	// Six new ones a day: the seventh not made, the model told so.
	for (let n = 2; n < 9; n += 1) {
		answer = { folder: null, newFolder: { name: `方向 ${n}`, parent: null }, why: '新' };
		await filing.settled(await find(ids[n]));
	}
	assert.equal((await library.shown()).folders.length, 2 + 5);
	assert.match(model.asked.at(-1).content, /今天不能再新建文件夹了/u);
	assert.equal((await library.placed(ids[8])).folder, undefined);
	assert.equal((await library.placed(ids[8])).tidied, NOW);
});

test('answers that do not hold are left: a folder not there, a parent not there, an archived folder, a title too long, not JSON', async (t) => {
	let answer = null;
	const model = await fakeModel(t, () => answer);
	const { library, filing, conversations } = await setUp(t, { model, records: [record('chat-20261120-100000')] });
	const old = await library.addFolder({ name: '旧的' });
	await library.changeFolder(old.id, { archived: true });
	const session = await conversations.find('chat-20261120-100000');
	for (const wrong of [
		{ title: '这是一个远远超过二十个字的标题，没有人愿意在左栏里看这么长的东西', folder: 'f-nothere', why: '…' },
		{ title: '两行\n标题', folder: old.id, why: '…' },
		{ newFolder: { name: '下面', parent: 'f-nothere' }, why: '…' },
		{ newFolder: { name: '旧的', parent: null }, why: '…' },
		{ newFolder: { name: 'a/b', parent: null }, why: '…' },
		'不是 JSON',
	]) {
		answer = wrong;
		const done = await filing.settled(session);
		assert.deepEqual([done.asked, done.titled, done.filed, done.made], [true, false, false, false], JSON.stringify(wrong));
	}
	assert.equal((await library.shown()).folders.length, 1);
	assert.equal((await titleOf(conversations, 'chat-20261120-100000')).titledBy, undefined);

	assert.equal(cleanTitle('“苯加氢过渡态搜索。”'), '苯加氢过渡态搜索');
	assert.equal(cleanTitle(''), null);
	assert.deepEqual(placeOf({ folder: old.id }, [{ ...old, archived: true }]), null);
});

test('先问我: a suggestion kept beside the place, 放进 makes and places it (the author’s), 不用 takes it out for good', async (t) => {
	let answer = null;
	const model = await fakeModel(t, () => answer);
	const { library, filing, conversations } = await setUp(t, { model, settings: { chatTidy: { mode: 'ask' } }, records: [record('chat-20261120-100000'), record('chat-20261120-110000'), record('chat-20261120-120000')] });
	const papers = await library.addFolder({ name: '论文' });

	answer = { title: '论文引言改写', folder: papers.id, why: '在改引言' };
	const done = await filing.settled(await conversations.find('chat-20261120-100000'));
	assert.deepEqual([done.titled, done.filed, done.suggested], [true, false, true]);
	let placed = await library.placed('chat-20261120-100000');
	assert.equal(placed.folder, undefined);
	assert.deepEqual(placed.suggest, { folder: papers.id, why: '在改引言', at: NOW });
	// Shown with the library, for the sidebar.
	assert.deepEqual((await library.shown()).chats['chat-20261120-100000'].suggest.folder, papers.id);
	placed = await filing.accept('chat-20261120-100000');
	assert.deepEqual([placed.folder, placed.by, placed.suggest], [papers.id, 'you', undefined]);

	answer = { folder: null, newFolder: { name: '组会', parent: null }, why: '组会准备' };
	await filing.settled(await conversations.find('chat-20261120-110000'));
	assert.deepEqual((await library.placed('chat-20261120-110000')).suggest.newFolder, { name: '组会', parent: null });
	// Nothing made until the author says so.
	assert.equal((await library.shown()).folders.length, 1);
	placed = await filing.accept('chat-20261120-110000');
	const meeting = (await library.shown()).folders.find((folder) => folder.name === '组会');
	assert.equal(placed.folder, meeting.id);

	answer = { title: '随便问问', folder: papers.id, why: '…' };
	await filing.settled(await conversations.find('chat-20261120-120000'));
	await filing.dismiss('chat-20261120-120000');
	placed = await library.placed('chat-20261120-120000');
	assert.deepEqual([placed.suggest, placed.declined, placed.folder], [undefined, true, undefined]);
	const asked = model.asked.length;
	assert.equal((await filing.settled(await conversations.find('chat-20261120-120000'))).asked, false);
	assert.equal(model.asked.length, asked);
	await assert.rejects(filing.dismiss('chat-20261120-120000'), { statusCode: 404 });
	await assert.rejects(filing.accept('chat-20261120-120000'), { statusCode: 404 });

	// A suggestion waiting, the author placing it themselves: it no longer waits.
	await library.note('chat-20261120-120000', { suggest: { folder: papers.id, why: '…', at: NOW } });
	await library.place(['chat-20261120-120000'], { folder: meeting.id });
	assert.equal((await library.placed('chat-20261120-120000')).suggest, undefined);
});

test('30 days not spoken in: archived by the AI (undone in a click), but pinned, in a pinned folder, or the author’s', async (t) => {
	const { library, filing, settingsFile } = await setUp(t, {
		records: [
			record('chat-20261001-100000', { ago: 40 * DAY }),
			record('chat-20261001-110000', { ago: 40 * DAY }),
			record('chat-20261001-120000', { ago: 40 * DAY }),
			record('chat-20261001-130000', { ago: 40 * DAY }),
			record('chat-20261101-100000', { ago: 10 * DAY }),
		],
	});
	const kept = await library.addFolder({ name: '常用' });
	const inner = await library.addFolder({ name: '里面', parent: kept.id });
	await library.changeFolder(kept.id, { pinned: true });
	await library.place(['chat-20261001-110000'], { pinned: true });
	await library.place(['chat-20261001-120000'], { folder: inner.id }, { by: 'ai' });
	const mine = await library.addFolder({ name: '我的' });
	await library.place(['chat-20261001-130000'], { folder: mine.id }, { by: 'you' });

	assert.deepEqual(await filing.archiveOld(), ['chat-20261001-100000']);
	const placed = await library.placed('chat-20261001-100000');
	assert.deepEqual([placed.archived, placed.by], [true, 'ai']);
	// Once a day.
	assert.deepEqual(await filing.archiveOld(), []);
	// Undone: the author's from then on, not archived again.
	await library.undoAi('chat-20261001-100000');
	assert.deepEqual(await filing.archiveOld({ force: true }), []);
	// Turned off: none.
	await writeFile(settingsFile, JSON.stringify({ chatTidy: { archive: false } }));
	await library.place(['chat-20261001-110000'], { pinned: false });
	assert.deepEqual(await filing.archiveOld({ force: true }), []);
});

test('现在整理: each not gone over, one at a time, progress counted; stopped and begun again, it goes on; failures give up', async (t) => {
	let n = 0;
	let failing = false;
	const model = await fakeModel(t, () => (failing ? 500 : { title: `整理过的第 ${(n += 1)} 个`, folder: null, newFolder: { name: '都在这', parent: null }, why: '…' }));
	const ids = Array.from({ length: 5 }, (_, at) => `chat-20261120-1000${String(at).padStart(2, '0')}`);
	const { library, filing, conversations } = await setUp(t, { model, records: [...ids.map((id) => record(id)), record('chat-20261120-110000', { title: '作者的', named: true })] });
	await library.place(['chat-20261120-110000'], { folder: (await library.addFolder({ name: '我的' })).id });

	const begun = await filing.begin();
	assert.equal(begun.running, true);
	// Asked again while it goes on: the same run.
	assert.equal((await filing.begin()).running, true);
	filing.stopRun();
	await filing.settledRun();
	let shown = await filing.shown();
	assert.equal(shown.running, false);
	assert.equal(shown.run.state, 'stopped');
	assert.equal(shown.run.total, 5);
	assert.ok(shown.run.done < 5);
	const first = shown.run.done;

	await filing.begin();
	await filing.settledRun();
	shown = await filing.shown();
	assert.deepEqual([shown.run.state, shown.run.total, shown.run.done], ['done', 5 - first, 5 - first]);
	assert.equal(model.asked.length, 5);
	// Each asked with what is read of it capped.
	assert.ok(model.asked.every((asked) => asked.content.length < 6000));
	const listed = await conversations.list();
	assert.ok(ids.every((id) => listed.find((entry) => entry.id === id).titledBy === 'ai'));
	const folder = (await library.shown()).folders.find((each) => each.name === '都在这');
	for (const id of ids) assert.equal((await library.placed(id)).folder, folder.id);

	// Nothing left: none asked.
	await filing.begin();
	await filing.settledRun();
	assert.equal((await filing.shown()).run.total, 0);
	assert.equal(model.asked.length, 5);

	// The model failing: given up after three in a row, the error kept.
	const more = Array.from({ length: 5 }, (_, at) => `chat-20261121-1000${String(at).padStart(2, '0')}`);
	for (const id of more) await conversations.store.save(record(id));
	failing = true;
	await filing.begin();
	await filing.settledRun();
	shown = await filing.shown();
	assert.deepEqual([shown.run.state, shown.run.failed], ['failed', 3]);
	assert.match(shown.run.error, /500/u);
	assert.match(shown.lastError.text, /500/u);
	// Kept beside the conversations.
	assert.equal(JSON.parse(await readFile(filing.file, 'utf8')).lastRun.state, 'failed');
});

test('no key, a key at another service on the test server, or long titles off: nothing asked', async (t) => {
	const model = await fakeModel(t, () => ({ title: '不该问', folder: null, why: '' }));
	const none = await setUp(t, { model, key: false, records: [record('chat-20261120-100000')] });
	assert.equal((await none.filing.shown()).model, null);
	assert.equal((await none.filing.shown()).why, 'no-key');
	assert.equal((await none.filing.settled(await none.conversations.find('chat-20261120-100000'))).asked, false);
	await assert.rejects(none.filing.begin(), { statusCode: 409 });

	// The test server's: a key at DeepSeek itself never tried.
	const real = await setUp(t, { records: [record('chat-20261120-100000')] });
	assert.equal((await real.filing.shown()).why, 'not-local');
	assert.equal((await real.filing.settled(await real.conversations.find('chat-20261120-100000'))).asked, false);

	// Both off: nothing wanted.
	const off = await setUp(t, { model, settings: { chatTidy: { title: false, file: false } }, records: [record('chat-20261120-100000')] });
	assert.equal((await off.filing.settled(await off.conversations.find('chat-20261120-100000'))).asked, false);
	assert.equal(model.asked.length, 0);
	const shown = await off.filing.set({ title: true, mode: 'ask' });
	assert.deepEqual([shown.title, shown.file, shown.mode, shown.archive, shown.model?.service], [true, false, 'ask', true, 'DeepSeek']);
	await assert.rejects(off.filing.set({ mode: 'sometimes' }), { statusCode: 400 });
});
