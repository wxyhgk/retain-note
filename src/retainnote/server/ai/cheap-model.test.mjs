import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { AgentSessions } from '@blog/agents/agent-sessions.mjs';
import { InlineAi } from '@blog/agents/inline-ai.mjs';
import { askCheap, askModel, cheapChoice, cheapModel, cheapReady, cheapServices, jsonOf, useCheapAgent } from './cheap-model.mjs';
import { onThisMachine } from '../on-this-machine.mjs';

const standInAgent = fileURLToPath(new URL('../../../../tests/e2e/fake-agents/claude-agent-acp', import.meta.url));

test('the cheap model: DeepSeek’s fast one, by the key of a DeepSeek service (Claude Code’s or pi’s of before); never Kimi', () => {
	assert.equal(cheapModel({}), null);
	assert.deepEqual(cheapModel({ aiServices: { services: [{ id: 'svc-1', preset: 'deepseek', baseUrl: 'https://api.deepseek.com', anthropicUrl: 'https://api.deepseek.com/anthropic', apiKey: 'nk', keyStyle: 'x-api-key' }] } }), { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/anthropic', apiKey: 'nk', keyStyle: 'x-api-key', model: 'deepseek-flash' });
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

// ---- The author's choice: 自动, a service with a key, one of the panel's AIs (askCheap, cheapReady) ----

/** Settings with keys saved for several services (none of them asked: the tests' stand-ins are). */
const keyed = {
	panelModels: {
		services: { kimi: { apiKey: 'kk' }, custom: { apiKey: 'ck', baseUrl: 'http://127.0.0.1:9/x', fast: 'm1' }, 'claude-account': { apiKey: 'never' } },
		pi: { keys: { openai: 'ok', 'qwen-token-plan-cn': 'qk' } },
	},
	ai: { provider: 'openai', baseUrl: 'https://dashscope.example/v1', apiKey: 'vk', model: 'qwen-vl' },
};

test('the services to choose from: those of 设置 › AI › 服务 that speak Chat Completions (else Anthropic’s API), and 识别图片’s; each how it is asked', () => {
	const services = cheapServices(keyed);
	// Those of before (Claude Code's, pi's) taken in as services of now: Kimi by Chat Completions, the address typed by
	// Anthropic's API (all it was known to speak).
	assert.deepEqual(services.map((service) => [service.id, service.api]), [['svc-moonshot', 'openai'], ['svc-custom', 'anthropic'], ['svc-openai', 'openai'], ['svc-qwen-token-plan', 'openai'], ['vision', 'openai']]);
	assert.deepEqual(services.find((service) => service.id === 'svc-custom').models, ['m1']);
	assert.equal(services.find((service) => service.id === 'svc-openai').baseUrl, 'https://api.openai.com/v1');
	assert.deepEqual(services.find((service) => service.id === 'vision').models, ['qwen-vl']);
	assert.deepEqual(cheapServices({}), []);
});

test('cheapReady: 自动 as before; a service and a model of it; one of the panel’s AIs; why none', (t) => {
	// 自动 (nothing chosen, or what is not one of the three): DeepSeek's fast one with a DeepSeek key, else none.
	assert.deepEqual(cheapChoice({ cheapModel: { use: 'what' } }), { use: 'auto' });
	assert.equal(cheapReady({}).why, 'no-key');
	const auto = cheapReady({ panelModels: { pi: { keys: { deepseek: 'pk' } } } });
	assert.equal(auto.ready, true);
	assert.equal(auto.label, 'DeepSeek · deepseek-flash');
	assert.equal(cheapReady({ panelModels: { pi: { keys: { deepseek: 'pk' } } } }, { localOnly: true }).why, 'not-local');

	// A service: its model chosen, else the first it suggests; one with none suggested wants one; its key gone, none.
	const kimi = cheapReady({ ...keyed, cheapModel: { use: 'service', service: 'claude:kimi' } });
	assert.equal(kimi.label, 'Kimi（月之暗面） · kimi-k3');
	assert.equal(kimi.via, 'api');
	assert.equal(cheapReady({ ...keyed, cheapModel: { use: 'service', service: 'pi:openai', model: 'gpt-x' } }).label, 'OpenAI · gpt-x');
	assert.equal(cheapReady({ ...keyed, cheapModel: { use: 'service', service: 'svc-openai', model: 'gpt-x' } }).label, 'OpenAI · gpt-x');
	assert.equal(cheapReady({ ...keyed, cheapModel: { use: 'service', service: 'claude:glm' } }).why, 'no-key');
	assert.equal(cheapReady({ panelModels: { pi: { keys: { openrouter: 'o' } } }, cheapModel: { use: 'service', service: 'pi:openrouter' } }).why, 'no-model');
	// A test server: only a stand-in's address.
	assert.equal(cheapReady({ ...keyed, cheapModel: { use: 'service', service: 'claude:kimi' } }, { localOnly: true }).why, 'not-local');
	assert.equal(cheapReady({ ...keyed, cheapModel: { use: 'service', service: 'claude:custom' } }, { localOnly: true }).ready, true);

	// One of the panel's AIs: only where the server asks them; one turned off in the panel since, none.
	const harness = { cheapModel: { use: 'agent', agent: 'deepseek-harness', model: '["deepseek-account","deepseek-v4-flash"]', modelName: 'deepseek-v4-flash' } };
	assert.equal(cheapReady(harness).why, 'no-agent');
	t.after(useCheapAgent(async () => '好'));
	const ready = cheapReady(harness, { localOnly: true });
	assert.deepEqual([ready.ready, ready.via, ready.label], [true, 'agent', 'DeepSeek Harness · deepseek-v4-flash']);
	assert.equal(cheapReady({ ...harness, agents: { on: ['opencode'] } }).why, 'agent-off');
	assert.equal(cheapReady({ cheapModel: { use: 'agent', agent: 'opencode' } }).label, 'OpenCode');
	assert.equal(cheapReady({ cheapModel: { use: 'agent', agent: 'pi' }, agents: { on: [] } }).ready, true);
});

/** A stand-in of OpenAI's chat completions on this machine: what it was asked, and what it answers. */
async function openAiStandIn(t, answer, { delay = 0 } = {}) {
	const asked = [];
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const chunk of request) body += chunk;
		asked.push({ url: request.url, headers: request.headers, body: JSON.parse(body) });
		if (delay) await new Promise((done) => setTimeout(done, delay));
		response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: answer, reasoning_content: '想想' } }] }));
	});
	await new Promise((done) => server.listen(0, '127.0.0.1', done));
	t.after(() => server.closeAllConnections?.() ?? server.close());
	t.after(() => server.close());
	return { asked, baseUrl: `http://127.0.0.1:${server.address().port}/v1` };
}

test('a service of OpenAI’s API: /chat/completions under its address, the key as a bearer, system and what is said; its words', async (t) => {
	const { asked, baseUrl } = await openAiStandIn(t, '好的');
	const settings = { ai: { provider: 'openai', baseUrl, apiKey: 'vk', model: 'qwen-vl' }, cheapModel: { use: 'service', service: 'vision', model: 'qwen-turbo' } };
	assert.equal(await askCheap(settings, { system: '规矩', content: '说的话', maxTokens: 50, timeout: 5000, localOnly: true }), '好的');
	assert.equal(asked[0].url, '/v1/chat/completions');
	assert.equal(asked[0].headers.authorization, 'Bearer vk');
	assert.deepEqual(asked[0].body, { model: 'qwen-turbo', messages: [{ role: 'system', content: '规矩' }, { role: 'user', content: '说的话' }], max_tokens: 50, temperature: 0 });
	// OpenAI's own: max_completion_tokens, no temperature; its words given in parts too.
	const sent = [];
	const fetch = async (url, init) => (sent.push({ url, body: JSON.parse(init.body) }), new Response(JSON.stringify({ choices: [{ message: { content: [{ type: 'text', text: '一' }, { type: 'text', text: '二' }] } }] })));
	assert.equal(await askModel({ name: 'OpenAI', baseUrl: 'https://api.openai.com/v1/', apiKey: 'k', keyStyle: 'bearer', model: 'gpt-5-mini', api: 'openai' }, { system: '', content: '问', maxTokens: 9, timeout: 5000, fetch }), '一二');
	assert.equal(sent[0].url, 'https://api.openai.com/v1/chat/completions');
	assert.deepEqual(sent[0].body, { model: 'gpt-5-mini', messages: [{ role: 'user', content: '问' }], max_completion_tokens: 9 });
});

test('json: told to answer JSON only, the JSON in what it said taken out (whole, fenced, or among words); none, refused', async (t) => {
	assert.deepEqual(jsonOf('{"a":1}'), { a: 1 });
	assert.deepEqual(jsonOf('好的：\n```json\n{"a":[1,2]}\n```\n就这些'), { a: [1, 2] });
	assert.deepEqual(jsonOf('结果是 {"title":"含 } 和 { 的标题","n":2}，完。'), { title: '含 } 和 { 的标题', n: 2 });
	assert.deepEqual(jsonOf('列表 [1, {"b":"]"}] 后面'), [1, { b: ']' }]);
	assert.equal(jsonOf('{坏的} 没有'), undefined);
	assert.equal(jsonOf(''), undefined);

	const { asked, baseUrl } = await openAiStandIn(t, '这是结果：```json\n{"ok":true}\n```');
	const settings = { ai: { provider: 'openai', baseUrl, apiKey: 'vk', model: 'm' }, cheapModel: { use: 'service', service: 'vision' } };
	assert.deepEqual(await askCheap(settings, { system: '规矩', content: '问', json: true, localOnly: true }), { ok: true });
	assert.match(asked[0].body.messages[0].content, /^规矩\n\n只回 JSON/u);
	const words = await openAiStandIn(t, '没有 JSON');
	await assert.rejects(askCheap({ ...settings, ai: { ...settings.ai, baseUrl: words.baseUrl } }, { system: '', content: '问', json: true }), (error) => error.statusCode === 502 && /没有 JSON/u.test(error.message));
});

test('none to ask: refused, saying why; no answer in time: refused', async (t) => {
	await assert.rejects(askCheap({}, { system: '', content: '问' }), (error) => error.statusCode === 409 && error.why === 'no-key');
	await assert.rejects(askCheap({ panelModels: { pi: { keys: { deepseek: 'pk' } } } }, { system: '', content: '问', localOnly: true }), (error) => error.why === 'not-local');
	const { baseUrl } = await openAiStandIn(t, '晚了', { delay: 400 });
	const settings = { ai: { provider: 'openai', baseUrl, apiKey: 'vk', model: 'm' }, cheapModel: { use: 'service', service: 'vision' } };
	await assert.rejects(askCheap(settings, { system: '', content: '问', timeout: 100 }), /timeout|aborted/iu);
});

test('one of the panel’s AIs: asked once in a session of its own that only reads, in an empty folder, no tools, not listed; another made ready', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'cheap-agent-'));
	const empty = await mkdtemp(join(tmpdir(), 'cheap-agent-empty-'));
	const sessionLog = join(root, 'sessions.jsonl');
	const sessions = new AgentSessions({ binFolder: join(root, 'none'), env: process.env });
	t.after(async () => {
		sessions.closeAll();
		await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
		await rm(empty, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
	});
	let started = 0;
	const inline = new InlineAi({
		sessions,
		cwd: root,
		start: async () => (started++, { agent: { id: 'claude', name: 'Claude', acp: standInAgent }, env: { PATH: process.env.PATH, FAKE_ACP_SESSION_LOG: sessionLog }, models: null }),
	});
	const begun = [];
	const start = sessions.start.bind(sessions);
	sessions.start = async (options) => {
		const session = await start(options);
		begun.push({ env: options.env, session });
		return session;
	};
	t.after(useCheapAgent((agent, { prompt, model, timeout }) => inline.once(agent, prompt, { model, timeout, cwd: empty, keepWarm: true })));
	const settings = { cheapModel: { use: 'agent', agent: 'claude', model: 'large', modelName: 'Large' } };

	// Its models, for 设置 (the session begun for it kept ready for the ask after).
	const cold = performance.now();
	assert.deepEqual(await inline.models('claude', { cwd: empty }), { current: 'small', models: [{ value: 'small', name: 'Small' }, { value: 'large', name: 'Large' }] });
	assert.equal(started, 1);
	const begin = performance.now() - cold;

	const before = performance.now();
	const said = await askCheap(settings, { system: '你是整理对话的小助手。', content: '说「好」。', timeout: 20_000 });
	const first = performance.now() - before;
	// The model chosen; what it asked leave for (a command) refused.
	assert.match(said, /收到（模型 large）/u);
	assert.match(said, /好，不运行了/u);
	// The one made ready taken: in plan mode (only reads), with RETAINNOTE_READ_ONLY, no MCP servers, in the empty
	// folder; none of the panel's conversations, none of them kept.
	assert.equal(begun[0].env.RETAINNOTE_READ_ONLY, '1');
	assert.equal(begun[0].session.configOptions.find((option) => option.category === 'mode').currentValue, 'plan');
	const logged = (await readFile(sessionLog, 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
	assert.deepEqual(logged[0].mcpServers, []);
	assert.equal(logged[0].cwd, await realpath(empty));
	assert.deepEqual(await sessions.list(), []);

	// Another made ready after it: the next ask takes it, quicker than one begun.
	await new Promise((done) => setTimeout(done, 1500));
	assert.equal(started, 2);
	const again = performance.now();
	assert.match(await askCheap(settings, { system: '', content: '再说一次。', timeout: 20_000 }), /收到（模型 large）/u);
	const second = performance.now() - again;
	console.log(`[cheap-model] the panel's AI (stand-in): begun in ${Math.round(begin)} ms; asked with one made ready: ${Math.round(first)} ms, again: ${Math.round(second)} ms`);
	// That one taken, another being made ready.
	assert.equal(started, 3);

	// No answer in time: refused (the session stopped and closed).
	await assert.rejects(askCheap(settings, { system: '', content: '没回应，一直', timeout: 300 }), /太久没有回答/u);
	// JSON from it too.
	await assert.rejects(askCheap(settings, { system: '', content: '说「好」。', json: true, timeout: 20_000 }), /没有 JSON/u);
});
