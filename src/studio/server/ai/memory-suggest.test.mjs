import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { AgentSessions } from '@blog/agents/agent-sessions.mjs';
import { candidatesOf, cheapModel, MemorySuggest } from './memory-suggest.mjs';

const standIn = fileURLToPath(new URL('../../../../tests/e2e/fake-agents/claude-agent-acp', import.meta.url));
const agent = { id: 'claude', name: 'Claude', acp: standIn };
const RULE = '以后 Python 都用四格缩进';

/**
 * A stand-in for DeepSeek's Anthropic API: what it is asked kept; a preference found when the turn has one (with a quote
 * of the AI's words and an unsure one beside it, both to be left out), none otherwise.
 */
async function fakeModel(t) {
	const asked = [];
	const server = createServer((request, response) => {
		let body = '';
		request.on('data', (chunk) => (body += chunk));
		request.on('end', () => {
			const parsed = JSON.parse(body);
			asked.push({ url: request.url, headers: request.headers, body: parsed });
			const turn = parsed.messages[0].content;
			const candidates = turn.includes('四格缩进')
				? [
						{ text: 'Python 代码一律用四个空格缩进。', quote: `「${RULE}」`, confidence: 'high' },
						{ text: '回答要先说好的。', quote: '好的，以后照这样做', confidence: 'high' },
						{ text: '喜欢短句。', quote: 'Python 都用', confidence: 'low' },
					]
				: [];
			response.writeHead(200, { 'content-type': 'application/json' });
			response.end(JSON.stringify({ type: 'message', role: 'assistant', content: [{ type: 'thinking', thinking: '…' }, { type: 'text', text: `\`\`\`json\n${JSON.stringify({ candidates })}\n\`\`\`` }], stop_reason: 'end_turn' }));
		});
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => new Promise((resolve) => server.close(resolve)));
	return { url: `http://127.0.0.1:${server.address().port}`, asked };
}

/** The Studio's settings and preferences (a fixture with a line already), conversations told of their turns. */
async function setUp(t, { settings = {}, minInterval } = {}) {
	const folder = await mkdtemp(join(tmpdir(), 'memory-suggest-'));
	const settingsFile = join(folder, '.studio-settings.json');
	const preferencesFile = join(folder, '.agents', 'memory', 'preferences.md');
	await writeFile(settingsFile, JSON.stringify(settings));
	const memory = new MemorySuggest({ settingsFile, preferencesFile, ...(minInterval !== undefined ? { minInterval } : {}) });
	/** Each turn's suggestions being found. */
	const finding = [];
	const sessions = new AgentSessions({ binFolder: join(folder, 'none'), env: process.env, afterTurn: (session, turn) => finding.push(memory.afterTurn(session, turn)) });
	t.after(async () => {
		sessions.closeAll();
		await rm(folder, { recursive: true, force: true });
	});
	/** `text` said in `session` (a new conversation if none): the suggestions found after it. */
	const say = async (text, session = null) => {
		const speaking = session ?? (await sessions.start({ agent, cwd: folder, env: { PATH: process.env.PATH } }));
		const before = finding.length;
		speaking.prompt(text);
		await new Promise((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error(`等不到这一轮结束：${text}`)), 5000);
			const stop = speaking.subscribe(() => {
				if (speaking.state !== 'idle') return;
				clearTimeout(timer);
				// The host told just after the turn is said to be over.
				setImmediate(() => {
					stop();
					resolve();
				});
			});
		});
		assert.equal(finding.length, before + 1, 'told of the turn');
		return { session: speaking, added: await finding.at(-1) };
	};
	return { folder, settingsFile, preferencesFile, memory, say };
}

const deepseek = (url) => ({ panelModels: { provider: 'claude-account', services: { deepseek: { apiKey: 'test-key', baseUrl: url } } } });

test('a preference said: one 记住这条？ after the turn, the author’s own words quoted; asked of DeepSeek’s fast model', async (t) => {
	const model = await fakeModel(t);
	const { say } = await setUp(t, { settings: deepseek(model.url) });
	const { session, added } = await say(RULE);
	assert.equal(added.length, 1, 'the quote of the AI’s words and the unsure one left out');
	assert.equal(added[0].quote, RULE);
	assert.equal(added[0].text, 'Python 代码一律用四个空格缩进。');
	assert.deepEqual(session.items.map((item) => item.kind), ['user', 'message', 'memory']);

	assert.equal(model.asked.length, 1);
	const [{ url, headers, body }] = model.asked;
	assert.equal(url, '/v1/messages');
	assert.equal(headers['x-api-key'], 'test-key');
	assert.equal(body.model, 'deepseek-flash');
	assert.match(body.messages[0].content, /<author>\n以后 Python 都用四格缩进/u);
	assert.match(body.messages[0].content, /<assistant>\n好的，以后照这样做。/u);
});

test('small talk, too short, or too soon after the last: the model not asked', async (t) => {
	const model = await fakeModel(t);
	const { say } = await setUp(t, { settings: deepseek(model.url) });
	assert.deepEqual((await say('你好，早上好呀')).added, []);
	assert.deepEqual((await say('你好')).added, []);
	assert.equal(model.asked.length, 0);

	// Asked once in a conversation; said again at once, not asked again.
	const { session } = await say(RULE);
	assert.equal(model.asked.length, 1);
	await say('以后 JavaScript 也用四格缩进', session);
	assert.equal(model.asked.length, 1);
});

test('记住: the line added to preferences.md as the file has them; 不用: taken out, not offered again', async (t) => {
	const model = await fakeModel(t);
	const { say, memory, preferencesFile, settingsFile } = await setUp(t, { settings: deepseek(model.url), minInterval: 0 });
	const { mkdir } = await import('node:fs/promises');
	await mkdir(join(preferencesFile, '..'), { recursive: true });
	await writeFile(preferencesFile, '# 作者的偏好\n\n- 2026-10-24 回复和说明一律用中文。');

	const first = await say(RULE);
	const kept = await memory.remember(first.session, first.added[0].id);
	assert.equal(kept.kept, true);
	assert.equal(first.session.items.at(-1).kept, true);
	const written = await readFile(preferencesFile, 'utf8');
	assert.match(written, /^# 作者的偏好\n\n- 2026-10-24 回复和说明一律用中文。\n- \d{4}-\d\d-\d\d Python 代码一律用四个空格缩进。（来源 [^；]+；已确认）\n$/u);
	// Remembered already: said again, not offered again (it is in the file), nor written twice.
	assert.deepEqual((await say(RULE)).added, []);
	await memory.remember(first.session, first.added[0].id);
	assert.equal(await readFile(preferencesFile, 'utf8'), written);

	// 不用, in a fixture without it.
	await writeFile(preferencesFile, '# 作者的偏好\n');
	const second = await say(RULE);
	assert.equal(second.added.length, 1);
	await memory.decline(second.session, second.added[0].id);
	assert.equal(second.session.items.some((item) => item.kind === 'memory'), false);
	assert.equal(await readFile(preferencesFile, 'utf8'), '# 作者的偏好\n');
	assert.ok(JSON.parse(await readFile(settingsFile, 'utf8')).memorySuggest.declined.length > 0);
	const asked = model.asked.length;
	assert.deepEqual((await say(RULE)).added, []);
	assert.equal(model.asked.length, asked + 1, 'asked, and what it found not offered');
});

test('no DeepSeek key, or turned off: it says nothing and asks no one', async (t) => {
	const model = await fakeModel(t);
	const none = await setUp(t, { settings: { panelModels: { services: { kimi: { apiKey: 'k' } } } } });
	assert.deepEqual((await none.say(RULE)).added, []);
	assert.deepEqual(await none.memory.shown(), { on: true, model: null });

	const off = await setUp(t, { settings: deepseek(model.url) });
	assert.deepEqual(await off.memory.set({ on: false }), { on: false, model: { service: 'DeepSeek', model: 'deepseek-flash' } });
	assert.deepEqual((await off.say(RULE)).added, []);
	assert.equal(model.asked.length, 0);
});

test('the cheap model: DeepSeek’s fast one, by Claude Code’s key or pi’s; never Kimi', () => {
	assert.equal(cheapModel({}), null);
	assert.deepEqual(cheapModel({ panelModels: { pi: { keys: { deepseek: 'pk' } } } }), { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/anthropic', apiKey: 'pk', keyStyle: 'x-api-key', model: 'deepseek-flash' });
	assert.equal(cheapModel({ panelModels: { services: { deepseek: { apiKey: 'ck', fast: 'deepseek-mini' } } } }).model, 'deepseek-mini');
	assert.equal(cheapModel({ panelModels: { services: { deepseek: { apiKey: 'ck', fast: 'kimi-k3' } } } }), null);
	assert.equal(cheapModel({ panelModels: { services: { kimi: { apiKey: 'k' } } } }), null);
});

test('what the model answers read as candidates: JSON in a fence or words around it; anything else, none', () => {
	assert.deepEqual(candidatesOf('好的：{"candidates":[{"text":"a","quote":"b","confidence":"high"}]}'), [{ text: 'a', quote: 'b', confidence: 'high' }]);
	assert.deepEqual(candidatesOf('{"candidates":[{"text":1}]}'), []);
	assert.deepEqual(candidatesOf('没有'), []);
	assert.deepEqual(candidatesOf('{broken'), []);
});
