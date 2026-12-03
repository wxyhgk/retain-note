import assert from 'node:assert/strict';
import test from 'node:test';

import { AnswerRendering } from './answer-rendering.mjs';

const turn = (id, articleSlug, text) => [
	{ kind: 'user', id: `u-${id}`, text: '问', context: { articleSlug } },
	{ kind: 'message', id, text },
];

test('only completed answer items render, and answer HTML is cached by text, macros and page index', async () => {
	let macros = { E: 'E' };
	let title = '首页';
	let rendered = 0;
	const cache = new Map();
	const renderer = new AnswerRendering({
		articles: {
			async list() { return [{ slug: 'home', title }]; },
			async readMacros(slug) { return slug === 'home' ? { macros } : null; },
		},
		cache: {
			async get(key) { return cache.get(key) ?? null; },
			async put(key, value) { cache.set(key, value); },
		},
		pageIndexTtl: 0,
		render(text, options) { rendered += 1; return `<div data-macro="${options.macrosHash}" data-version="${options.htmlVersion}">${text}</div>`; },
	});
	const session = { state: 'idle', items: [...turn('m1', 'home', '第一答'), ...turn('m2', null, '第二答')] };
	const first = await renderer.renderFor(session, ['m1']);
	assert.equal(first.answers.length, 1);
	assert.equal(first.answers[0].id, 'm1');
	assert.deepEqual(await renderer.renderFor(session, ['m1']), first);
	assert.equal(rendered, 1);
	macros = { E: 'renamed' };
	const updated = await renderer.renderFor(session, ['m1']);
	assert.notEqual(updated.answers[0].macrosHash, first.answers[0].macrosHash);
	assert.equal(updated.answers[0].htmlVersion, first.answers[0].htmlVersion);
	assert.equal(rendered, 2);
	title = '改名后的首页';
	await renderer.renderFor(session, ['m1']);
	assert.equal(rendered, 3);
	assert.equal((await renderer.renderFor(session, ['m2'])).answers.length, 1);
	const running = { state: 'running', items: [...session.items, ...turn('m-live', 'home', '流式中的回答')] };
	const mixed = await renderer.renderFor(running, ['m-live', 'm2', 'missing', 'm-live']);
	assert.deepEqual(mixed.answers.map(({ id }) => id), ['m2']);
	assert.deepEqual(mixed.skipped, [{ id: 'm-live', reason: 'not_completed' }, { id: 'missing', reason: 'not_found' }]);
});

test('a completed legacy answer without turn metadata remains renderable and batches stay bounded', async () => {
	const renderer = new AnswerRendering({
		articles: { async list() { return []; }, async readMacros() { return null; } },
		cache: { async get() { return null; }, async put() {} },
		render(text) { return `<p>${text}</p>`; },
	});
	const items = Array.from({ length: 10 }, (_, index) => ({ kind: 'message', id: `m${index}`, text: `答${index}` }));
	const result = await renderer.renderFor({ state: 'saved', items });
	assert.equal(result.answers.length, 0);
	const withLegacyTurn = [{ kind: 'user', id: 'u', text: '问' }, ...items];
	assert.equal((await renderer.renderFor({ state: 'saved', items: withLegacyTurn })).answers.length, 8);
});

test('an interrupted answer with an unfinished turn record is excluded even after a later user message', async () => {
	const renderer = new AnswerRendering({
		articles: { async list() { return []; }, async readMacros() { return null; } },
		cache: { async get() { return null; }, async put() {} },
		render(text) { return `<p>${text}</p>`; },
	});
	const items = [
		{ kind: 'user', id: 'u1', text: '第一问', turn: { startedAt: 1 } },
		{ kind: 'message', id: 'partial', text: '截断的回答' },
		{ kind: 'user', id: 'u2', text: '第二问', turn: { startedAt: 2, endedAt: 3, ended: 'done' } },
		{ kind: 'message', id: 'complete', text: '完整回答' },
	];
	const result = await renderer.renderFor({ state: 'saved', items }, ['complete']);
	assert.deepEqual(result.answers.map(({ id }) => id), ['complete']);
	assert.deepEqual(await renderer.renderFor({ state: 'saved', items }, ['partial']), { answers: [], skipped: [{ id: 'partial', reason: 'not_completed' }] });
});
