import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { AgentSessions } from '@blog/agents/agent-sessions.mjs';
import { TurnCheckpoints } from '@blog/agents/turn-checkpoints.mjs';
import { LocaleSettings } from '../locale-settings.mjs';
import { EmbeddingSettings } from '../semantic/embedding-settings.mjs';
import { assembleAi } from './assemble.mjs';
import { CapabilityRegistry } from '../capabilities/registry.mjs';
import { assembleNotify } from '../notify/assemble.mjs';
import { AGENT_PRESETS, AgentSettings } from './agent-settings.mjs';
import { AiSettings } from './ai-settings.mjs';

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function exists(path) {
	try {
		await access(path);
		return true;
	} catch {
		return false;
	}
}

/** The AI put together in a folder of its own, as a browser test's server has it (`testing`). */
async function assembled(t, programEnv = () => ({})) {
	const root = await mkdtemp(join(tmpdir(), 'assemble-ai-'));
	const blogRoot = join(root, 'blog');
	await mkdir(blogRoot);
	const settingsFile = join(root, '.retainnote-settings.json');
	const warned = [];
	// The main side's registry, as src/retainnote/server/modules/capabilities.mjs makes it: whether a capability may be used, asked of the AI.
	const capabilities = new CapabilityRegistry({ approve: (request) => ai.approveCapability(request) });
	const ai = assembleAi({
		projectRoot: root,
		blogRoot,
		settingsFile,
		testing: true,
		agentSettings: new AgentSettings(settingsFile, { env: {} }),
		aiSettings: new AiSettings(settingsFile, { env: {} }),
		localeSettings: new LocaleSettings(settingsFile),
		embeddingSettings: new EmbeddingSettings(settingsFile),
		main: { capabilities, articles: { list: async () => [], read: async () => null, readMacros: async () => ({}) }, drive: /** @type {any} */ ({ root: async () => null }), programEnv: () => programEnv(root) },
		warn: (message) => warned.push(message),
		notices: (shared) => assembleNotify({ projectRoot: root, blogRoot, settingsFile, testing: true, warn: (message) => warned.push(message), ...shared }),
	});
	// Its conversations closed before its folder is removed: removed while one was still writing there, the removal
	// failed, and node:test skips a test's cleanups after one that throws (they run in turn): the model service a test
	// started was left listening and kept this file's process, and the whole run of the server's tests, from ending.
	t.after(async () => {
		ai.stop();
		await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch((error) => console.warn(`[test] ${root}: ${error.message}`));
	});
	return { ai, root, warned, capabilities };
}

test('MCP forwarding is chosen per agent for newly prepared sessions without stopping a live session', async (t) => {
	const { ai, root } = await assembled(t, () => ({ RETAINNOTE_URL: 'http://127.0.0.1:4400' }));
	const { conversations } = ai.parts;
	const settings = new AgentSettings(join(root, '.retainnote-settings.json'), { env: {} });
	const adapter = fileURLToPath(new URL('../../../../tests/e2e/fake-agents/claude-agent-acp', import.meta.url));
	const log = join(root, 'mcp.jsonl');
	const start = async () => {
		const agent = (await settings.config()).list.find(({ id }) => id === 'claude');
		const options = { agent: { ...agent, acp: JSON.stringify(adapter) }, cwd: join(root, 'blog'), env: { PATH: process.env.PATH, FAKE_ACP_SESSION_LOG: log } };
		conversations.prepare(options);
		return conversations.start(options);
	};
	const original = await start();
	await settings.setMcpEnabled('claude', false);
	const disconnected = await start();
	assert.equal(original.state, 'idle');
	await settings.setMcpEnabled('claude', true);
	await start();
	assert.equal(disconnected.state, 'idle');
	const sessions = (await readFile(log, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
	assert.deepEqual(sessions.map(s => s.mcpServers.map(server => server.name)), [['retainnote'], [], ['retainnote']]);
});

test('ACP starts and restores compatible panel sessions with the RetainNote MCP configuration', async (t) => {
	const url = 'http://127.0.0.1:4400';
	const { ai, root } = await assembled(t, (notes) => ({ RETAINNOTE_URL: url, RETAINNOTE_NOTES_DIR: notes }));
	const { conversations } = ai.parts;
	const blog = join(root, 'blog');
	const log = join(root, 'acp-sessions.jsonl');
	const adapter = fileURLToPath(new URL('../../../../tests/e2e/fake-agents/claude-agent-acp', import.meta.url));
	const claude = AGENT_PRESETS.find(({ id }) => id === 'claude');
	const agent = { ...claude, acp: JSON.stringify(adapter) };
	const env = { PATH: process.env.PATH, FAKE_ACP_SESSION_LOG: log };
	const options = { agent, cwd: blog, env };
	conversations.prepare(options);
	const session = await conversations.start(options);
	assert.equal(session.state, 'idle');
	session.sleep();
	assert.equal(await conversations.wake(session, { agent, env }), session);
	assert.equal(session.state, 'idle');
	const other = await conversations.start({ ...options, agent: { id: 'custom', name: 'Custom', acp: agent.acp } });
	assert.equal(other.state, 'idle');

	const cwd = await realpath(blog);
	// Its delegation tools: the conversation it is of, with that conversation's token (the same each time it is started).
	const { delegationAccess } = ai.parts;
	const mcpServers = [{
		name: 'retainnote', command: process.execPath, args: [join(root, 'bin/retainnote-mcp.mjs')],
		env: [
			{ name: 'RETAINNOTE_URL', value: url },
			{ name: 'RETAINNOTE_MCP_PANEL_READ_ONLY', value: '1' },
			{ name: 'RETAINNOTE_BLOG_DIR', value: blog },
			{ name: 'RETAINNOTE_NOTES_DIR', value: root },
			{ name: 'RETAINNOTE_CONVERSATION', value: session.id },
			{ name: 'RETAINNOTE_DELEGATION_TOKEN', value: delegationAccess.tokenOf(session.id) },
		],
	}];
	assert.deepEqual((await readFile(log, 'utf8')).trim().split('\n').map((line) => JSON.parse(line)), [
		{ method: 'session/new', cwd, mcpServers },
		{ method: 'session/load', cwd, mcpServers },
		{ method: 'session/new', cwd, mcpServers: [] },
	]);
	assert.ok(delegationAccess.verify(session.id, delegationAccess.tokenOf(session.id)));
	assert.equal(delegationAccess.verify(other.id, delegationAccess.tokenOf(session.id)), false);
});

test('a completed ACP turn publishes an AI title to conversation subscribers', { timeout: 15_000 }, async (t) => {
	const { ai, root } = await assembled(t);
	const model = createServer(async (request, response) => {
		const chunks = [];
		for await (const chunk of request) chunks.push(chunk);
		const { system } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
		const title = system.includes('起一个能一眼认出的简短标题') ? { title: '能量与质量的关系' } : {};
		response.setHeader('content-type', 'application/json');
		response.end(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(title) }] }));
	});
	await new Promise((resolve) => model.listen(0, '127.0.0.1', resolve));
	t.after(() => new Promise((resolve) => {
		model.close(resolve);
		model.closeAllConnections();
	}));
	await writeFile(join(root, '.retainnote-settings.json'), JSON.stringify({
		panelModels: { services: { deepseek: { apiKey: 'fixture-key', baseUrl: `http://127.0.0.1:${model.address().port}` } } },
	}));

	const adapter = fileURLToPath(new URL('../../../../tests/e2e/fake-agents/claude-agent-acp', import.meta.url));
	const session = await ai.parts.conversations.start({
		agent: { id: 'claude', name: 'Claude', acp: JSON.stringify(adapter) },
		cwd: join(root, 'blog'),
		env: { PATH: process.env.PATH },
	});
	const title = Promise.withResolvers();
	const unsubscribe = session.subscribe((event) => {
		if (event.type === 'session' && event.session.titledBy === 'ai') title.resolve(event.session.title);
	});
	t.after(unsubscribe);
	session.prompt('几块');
	assert.equal(await title.promise, '能量与质量的关系');
});

test('put together: each part the routes are given, the conversations @blog/agents’ told as the RetainNote tells', async (t) => {
	const { ai, capabilities } = await assembled(t);
	assert.deepEqual(Object.keys(ai.parts).sort(), ['acpCatalog', 'aiMessages', 'aiUsage', 'answerFolds', 'answerRendering', 'assistant', 'automations', 'chatDigest', 'chatFiling', 'chatLibrary', 'conversations', 'dailyBrief', 'dailyTrial', 'deepseekAccount', 'delegationAccess', 'delegationToolsFor', 'delegations', 'groupChats', 'inbox', 'interestFinder', 'isDesktopTurn', 'markDesktopTurn', 'memory', 'memoryDream', 'memorySuggest', 'notifier', 'onPageStarted', 'opencode', 'opencodeCredentials', 'aiServices', 'panel', 'qq', 'settled', 'telegram', 'undoCapabilitySetting', 'hasCapabilitySettingUndo'].sort());
	for (const [name, part] of Object.entries(ai.parts)) assert.ok(part, name);
	assert.ok(ai.parts.conversations instanceof AgentSessions);
	assert.deepEqual(capabilities.packages().map(({ id }) => id), ['acp-agents', 'files', 'settings']);
	// A conversation's own tools beyond the notes' (pi's, and the others' by the MCP): delegating, and its timers.
	const tools = (await ai.parts.delegationToolsFor({ id: 'chat-test', agent: { id: 'pi', name: 'pi' } })).map((tool) => tool.name);
	for (const name of ['delegate_to_agent', 'get_delegation_status', 'cancel_delegation', 'set_timer', 'list_timers', 'cancel_timer']) assert.ok(tools.includes(name), name);
	ai.stop();
});

test('made, nothing written; started for the browser tests and stopped: no service asked, nothing said wrong', async (t) => {
	const { ai, root, warned } = await assembled(t);
	assert.deepEqual((await readdir(root)).sort(), ['blog']);
	ai.start();
	await new Promise((done) => setTimeout(done, 50));
	ai.stop();
	assert.deepEqual(warned, []);
});

test('stopping before the initial checkpoint delay leaves no snapshot repository', async (t) => {
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const { ai, root } = await assembled(t);
	ai.start();
	ai.parts.onPageStarted();
	ai.stop();
	t.mock.timers.tick(5000);
	t.mock.timers.reset();
	await wait(50);
	assert.equal(await exists(join(root, '.retainnote-cache', 'turn-checkpoints')), false);
});

test('the initial checkpoint runs only once across repeated starts', async (t) => {
	const originalTake = TurnCheckpoints.prototype.take;
	const calls = [];
	TurnCheckpoints.prototype.take = function () {
		calls.push(this.root);
		return Promise.resolve('tree');
	};
	t.after(() => { TurnCheckpoints.prototype.take = originalTake; });
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const { ai } = await assembled(t);
	ai.start();
	t.mock.timers.tick(10000);
	assert.equal(calls.length, 0, 'listening alone does not start the checkpoint scan');
	ai.parts.onPageStarted();
	t.mock.timers.tick(5000);
	ai.parts.onPageStarted();
	t.mock.timers.tick(5000);
	ai.stop();
	t.mock.timers.reset();
	assert.equal(calls.length, 1);
});
