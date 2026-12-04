import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { DriveText } from '../drive/drive-text.mjs';
import { EmbeddingSettings } from './embedding-settings.mjs';
import { FakeEmbeddings } from './fake-embeddings.mjs';
import { SemanticIndex, semanticIndexFile } from './semantic-index.mjs';

// 按意思搜 on a notes folder of its own, with a stand-in embeddings service over HTTP (fake-embeddings.mjs): indexed,
// searched, edited, and only what changed asked for again.

const page = (title, body) => `---\ntitle: ${JSON.stringify(title)}\ndraft: true\n---\n\n${body}`;

const TS_PAGE = page('过渡态搜索', [
	'## 初猜结构',
	'',
	'先用 xtb 扫描反应坐标，取能量最高点作为过渡态的初猜。',
	'',
	'```xyz 初猜',
	'3',
	'',
	'O 0 0 0',
	'H 0 0 1',
	'H 0 1 0',
	'```',
	'',
	'## 频率验证',
	'',
	'过渡态应当只有一个虚频，虚频的振动方向对应反应坐标。',
].join('\n'));
const BASIS_PAGE = page('基组的选择', '## 极化函数\n\n计算阴离子要加弥散函数，比如 aug-cc-pVDZ。\n\n## 收敛\n\n基组越大能量越低，但计算量增长很快。');

function notesFolder(t) {
	const root = mkdtempSync(join(tmpdir(), 'semantic-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const blog = join(root, 'blog');
	const chats = join(root, 'chats');
	const drive = join(root, 'drive');
	for (const [slug, text] of [['ts-search', TS_PAGE], ['basis', BASIS_PAGE]]) {
		mkdirSync(join(blog, slug), { recursive: true });
		writeFileSync(join(blog, slug, 'index.md'), text);
	}
	mkdirSync(join(chats, 'chat-20261101-101010'), { recursive: true });
	writeFileSync(join(chats, 'chat-20261101-101010', 'index.md'), page('问溶剂模型', '```ask\nSMD 和 PCM 溶剂模型有什么区别？\n```\n\nSMD 在 PCM 的基础上加了非静电项，溶剂化自由能更准。'));
	mkdirSync(join(drive, '文献'), { recursive: true });
	writeFileSync(join(drive, '文献', '分子动力学.txt'), '# 这一行不是标题\n分子动力学模拟用牛顿方程推进原子的运动。\n\n恒温器控制体系的温度。');
	return { root, blog, chats, drive };
}

async function setUp(t, { configured = true } = {}) {
	const folder = notesFolder(t);
	const service = await new FakeEmbeddings().start();
	t.after(() => service.stop());
	const settingsFile = join(folder.root, '.retainnote-settings.json');
	const settings = new EmbeddingSettings(settingsFile);
	if (configured) await settings.set({ baseUrl: service.baseUrl, model: 'fake-bge' });
	const driveText = new DriveText({ root: async () => folder.drive }, { pdftotext: null });
	await driveText.refresh();
	const index = new SemanticIndex({ file: semanticIndexFile(folder.root), settings, blogRoot: folder.blog, chatsRoot: folder.chats, driveText, delay: 20 });
	t.after(() => index.close());
	return { ...folder, service, settings, index };
}

test('indexed, searched by meaning; each hit says where it is: a page and its heading, a drive file, a conversation', async (t) => {
	const { index, service } = await setUp(t);
	const heard = [];
	index.subscribe((progress) => heard.push({ ...progress }));
	await index.refresh();
	const described = await index.describe();
	assert.equal(described.configured, true);
	assert.equal(described.state, 'idle');
	assert.equal(described.sources, 4, 'two pages, a conversation, a drive file');
	assert.equal(service.inputs.length, described.chunks, 'each passage asked for once');
	assert.deepEqual(new Set(service.models), new Set(['fake-bge']));
	assert.ok(heard.some((progress) => progress.state === 'indexing' && progress.total === 4), 'how far it got, told');
	assert.equal(heard.at(-1).state, 'idle');
	// A structure is one line to the model, its coordinates not; the title and headings go first.
	const given = service.inputs.find((input) => input.includes('虚频'));
	assert.match(given, /^过渡态搜索 > ## 频率验证\n\n/u);
	assert.ok(service.inputs.some((input) => input.includes('[xyz 初猜]')));
	assert.ok(!service.inputs.some((input) => input.includes('H 0 0 1')));

	const found = await index.search('过渡态的虚频');
	assert.equal(found.configured, true);
	assert.deepEqual(
		{ kind: found.results[0].kind, slug: found.results[0].slug, title: found.results[0].title, heading: found.results[0].heading, headingPath: found.results[0].headingPath },
		{ kind: 'page', slug: 'ts-search', title: '过渡态搜索', heading: '频率验证', headingPath: '## 频率验证' },
	);
	assert.match(found.results[0].passage, /只有一个虚频/u);
	assert.ok(found.results[0].score > found.results.at(-1).score);

	const chat = (await index.search('溶剂模型 SMD', { kinds: ['chat'] })).results;
	assert.deepEqual(chat.map((hit) => [hit.kind, hit.chat, hit.title]), [['chat', 'chat-20261101-101010', '问溶剂模型']]);
	assert.match(chat[0].passage, /^SMD 和 PCM/u, "the author's question, out of its fence");
	const defaultMeaning = (await index.search('溶剂模型 SMD')).results;
	assert.ok(defaultMeaning.every((hit) => hit.kind === 'page' || hit.kind === 'drive'), 'conversations require an explicit chat scope');

	const drive = (await index.search('分子动力学 恒温器', { kinds: ['drive'] })).results;
	assert.equal(drive[0].path, '文献/分子动力学.txt');
	assert.equal(drive[0].headingPath, '', "a plain file's # line is not a heading");
});

test('an edit: only the passage changed is asked for again; nothing changed, nothing asked; a page gone, forgotten', async (t) => {
	const { index, service, blog } = await setUp(t);
	await index.refresh();
	const first = service.inputs.length;

	await index.refresh();
	assert.equal(service.inputs.length, first, 'nothing changed: nothing asked');

	writeFileSync(join(blog, 'basis', 'index.md'), BASIS_PAGE.replace('计算量增长很快', '计算量按 N⁴ 增长'));
	await index.refresh();
	assert.deepEqual(service.inputs.slice(first), ['基组的选择 > ## 收敛\n\n基组越大能量越低，但计算量按 N⁴ 增长。']);
	assert.match((await index.search('计算量按 N⁴ 增长')).results[0].passage, /N⁴/u);

	// A paragraph put in above: the passages after it keep their vectors.
	const before = service.inputs.length;
	writeFileSync(join(blog, 'ts-search', 'index.md'), TS_PAGE.replace('## 初猜结构\n\n', '## 初猜结构\n\n先读文献里类似反应的结构。\n\n'));
	await index.refresh();
	assert.equal(service.inputs.length - before, 1);
	assert.match(service.inputs.at(-1), /先读文献/u);

	rmSync(join(blog, 'basis'), { recursive: true });
	await index.refresh();
	assert.ok(!(await index.search('基组 弥散函数')).results.some((hit) => hit.slug === 'basis'));
	assert.equal((await index.describe()).sources, 3);
});

test('debounced: edits close together make one pass', async (t) => {
	const { index, service, blog } = await setUp(t);
	await index.refresh();
	const first = service.inputs.length;
	for (const n of [1, 2, 3]) {
		writeFileSync(join(blog, 'basis', 'index.md'), BASIS_PAGE.replace('计算量增长很快', `计算量增长很快 ${n}`));
		index.schedule();
	}
	for (let waited = 0; service.inputs.length === first && waited < 10_000; waited += 20) await new Promise((done) => setTimeout(done, 20));
	await index.running;
	await new Promise((done) => setTimeout(done, 100));
	await index.running;
	assert.equal(service.inputs.length - first, 1);
	assert.match(service.inputs.at(-1), /很快 3/u);
});

test('no model set: nothing indexed, nothing searched, and it says so', async (t) => {
	const { index, service, root } = await setUp(t, { configured: false });
	await index.refresh();
	assert.equal(service.inputs.length, 0);
	const described = await index.describe();
	assert.equal(described.configured, false);
	assert.equal(described.state, 'off');
	assert.deepEqual(await index.search('过渡态'), { configured: false, indexing: false, done: 0, total: 0, results: [] });
	// Nothing made in the notes' folder either: a notes folder in git that does not leave .retainnote-cache/ out would show it.
	assert.equal(existsSync(join(root, '.retainnote-cache')), false);
});

test('the index’s folder, once made, keeps itself out of git', async (t) => {
	const { index, root } = await setUp(t);
	await index.refresh();
	assert.equal(readFileSync(join(root, '.retainnote-cache', '.gitignore'), 'utf8'), '*\n');
});

test('the service away: the pass stops at once and says why; another model: indexed again from the start', async (t) => {
	const { index, service, settings } = await setUp(t);
	await settings.set({ baseUrl: 'http://127.0.0.1:9/v1' });
	await index.refresh();
	const described = await index.describe();
	assert.match(described.error, /连不上向量模型的服务/u);
	assert.equal(described.sources, 0, 'none taken as failed for good: all tried again next time');

	await settings.set({ baseUrl: service.baseUrl });
	await index.refresh();
	const asked = service.inputs.length;
	assert.equal((await index.describe()).error, null);
	await settings.set({ model: 'fake-other' });
	// Searched before the pass: nothing to compare with yet, said to be on its way.
	assert.equal((await index.search('过渡态')).indexing, true);
	await index.refresh();
	assert.equal(service.inputs.length - asked, asked, 'every passage again (the search before it asked nothing)');
	assert.equal((await index.search('过渡态')).results[0].slug, 'ts-search');
});

test('the `retainnote` command searches what the server indexed, without indexing', async (t) => {
	const { index, root, settings, service } = await setUp(t);
	await index.refresh();
	const asked = service.inputs.length;
	const reader = new SemanticIndex({ file: semanticIndexFile(root), settings });
	t.after(() => reader.close());
	const found = await reader.search('过渡态的虚频', { limit: 2 });
	assert.equal(found.results.length, 2);
	assert.equal(found.results[0].slug, 'ts-search');
	assert.equal(service.inputs.length, asked + 1, 'only the question');
});
