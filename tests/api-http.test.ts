import assert from 'node:assert/strict';
import test from 'node:test';

import { aiAway, request, RetainNoteApiError } from '../src/retainnote/api/http.ts';

// How the page's requests (src/retainnote/api/http.ts) take the AI's part of the server being away a moment
// (server/agent-process/launcher.mjs says which, by `code`): asked again when that is safe, said gently when not.

/** fetch answering in turn as `answers` say (status, JSON), each request kept. */
function fetchAnswering(t: test.TestContext, answers: Array<[number, unknown]>) {
	const asked: Array<{ url: string; method: string; body: unknown }> = [];
	const real = globalThis.fetch;
	globalThis.fetch = (async (url: string, options: RequestInit = {}) => {
		asked.push({ url, method: options.method ?? 'GET', body: options.body });
		const [status, body] = answers.shift() ?? [500, { error: 'no more' }];
		return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
	}) as typeof fetch;
	t.after(() => {
		globalThis.fetch = real;
	});
	return asked;
}

test('not reached (the AI’s process being replaced): asked again, a write too, as it was', async (t) => {
	const asked = fetchAnswering(t, [
		[502, { error: 'RetainNote 的 AI 部分没有回应：connect ECONNREFUSED', code: 'ai-not-reached' }],
		[200, { ok: true }],
	]);
	assert.deepEqual(await request('/api/retainnote/conversations/c1/prompt', { method: 'POST', body: '{"text":"你好"}' }), { ok: true });
	assert.deepEqual(asked.map(({ method, body }) => [method, body]), [
		['POST', '{"text":"你好"}'],
		['POST', '{"text":"你好"}'],
	]);
});

test('no answer: a read asked again; a write not (it may have been taken), said gently', async (t) => {
	const asked = fetchAnswering(t, [
		[502, { error: 'RetainNote 的 AI 部分没有回应：socket hang up', code: 'ai-no-answer' }],
		[200, { conversations: [] }],
		[502, { error: 'RetainNote 的 AI 部分没有回应：socket hang up', code: 'ai-no-answer' }],
	]);
	assert.deepEqual(await request('/api/retainnote/conversations'), { conversations: [] });
	const error = await request('/api/retainnote/conversations/c1/prompt', { method: 'POST', body: '{}' }).catch((caught: unknown) => caught);
	assert.ok(error instanceof RetainNoteApiError);
	assert.equal(error.message, 'RetainNote 的 AI 部分正在重启，过一会儿再试');
	assert.equal(error.status, 502);
	assert.ok(aiAway(error));
	assert.equal(asked.length, 3);
});

test('not started yet (the server waited already): not asked again, said gently', async (t) => {
	const asked = fetchAnswering(t, [[503, { error: 'RetainNote 的 AI 部分还没起来', code: 'ai-starting' }]]);
	const error = await request('/api/retainnote/conversations').catch((caught: unknown) => caught);
	assert.ok(aiAway(error));
	assert.equal((error as Error).message, 'RetainNote 的 AI 部分还在启动，过一会儿再试');
	assert.equal(asked.length, 1);
});

test('another RetainNote has the AI: said so, away for now, not asked again', async (t) => {
	const asked = fetchAnswering(t, [[503, { error: 'AI 正被另一个打开的 RetainNote 使用', code: 'ai-taken' }]]);
	const error = await request('/api/retainnote/agents').catch((caught: unknown) => caught);
	assert.ok(aiAway(error));
	assert.match((error as Error).message, /另一个打开的 RetainNote/u);
	assert.equal(asked.length, 1);
});

test('another 502 (a site, a service the server asked): as it was, not asked again', async (t) => {
	const asked = fetchAnswering(t, [[502, { error: '连不上 doi.org，检查一下网络' }]]);
	const error = await request('/api/retainnote/library/doi').catch((caught: unknown) => caught);
	assert.equal((error as Error).message, '连不上 doi.org，检查一下网络');
	assert.equal(aiAway(error), false);
	assert.equal(asked.length, 1);
});
