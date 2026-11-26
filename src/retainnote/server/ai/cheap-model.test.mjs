import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';

import { askModel, cheapModel } from './cheap-model.mjs';
import { onThisMachine } from '../on-this-machine.mjs';

test('the cheap model: DeepSeek’s fast one, by Claude Code’s key or pi’s; never Kimi', () => {
	assert.equal(cheapModel({}), null);
	assert.deepEqual(cheapModel({ panelModels: { pi: { keys: { deepseek: 'pk' } } } }), { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/anthropic', apiKey: 'pk', keyStyle: 'x-api-key', model: 'deepseek-flash' });
	assert.equal(cheapModel({ panelModels: { services: { deepseek: { apiKey: 'ck', fast: 'deepseek-mini' } } } }).model, 'deepseek-mini');
	assert.equal(cheapModel({ panelModels: { services: { deepseek: { apiKey: 'ck', fast: 'kimi-k3' } } } }), null);
	assert.equal(cheapModel({ panelModels: { services: { kimi: { apiKey: 'k' } } } }), null);
});

/** A stand-in of Anthropic's messages API on this machine: what it was asked, and what it answers. */
async function standIn(t, answer) {
	const asked = [];
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const chunk of request) body += chunk;
		asked.push({ url: request.url, headers: request.headers, body: JSON.parse(body) });
		const { status, json } = answer();
		response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(json));
	});
	await new Promise((done) => server.listen(0, '127.0.0.1', done));
	t.after(() => server.close());
	return { asked, baseUrl: `http://127.0.0.1:${server.address().port}/anthropic/` };
}

test('asked once: system and what is said, at /v1/messages with the key; its words, its thinking left out', async (t) => {
	const { asked, baseUrl } = await standIn(t, () => ({ status: 200, json: { content: [{ type: 'thinking', thinking: '想想' }, { type: 'text', text: '一' }, { type: 'text', text: '二' }] } }));
	const model = { name: 'DeepSeek', baseUrl, apiKey: 'k1', keyStyle: 'x-api-key', model: 'deepseek-flash' };
	assert.equal(await askModel(model, { system: '规矩', content: '说的话', maxTokens: 100, timeout: 5000 }), '一二');
	assert.equal(asked[0].url, '/anthropic/v1/messages');
	assert.equal(asked[0].headers['x-api-key'], 'k1');
	assert.deepEqual(asked[0].body, { model: 'deepseek-flash', max_tokens: 100, temperature: 0, system: '规矩', messages: [{ role: 'user', content: '说的话' }] });

	await askModel({ ...model, keyStyle: 'bearer' }, { system: '', content: '', maxTokens: 1, timeout: 5000 });
	assert.equal(asked[1].headers.authorization, 'Bearer k1');
	assert.equal(asked[1].headers['x-api-key'], undefined);
});

test('refused: an error saying the service and its status', async (t) => {
	const { baseUrl } = await standIn(t, () => ({ status: 401, json: { error: 'bad key' } }));
	await assert.rejects(askModel({ name: 'DeepSeek', baseUrl, apiKey: 'k', keyStyle: 'x-api-key', model: 'm' }, { system: '', content: '', maxTokens: 1, timeout: 5000 }), /^Error: DeepSeek 401: .*bad key/u);
});

test('of this machine: only its own addresses', () => {
	for (const address of ['http://127.0.0.1:9/', 'http://localhost/x', 'http://[::1]:8/']) assert.equal(onThisMachine(address), true, address);
	for (const address of ['https://api.deepseek.com/anthropic', 'https://api.sgroup.qq.com', 'not a url']) assert.equal(onThisMachine(address), false, address);
});
