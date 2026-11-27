import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { AgentMemory } from '../ai/agent-memory.mjs';
import { arxivEntries, arxivQuery, fairly, InterestFinder, picksOf, topicsOf, xmlText } from './interest-finder.mjs';
import { Notifier } from './notifier.mjs';

/** 2026-11-22 09:00 on this machine's clock. */
const MORNING = new Date(2026, 10, 22, 9, 0).getTime();
const DAY = 24 * 60 * 60_000;

/** An arXiv answer (Atom) of `papers`: each its number, title, abstract, the day it came out. */
function atom(papers) {
	const entries = papers.map(
		(paper) => `<entry>
    <id>http://arxiv.org/abs/${paper.number}v2</id>
    <updated>${paper.published}</updated>
    <published>${paper.published}</published>
    <title>${paper.title}</title>
    <summary>  ${paper.abstract}
    </summary>
    <author><name>A. Author</name></author>
    <author><name>B. Author</name></author>
    <link href="http://arxiv.org/abs/${paper.number}v2" rel="alternate" type="text/html"/>
    <link title="pdf" href="http://arxiv.org/pdf/${paper.number}v2" rel="related" type="application/pdf"/>
  </entry>`,
	);
	return `<?xml version="1.0" encoding="UTF-8"?>\n<feed xmlns="http://www.w3.org/2005/Atom">\n  <title type="html">ArXiv Query</title>\n  ${entries.join('\n  ')}\n</feed>\n`;
}

const recent = new Date(MORNING - 2 * DAY).toISOString().replace(/\.\d+Z$/u, 'Z');
const PAPERS = Array.from({ length: 8 }, (_, index) => ({ number: `2611.0${1000 + index}`, title: `Paper ${index + 1} on transition states`, abstract: `Abstract ${index + 1}: machine learning potentials &amp; barriers.`, published: recent }));

/** arXiv's stand-in: `papers` for every query; the queries asked kept. */
async function fakeArxiv(t, papers = PAPERS) {
	const asked = [];
	const server = createServer((request, response) => {
		asked.push(new URL(request.url, 'http://x').searchParams.get('search_query'));
		response.writeHead(200, { 'content-type': 'application/atom+xml' });
		response.end(atom(papers));
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => new Promise((resolve) => (server.close(resolve), server.closeAllConnections())));
	return { url: `http://127.0.0.1:${server.address().port}/api/query`, asked };
}

/** DeepSeek's stand-in: the topics it is asked for, then `picks`; what it is asked kept. */
async function fakeModel(t, { topics = [{ name: '过渡态搜索', query: '"transition state" search' }], own = [], picks = [] } = {}) {
	const asked = [];
	const server = createServer((request, response) => {
		let body = '';
		request.on('data', (chunk) => (body += chunk));
		request.on('end', () => {
			const parsed = JSON.parse(body);
			asked.push(parsed);
			const answer = parsed.system.includes('"picks"') ? { picks } : { topics, own };
			response.writeHead(200, { 'content-type': 'application/json' });
			response.end(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(answer) }] }));
		});
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => new Promise((resolve) => (server.close(resolve), server.closeAllConnections())));
	return { url: `http://127.0.0.1:${server.address().port}`, asked };
}

const deepseek = (url) => ({ panelModels: { provider: 'claude-account', services: { deepseek: { apiKey: 'test-key', baseUrl: url } } } });

async function setUp(t, { settings = {}, arxivUrl, localOnly = false, fetch: fetchImpl } = {}) {
	const root = await mkdtemp(join(tmpdir(), 'interest-finder-'));
	const settingsFile = join(root, '.retainnote-settings.json');
	const blogRoot = join(root, 'blog');
	const chatsRoot = join(root, 'chats');
	await writeFile(settingsFile, JSON.stringify({ notify: { always: true }, interestFinder: { on: true }, ...settings }));
	await mkdir(join(root, 'memory'), { recursive: true });
	await writeFile(join(root, 'memory', 'MEMORY.md'), '# 记忆\n\n- 2026-11-01 项目：用机器学习势找过渡态\n');
	await mkdir(join(blogRoot, 'ts-note'), { recursive: true });
	await writeFile(join(blogRoot, 'ts-note', 'index.md'), '---\ntitle: 过渡态笔记\npubDate: 2026-11-20\ntags: [过渡态, xtb]\n---\n\n正文\n');
	const memory = new AgentMemory({ folder: join(root, 'memory') });
	const notices = [];
	const notifier = new Notifier({ settingsFile, now: () => MORNING });
	notifier.addChannel({ name: 'test', ready: () => true, send: async (notice) => void notices.push(notice) });
	const slept = [];
	const finder = new InterestFinder({ settingsFile, chatsRoot, blogRoot, memory, notifier, localOnly, ...(arxivUrl ? { arxivUrl } : {}), ...(fetchImpl ? { fetch: fetchImpl } : {}), sleep: async (ms) => void slept.push(ms), now: () => MORNING });
	t.after(async () => {
		memory.stop();
		finder.stop();
		notifier.stop();
		await rm(root, { recursive: true, force: true });
	});
	return { finder, notices, chatsRoot, slept, settingsFile };
}

test('arXiv’s Atom read: ids without the version, entities and CDATA, white space; its error entries left out', () => {
	const xml = `${atom([{ number: '2611.01234', title: 'Fe &amp; Co: <![CDATA[a <b> test]]>', abstract: 'Line one\n  line two &#x3b1;', published: '2026-11-20T10:00:00Z' }])}<entry><id>http://arxiv.org/api/errors#incorrect_id_format</id><title>Error</title><summary>bad</summary></entry>`;
	const [paper, ...rest] = arxivEntries(xml);
	assert.equal(rest.length, 0);
	assert.deepEqual(paper, { id: 'arxiv:2611.01234', title: 'Fe & Co: a <b> test', abstract: 'Line one line two α', authors: ['A. Author', 'B. Author'], published: Date.parse('2026-11-20T10:00:00Z'), url: 'http://arxiv.org/abs/2611.01234v2', source: 'arxiv' });
	assert.equal(xmlText('a &lt;b&gt; &quot;c&quot; &#39;d&#39;'), 'a <b> "c" \'d\'');
	assert.equal(arxivEntries('<feed></feed>').length, 0);
});

test('words to search arXiv by: phrases kept, all of them, four at most', () => {
	assert.equal(arxivQuery('"machine learning potential" xtb'), 'all:"machine learning potential" AND all:xtb');
	assert.equal(arxivQuery('a OR b c d e f'), 'all:a AND all:b AND all:c AND all:d');
	assert.equal(arxivQuery(''), '');
});

test('topics: none of the author’s nor those they took out; their own searched by the words given', () => {
	const answer = JSON.stringify({
		topics: [
			{ name: '过渡态搜索', query: '"transition state"' },
			{ name: '自由能', query: 'free energy' },
			{ name: '过渡态 搜索', query: 'again' },
			{ name: '没有词', query: '' },
		],
		own: [{ name: '溶剂化', query: 'solvation model' }],
	});
	assert.deepEqual(topicsOf(answer, { own: ['溶剂化', 'CREST', '没给词的'], removed: ['自由能'] }), {
		made: [{ name: '过渡态搜索', query: '"transition state"' }],
		own: [
			{ name: '溶剂化', query: 'solvation model' },
			{ name: 'CREST', query: 'CREST' },
		],
	});
	assert.deepEqual(topicsOf('not json'), { made: [], own: [] });
});

test('picks that hold: a candidate given, a topic given word for word, a reason; five at most', () => {
	const candidates = Array.from({ length: 8 }, (_, index) => ({ id: `arxiv:${index}`, title: `P${index}` }));
	const topics = [{ name: '过渡态搜索', query: 'x' }];
	const picks = [
		{ n: 1, topic: '过渡态搜索', why: '讲过渡态' },
		{ n: 1, topic: '过渡态搜索', why: '又一次' },
		{ n: 9, topic: '过渡态搜索', why: '没有这篇' },
		{ n: 2, topic: '编的方向', why: '方向不在' },
		{ n: 3, topic: '过渡态搜索', why: '' },
		...[4, 5, 6, 7, 8].map((n) => ({ n, topic: '过渡态 搜索！', why: `第 ${n} 篇` })),
	];
	const kept = picksOf(JSON.stringify({ picks }), candidates, topics);
	assert.deepEqual(kept.map((pick) => pick.id), ['arxiv:0', 'arxiv:3', 'arxiv:4', 'arxiv:5', 'arxiv:6']);
	assert.equal(kept[1].topic, '过渡态搜索');
});

test('candidates fairly from each topic, none twice', () => {
	assert.deepEqual(fairly([[{ id: 'a' }, { id: 'b' }, { id: 'c' }], [{ id: 'a' }, { id: 'x' }]], 3).map((each) => each.id), ['a', 'b', 'x']);
});

test('a run: topics of the memory and notes, arXiv asked with a pause between, the model’s picks kept and sent; seen ones not again', async (t) => {
	const arxiv = await fakeArxiv(t);
	const model = await fakeModel(t, {
		topics: [
			{ name: '过渡态搜索', query: '"transition state" search' },
			{ name: '机器学习势', query: '"machine learning potential"' },
		],
		picks: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ n, topic: '过渡态搜索', why: `和你的过渡态项目有关 ${n}` })),
	});
	const { finder, notices, chatsRoot, slept } = await setUp(t, { settings: deepseek(model.url), arxivUrl: arxiv.url });
	const run = await finder.tick();
	assert.equal(run.status, 'found', run.error);
	assert.equal(run.picked, 5);
	assert.deepEqual(arxiv.asked, ['all:"transition state" AND all:search', 'all:"machine learning potential"']);
	assert.deepEqual(slept, [3000]);
	// What the topics were made of.
	const first = model.asked[0].messages[0].content;
	assert.match(first, /用机器学习势找过渡态/u);
	assert.match(first, /- 过渡态笔记（过渡态、xtb）/u);
	// The candidates, each once (both topics found the same eight).
	const second = model.asked[1].messages[0].content;
	assert.equal(second.match(/<candidate /gu).length, 8);
	assert.match(second, /machine learning potentials & barriers/u);

	assert.equal(notices.length, 1);
	assert.equal(notices[0].kind, 'found');
	assert.equal(notices[0].key, 'found:2026-11-22');
	assert.equal(notices[0].title, '找到 5 篇你可能感兴趣的');
	assert.match(notices[0].body, /^1\. \*\*\[Paper 1 on transition states\]\(http:\/\/arxiv\.org\/abs\/2611\.01000v2\)\*\*\n {3}A\. Author, B\. Author · 2026-11-20 · arXiv\n {3}为什么和你有关（过渡态搜索）：和你的过渡态项目有关 1/u);
	assert.equal(notices[0].body.match(/^\d\. /gmu).length, 5);
	const kept = await readFile(join(chatsRoot, 'found', '2026-11-22.md'), 'utf8');
	assert.match(kept, /^# 可能感兴趣的 2026-11-22\n\n1\. /u);
	const shown = await finder.shown();
	assert.deepEqual(shown.made.map((topic) => topic.name), ['过渡态搜索', '机器学习势']);
	assert.equal(shown.latest.date, '2026-11-22');

	// Again: the same eight, all seen: the model not asked to pick, nothing sent.
	const again = await finder.run();
	assert.equal(again.status, 'nothing-new');
	assert.equal(model.asked.filter((asked) => asked.system.includes('"picks"')).length, 1);
	assert.equal(notices.length, 1);
});

test('none truly near: nothing kept, nothing sent (but seen)', async (t) => {
	const arxiv = await fakeArxiv(t);
	const model = await fakeModel(t, { picks: [] });
	const { finder, notices, chatsRoot } = await setUp(t, { settings: deepseek(model.url), arxivUrl: arxiv.url });
	const run = await finder.run();
	assert.equal(run.status, 'nothing-found');
	assert.deepEqual(notices, []);
	await assert.rejects(readFile(join(chatsRoot, 'found', '2026-11-22.md'), 'utf8'));
	assert.equal((await finder.run()).status, 'nothing-new');
});

test('old papers are not new; the author’s own topics searched; those taken out not', async (t) => {
	const arxiv = await fakeArxiv(t, [{ number: '2001.00001', title: 'Old', abstract: 'old', published: '2020-01-01T00:00:00Z' }]);
	const model = await fakeModel(t, { topics: [{ name: '过渡态搜索', query: 'ts' }, { name: '自由能', query: 'free energy' }], own: [{ name: '溶剂化', query: 'solvation' }] });
	const { finder } = await setUp(t, { settings: { ...deepseek(model.url), interestFinder: { on: true, topics: ['溶剂化'], removed: ['自由能'] } }, arxivUrl: arxiv.url });
	assert.equal((await finder.run()).status, 'nothing-new');
	assert.deepEqual(arxiv.asked, ['all:solvation', 'all:ts']);
	const shown = await finder.shown();
	assert.deepEqual(shown.made.map((topic) => topic.name), ['过渡态搜索']);
	assert.deepEqual(shown.topics, ['溶剂化']);
});

test('a test server asks only stand-ins of this machine: no arXiv out there, no model out there', async (t) => {
	const reached = [];
	const fetchImpl = async (url, options) => {
		reached.push(String(url));
		return globalThis.fetch(url, options);
	};
	const model = await fakeModel(t);
	const { finder } = await setUp(t, { settings: deepseek(model.url), localOnly: true, fetch: fetchImpl });
	const run = await finder.run();
	assert.equal(run.status, 'failed');
	assert.match(run.error, /本机的 arXiv 替身/u);
	assert.ok(reached.every((url) => url.startsWith('http://127.0.0.1:')), reached.join('\n'));

	const arxiv = await fakeArxiv(t);
	await writeFile(finder.settingsFile, JSON.stringify({ ...deepseek(model.url), interestFinder: { on: true, arxivUrl: arxiv.url } }));
	assert.equal((await finder.run()).status, 'nothing-found');
	assert.equal(arxiv.asked.length, 1);

	const remote = await setUp(t, { settings: deepseek('https://api.deepseek.invalid/anthropic'), localOnly: true });
	assert.equal(await remote.finder.tick(), null);
	await assert.rejects(remote.finder.run(), { statusCode: 400 });
});

test('off by default, no key: nothing; settings checked', async (t) => {
	const { finder } = await setUp(t, { settings: { interestFinder: {} } });
	const shown = await finder.shown();
	assert.equal(shown.on, false);
	assert.equal(shown.model, null);
	assert.deepEqual(shown.sources, { arxiv: true, web: false });
	assert.equal(await finder.tick(), null);
	const set = await finder.set({ on: true, every: 'week', weekday: 3, at: '9:30', topics: ['溶剂化', ' 溶剂化 ', 'CREST'], sources: { web: true } });
	assert.deepEqual([set.on, set.every, set.weekday, set.at, set.topics, set.sources], [true, 'week', 3, '09:30', ['溶剂化', 'CREST'], { arxiv: true, web: true }]);
	assert.equal(await finder.tick(), null, 'still no key');
	await assert.rejects(finder.set({ every: 'month' }), { statusCode: 400 });
	await assert.rejects(finder.set({ topics: ['x'.repeat(41)] }), { statusCode: 400 });
});

test('the web too when turned on: its pages candidates beside the papers', async (t) => {
	const arxiv = await fakeArxiv(t, []);
	const model = await fakeModel(t, { picks: [{ n: 1, topic: '过渡态搜索', why: '一个过渡态的工具' }] });
	const { finder, notices } = await setUp(t, { settings: { ...deepseek(model.url), interestFinder: { on: true, sources: { web: true } } }, arxivUrl: arxiv.url });
	const searched = [];
	finder.search = async ({ query }) => {
		searched.push(query);
		return { results: [{ title: 'A TS tool', url: 'https://example.org/ts', snippet: 'finds transition states' }] };
	};
	const run = await finder.run();
	assert.equal(run.status, 'found', run.error);
	assert.deepEqual(searched, ['transition state search']);
	assert.match(notices[0].body, /\[A TS tool\]\(https:\/\/example\.org\/ts\)\*\*\n {3}网页/u);
});
