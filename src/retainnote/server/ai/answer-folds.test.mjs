import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { AnswerFolds, askCheap, cheapReady } from './answer-folds.mjs';

/** A long answer: four paragraphs of Chinese, a formula between them. */
const ANSWER = [
	'好的！下面是说明：',
	'Hartree-Fock 方法把多电子波函数近似成一个 Slater 行列式。每个电子只感受到其他电子的平均场，所以问题化成单电子方程。这是量子化学最基础的近似。',
	'$$\nE = \\langle \\Phi | H | \\Phi \\rangle\n$$',
	'由于轨道依赖平均场，平均场又依赖轨道，所以要用自洽场迭代求解。每一步构造 Fock 矩阵并对角化。直到能量变化小于阈值为止。',
	'基组越大，结果越接近 HF 极限。但计算量也随基函数数目的四次方增长。实际计算常先用小基组试跑。',
	'希望对你有帮助！',
].join('\n\n');

async function setup(t, { items, state = 'idle', asker, settings = {} }) {
	const root = await mkdtemp(join(tmpdir(), 'answer-folds-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const settingsFile = join(root, 'settings.json');
	await writeFile(settingsFile, JSON.stringify(settings));
	const conversations = { find: async (id) => (id === 'chat-1' ? { id, state, items } : Promise.reject(Object.assign(new Error('none'), { statusCode: 404 }))) };
	return { root, folds: new AnswerFolds({ settingsFile, chatsRoot: root, conversations, ...asker }) };
}

/** A stand-in for the cheap model: answers what `reply` gives; what it is asked kept. */
function fakeAsker(reply, model = 'fake-flash') {
	const asked = [];
	const asker = {
		ready: () => ({ ready: true, model, why: '' }),
		ask: async (_settings, question) => {
			asked.push(question);
			if (reply instanceof Error) throw reply;
			return typeof reply === 'function' ? reply(question) : reply;
		},
	};
	return { asker, asked };
}

const goodReply = JSON.stringify({
	answer: { takeaway: 'HF 用平均场近似，再用自洽场迭代求解' },
	units: [
		{ id: 'U0', takeaway: 'HF 把波函数近似成一个 Slater 行列式', topic: 'Slater 行列式', reason: '每个电子只感受平均场', evidence: [0, 1] },
		{ id: 'U1', takeaway: '轨道和平均场互相依赖，所以要自洽场迭代', topic: '自洽场迭代', reason: '', evidence: [9, 0] },
		{ id: 'U2', takeaway: '', topic: '', reason: '', evidence: [] },
	],
});

test('an answer folded by the model once: what it said checked, kept with the conversation by the answer, read from there after', async (t) => {
	const { asker, asked } = fakeAsker(goodReply);
	const { root, folds } = await setup(t, { items: [{ kind: 'user', id: 'u1', text: '讲讲 HF' }, { kind: 'message', id: 'm1', text: ANSWER }], asker });
	const { fold, why } = await folds.fold('chat-1', 'm1');
	assert.equal(why, '');
	assert.equal(fold.source, 'model');
	assert.equal(fold.model, 'fake-flash');
	assert.equal(fold.takeaway, 'HF 用平均场近似，再用自洽场迭代求解');
	// The pleasantries are not asked about: U0 is the first paragraph of substance; an evidence out of range dropped.
	assert.equal(asked.length, 1);
	assert.ok(!asked[0].content.includes('好的'));
	assert.ok(asked[0].content.includes('[U0] paragraph\n  0: Hartree-Fock 方法把多电子波函数近似成一个 Slater 行列式。'));
	assert.ok(asked[0].system.includes('Never supply a fact the unit does not contain'));
	assert.ok(asked[0].content.includes('at most 40 characters'));
	assert.deepEqual(fold.units.map((unit) => [unit.id, unit.evidence]), [[1, [0, 1]], [2, [0]]]);
	// Kept, and read from there: not asked again.
	const kept = JSON.parse(await readFile(join(root, 'chat-1', 'ai', 'answer-folds.json'), 'utf8'));
	assert.equal(kept.m1.hash, fold.hash);
	assert.deepEqual((await folds.fold('chat-1', 'm1')).fold, fold);
	assert.equal(asked.length, 1);
});

test('asked twice at once, asked once', async (t) => {
	const { asker, asked } = fakeAsker(async () => {
		await new Promise((resolve) => setTimeout(resolve, 20));
		return goodReply;
	});
	const { folds } = await setup(t, { items: [{ kind: 'message', id: 'm1', text: ANSWER }], asker });
	const [a, b] = await Promise.all([folds.fold('chat-1', 'm1'), folds.fold('chat-1', 'm1')]);
	assert.equal(asked.length, 1);
	assert.deepEqual(a, b);
});

test('the model failing, answering what is not JSON, or none to ask: no fold, and why (the panel folds by the rules)', async (t) => {
	const items = [{ kind: 'message', id: 'm1', text: ANSWER }];
	const failed = await setup(t, { items, asker: fakeAsker(new Error('DeepSeek 503: busy')).asker });
	assert.deepEqual(await failed.folds.fold('chat-1', 'm1'), { fold: null, why: 'failed', error: 'DeepSeek 503: busy' });
	const garbled = await setup(t, { items, asker: fakeAsker('我觉得这个回答很好。').asker });
	assert.equal((await garbled.folds.fold('chat-1', 'm1')).why, 'failed');
	const none = await setup(t, { items, asker: { ready: () => ({ ready: false, model: '', why: 'no-key' }), ask: () => assert.fail('not asked') } });
	assert.deepEqual(await none.folds.fold('chat-1', 'm1'), { fold: null, why: 'no-model' });
	const refused = await setup(t, { items, asker: { ...fakeAsker('').asker, ask: async () => Promise.reject(Object.assign(new Error('none'), { statusCode: 409, why: 'no-agent' })) } });
	assert.deepEqual(await refused.folds.fold('chat-1', 'm1'), { fold: null, why: 'no-model' });
	const off = await setup(t, { items, asker: fakeAsker(goodReply).asker, settings: { answerFold: { model: false } } });
	assert.deepEqual(await off.folds.fold('chat-1', 'm1'), { fold: null, why: 'off' });
	// Nothing kept of them: asked again next time.
	assert.deepEqual(await failed.folds.kept('chat-1'), {});
});

test('a short answer is not asked about; one still being written, or none, is refused', async (t) => {
	const { asker, asked } = fakeAsker(goodReply);
	const short = await setup(t, { items: [{ kind: 'message', id: 'm1', text: '好的，改完了。' }], asker });
	assert.deepEqual(await short.folds.fold('chat-1', 'm1'), { fold: null, why: 'short' });
	const running = await setup(t, { items: [{ kind: 'message', id: 'm1', text: ANSWER }], state: 'running', asker });
	await assert.rejects(running.folds.fold('chat-1', 'm1'), { statusCode: 409 });
	await assert.rejects(running.folds.fold('chat-1', 'nope'), { statusCode: 404 });
	assert.equal(asked.length, 0);
});

test('the answer changed since it was folded: asked again', async (t) => {
	const { asker, asked } = fakeAsker(goodReply);
	const items = [{ kind: 'message', id: 'm1', text: ANSWER }];
	const { folds } = await setup(t, { items, asker });
	await folds.fold('chat-1', 'm1');
	items[0].text = `${ANSWER}\n\n补充一段新的内容。这一段说的是别的事。`;
	await folds.fold('chat-1', 'm1');
	assert.equal(asked.length, 2);
});

test('the cheap model (askCheap, cheapReady as feat/cheap-model-choice has them): none without a key, none but this machine’s in tests; asked by Anthropic’s API', async (t) => {
	assert.equal(cheapReady({}).why, 'no-key');
	const keyed = { panelModels: { services: { deepseek: { apiKey: 'sk-x' } } } };
	assert.equal(cheapReady(keyed).ready, true);
	assert.equal(cheapReady(keyed, { localOnly: true }).why, 'not-local');
	await assert.rejects(askCheap({}, { system: 's', content: 'c' }), { statusCode: 409, why: 'no-key' });
	const told = [];
	const fetch = async (url, init) => {
		told.push([url, JSON.parse(init.body)]);
		return new Response(JSON.stringify({ content: [{ type: 'text', text: '好的：{"a": 1}' }] }), { status: 200 });
	};
	const local = { panelModels: { services: { deepseek: { apiKey: 'sk-x', baseUrl: 'http://127.0.0.1:9' } } } };
	assert.equal(await askCheap(local, { system: 's', content: 'c', localOnly: true, fetch }), '好的：{"a": 1}');
	assert.deepEqual(await askCheap(local, { system: 's', content: 'c', json: true, fetch }), { a: 1 });
	assert.equal(told[0][0], 'http://127.0.0.1:9/v1/messages');
	assert.equal(told[0][1].system, 's');
});
