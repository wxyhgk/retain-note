// Adapted from ReinAgent (https://github.com/web3claw/ReinAgent), src/lib/knowledge/knowledge.test.mjs, MIT License, Copyright (c) 2026 ReinAgent Contributors.
import assert from 'node:assert/strict';
import test from 'node:test';

import { CHUNK_MAX_CHARS, CHUNK_OVERLAP_CHARS, chunkEmbeddingInput, chunkMarkdown, embeddingMarkdown } from '../src/retainnote/server/semantic/chunker.mjs';
import { EMBED_BATCH_SIZE, embedInputs, embeddingsUrl, formatEmbeddingHttpError } from '../src/retainnote/server/semantic/embedding-client.mjs';
import { computeIndexPlan, diffChunks } from '../src/retainnote/server/semantic/index-plan.mjs';

// 按意思搜 (src/retainnote/server/semantic/): how notes are cut into passages, what a model is given for them, which
// sources and passages a pass has to do again.

test('chunker: nothing (or only spaces) is no passage', () => {
	assert.deepEqual(chunkMarkdown(''), []);
	assert.deepEqual(chunkMarkdown('   \n  \n '), []);
	assert.deepEqual(chunkMarkdown(undefined as unknown as string), []);
});

test('chunker: a text with no heading is one part, under none', () => {
	const chunks = chunkMarkdown('第一段内容。\n\n第二段内容。');
	assert.equal(chunks.length, 1);
	assert.equal(chunks[0].headingPath, '');
	assert.match(chunks[0].content, /第一段内容[\s\S]*第二段内容/u);
	assert.deepEqual(chunks.map((chunk) => chunk.index), [0]);
});

test('chunker: each part knows the headings it is under', () => {
	const chunks = chunkMarkdown(['# Root', 'root intro', '', '## Alpha', 'alpha body', '', '### Deep', 'deep body', '', '## Beta', 'beta body'].join('\n'));
	const holding = (words: string) => chunks.find((chunk) => chunk.content.includes(words))!;
	assert.equal(holding('root intro').headingPath, '# Root');
	assert.equal(holding('alpha body').headingPath, '# Root > ## Alpha');
	assert.equal(holding('deep body').headingPath, '# Root > ## Alpha > ### Deep');
	assert.equal(holding('beta body').headingPath, '# Root > ## Beta');
});

test('chunker: a `#` line in a code fence is not a heading, and a fence with blank lines is one paragraph', () => {
	const chunks = chunkMarkdown(['## 方法', '', '```bash', '# 先优化', 'xtb mol.xyz --opt', '', '# 再算频率', 'xtb mol.xyz --hess', '```', '', '后面的话'].join('\n'));
	assert.deepEqual([...new Set(chunks.map((chunk) => chunk.headingPath))], ['## 方法']);
	assert.match(chunks[0].content, /# 先优化[\s\S]*# 再算频率[\s\S]*后面的话/u);
});

test('chunker: a line of a display formula is not a heading', () => {
	const chunks = chunkMarkdown('## 推导\n\n$$\n# 不是标题\n$$\n\n## 下一节\n\n正文');
	assert.deepEqual(chunks.map((chunk) => chunk.headingPath), ['## 推导', '## 下一节']);
	assert.match(chunks[0].content, /# 不是标题/u);
});

test('chunker: `headings: false` takes a script’s `#` lines as words', () => {
	const chunks = chunkMarkdown('# comment\nprint(1)', { headings: false });
	assert.deepEqual(chunks, [{ index: 0, headingPath: '', content: '# comment\nprint(1)' }]);
});

test('chunker: paragraphs gathered up to the limit, more cut into passages', () => {
	const paragraph = '字'.repeat(400);
	const chunks = chunkMarkdown(Array.from({ length: 5 }, () => paragraph).join('\n\n'));
	assert.ok(chunks.length >= 2, `${chunks.length} passages`);
	for (const chunk of chunks) assert.ok(chunk.content.length <= CHUNK_MAX_CHARS, `${chunk.content.length} characters`);
});

test('chunker: a paragraph too long cut at sentence ends, each piece taking the end of the one before', () => {
	const chunks = chunkMarkdown('这是测试句子。'.repeat(300));
	assert.ok(chunks.length >= 2);
	assert.ok(chunks[1].content.startsWith(chunks[0].content.slice(-CHUNK_OVERLAP_CHARS).trim().slice(0, 20)));
	for (const chunk of chunks) assert.ok(chunk.content.length <= CHUNK_MAX_CHARS + CHUNK_OVERLAP_CHARS);
});

test('chunker: a short last passage goes with the one before; CRLF read as LF', () => {
	const chunks = chunkMarkdown(`${'字'.repeat(500)}\n\n小尾巴`);
	assert.equal(chunks.length, 1);
	assert.ok(chunks[0].content.endsWith('小尾巴'));
	assert.ok(chunkMarkdown('# T\r\n\r\nbody line\r\n\r\npara2').some((chunk) => chunk.content.includes('para2')));
});

test('what a model is given: the title and headings, then the words', () => {
	assert.equal(chunkEmbeddingInput({ headingPath: '## A', content: 'body' }), '## A\n\nbody');
	assert.equal(chunkEmbeddingInput({ headingPath: '', content: 'body' }), 'body');
	assert.equal(chunkEmbeddingInput({ headingPath: '## A', content: 'body' }, '过渡态'), '过渡态 > ## A\n\nbody');
});

test('embeddingMarkdown: formulas and scripts kept; structures and data one line; pictures and links their words', () => {
	const markdown = [
		'能垒 $\\Delta G^\\ddagger = 20$ kcal/mol，见 [上一篇](/blog/hf/)。',
		'',
		'$$E = \\langle \\Psi | H | \\Psi \\rangle$$',
		'',
		'```xyz 水分子',
		'3',
		'',
		'O 0 0 0',
		'H 0 0 1',
		'H 0 1 0',
		'```',
		'',
		'```python',
		'print("hi")',
		'```',
		'',
		'```ask',
		'怎么找过渡态？',
		'```',
		'',
		'![优化后的结构](./img/opt.png){width=300}',
		'<!-- 草稿 -->',
	].join('\n');
	const out = embeddingMarkdown(markdown);
	assert.match(out, /能垒 \$\\Delta G\^\\ddagger = 20\$ kcal\/mol，见 上一篇。/u);
	assert.match(out, /\$\$E = \\langle/u);
	assert.match(out, /^\[xyz 水分子\]$/mu);
	assert.doesNotMatch(out, /H 0 0 1/u);
	assert.match(out, /```python\nprint\("hi"\)\n```/u);
	assert.match(out, /^怎么找过渡态？$/mu);
	assert.doesNotMatch(out, /```ask/u);
	assert.match(out, /^优化后的结构$/mu);
	assert.doesNotMatch(out, /草稿|img\/opt/u);
	// A structure's fence without a title: its first line says what it is.
	assert.match(embeddingMarkdown('```smiles\nCCO\n```'), /^\[smiles CCO\]$/u);
});

// ---- the embeddings client (fetch stood in for: never a real service) ----

function fakeFetch(dims: number) {
	const asked: Array<{ url: string; model: string; count: number; auth?: string }> = [];
	const impl = async (url: string, init: RequestInit) => {
		const body = JSON.parse(String(init.body));
		asked.push({ url, model: body.model, count: body.input.length, auth: (init.headers as Record<string, string>)?.Authorization });
		return new Response(JSON.stringify({ data: body.input.map((_: string, i: number) => ({ index: i, embedding: Array.from({ length: dims }, (_v, j) => (i + j) * 0.1) })) }), { status: 200 });
	};
	return { asked, impl: impl as unknown as typeof fetch };
}

test('embedInputs: in batches of 16, in order, the length learned from the answer', async () => {
	const fake = fakeFetch(4);
	const inputs = Array.from({ length: EMBED_BATCH_SIZE + 3 }, (_v, i) => `text-${i}`);
	const result = await embedInputs({ baseUrl: 'http://localhost:11434/v1/', apiKey: '', model: 'bge-m3' }, inputs, { fetchImpl: fake.impl });
	assert.equal(result.vectors.length, inputs.length);
	assert.equal(result.dims, 4);
	assert.deepEqual(fake.asked.map((each) => each.count), [16, 3]);
	assert.equal(fake.asked[0].url, 'http://localhost:11434/v1/embeddings');
	assert.equal(fake.asked[0].model, 'bge-m3');
	assert.equal(fake.asked[0].auth, undefined, 'no key, no Authorization');
	await embedInputs({ baseUrl: 'http://x/v1', apiKey: 'sk-1', model: 'm' }, ['a'], { fetchImpl: fake.impl });
	assert.equal(fake.asked.at(-1)!.auth, 'Bearer sk-1');
	assert.equal(embeddingsUrl('https://api.siliconflow.cn/v1/embeddings'), 'https://api.siliconflow.cn/v1/embeddings');
});

test('embedInputs: answers out of order put in order by their index', async () => {
	const impl = (async () => new Response(JSON.stringify({ data: [{ index: 1, embedding: [2] }, { index: 0, embedding: [1] }] }), { status: 200 })) as unknown as typeof fetch;
	assert.deepEqual((await embedInputs({ baseUrl: 'http://x/v1', model: 'm' }, ['a', 'b'], { fetchImpl: impl })).vectors, [[1], [2]]);
});

test('embedInputs: a wrong answer, nothing to send, no model or address: an error, not a guess', async () => {
	const answering = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
	const target = { baseUrl: 'http://x/v1', apiKey: '', model: 'm' };
	await assert.rejects(embedInputs(target, ['a'], { fetchImpl: answering({ data: [{ embedding: 'no' }] }) }), /回答不对/u);
	await assert.rejects(embedInputs(target, ['a'], { fetchImpl: answering({ data: [] }) }), /回答不对/u);
	await assert.rejects(embedInputs(target, [], { fetchImpl: fakeFetch(2).impl }), /没有要算向量的文字/u);
	await assert.rejects(embedInputs(target, ['  '], { fetchImpl: fakeFetch(2).impl }), /有空的/u);
	await assert.rejects(embedInputs({ ...target, model: '' }, ['a'], { fetchImpl: fakeFetch(2).impl }), /名字/u);
	await assert.rejects(embedInputs({ ...target, baseUrl: '' }, ['a'], { fetchImpl: fakeFetch(2).impl }), /接口地址/u);
	await assert.rejects(embedInputs(target, ['a'], { fetchImpl: answering({ error: { message: 'model not found' } }, 404) }), (error: Error & { connection?: boolean }) => /404.*model not found/su.test(error.message) && error.connection === true);
	const unreachable = (async () => {
		throw new TypeError('fetch failed');
	}) as unknown as typeof fetch;
	await assert.rejects(embedInputs(target, ['a'], { fetchImpl: unreachable }), (error: Error & { connection?: boolean }) => /连不上/u.test(error.message) && error.connection === true);
});

test('formatEmbeddingHttpError: the service’s own words; which kind for a key or a model', () => {
	assert.match(formatEmbeddingHttpError(401, 'Unauthorized', JSON.stringify({ error: { message: 'bad key' } })), /不认这个 key（401）：bad key/u);
	assert.match(formatEmbeddingHttpError(404, 'Not Found', JSON.stringify({ message: 'no model' })), /没有这个模型或地址（404）：no model/u);
	assert.equal(formatEmbeddingHttpError(500, 'Internal Server Error', 'not-json'), 'HTTP 500 Internal Server Error');
	assert.equal(formatEmbeddingHttpError(400, 'Bad Request', JSON.stringify({ error: 'input too long' })), 'input too long');
});

// ---- what a pass does again ----

test('computeIndexPlan: new, changed and failed sources indexed; gone ones forgotten', () => {
	const scanned = [
		{ sourceId: 'a', fingerprint: '1:1' },
		{ sourceId: 'b', fingerprint: '2:2' },
		{ sourceId: 'c', fingerprint: '9:9' },
		{ sourceId: 'd', fingerprint: '0:1' },
	];
	const stored = [
		{ sourceId: 'a', fingerprint: '1:1', status: 'ok' },
		{ sourceId: 'b', fingerprint: '1:1', status: 'ok' },
		{ sourceId: 'c', fingerprint: '9:9', status: 'error' },
		{ sourceId: 'gone', fingerprint: '0:0', status: 'ok' },
	];
	const plan = computeIndexPlan(scanned, stored);
	assert.deepEqual(plan.toIndex.map((row) => row.sourceId), ['b', 'c', 'd']);
	assert.deepEqual(plan.unchanged, ['a']);
	assert.deepEqual(plan.toDelete, ['gone']);
});

test('diffChunks: a passage whose words have not changed keeps its vector wherever it now is', () => {
	const before = [
		{ headingPath: '', content: 'para-one', embedding: [1, 0] },
		{ headingPath: '## A', content: 'para-two', embedding: [0, 1] },
	];
	const now = [
		{ headingPath: '', content: 'brand-new' },
		{ headingPath: '', content: 'para-one' },
		{ headingPath: '## A', content: 'para-two' },
		{ headingPath: '## A', content: 'edited' },
	];
	const diff = diffChunks(before, now);
	assert.deepEqual(diff.reusable, [null, [1, 0], [0, 1], null]);
	assert.deepEqual(diff.toEmbed, [0, 3]);
	// By what the model was given (its title and headings too): a page retitled asks again for every passage.
	const keyed = diffChunks([{ headingPath: '', content: 'x', key: 'old title|x', embedding: [1] }] as never[], [{ headingPath: '', content: 'x', key: 'new title|x' }] as never[], (chunk: { key: string }) => chunk.key);
	assert.deepEqual(keyed.toEmbed, [0]);
});
