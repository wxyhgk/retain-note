import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { AgentSessions } from '@blog/agents/agent-sessions.mjs';
import { TurnCheckpoints } from '@blog/agents/turn-checkpoints.mjs';
import { LocaleSettings } from '../locale-settings.mjs';
import { EmbeddingSettings } from '../semantic/embedding-settings.mjs';
import { assembleAi } from './assemble.mjs';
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
	t.after(() => rm(root, { recursive: true, force: true }));
	const blogRoot = join(root, 'blog');
	await mkdir(blogRoot);
	const settingsFile = join(root, '.retainnote-settings.json');
	const warned = [];
	const ai = assembleAi({
		projectRoot: root,
		blogRoot,
		settingsFile,
		testing: true,
		agentSettings: new AgentSettings(settingsFile, { env: {} }),
		aiSettings: new AiSettings(settingsFile, { env: {} }),
		localeSettings: new LocaleSettings(settingsFile),
		embeddingSettings: new EmbeddingSettings(settingsFile),
		drive: /** @type {any} */ ({ root: async () => null }),
		programEnv: () => programEnv(root),
		articleTitle: async () => null,
		warn: (message) => warned.push(message),
	});
	return { ai, root, warned };
}

test('ACP starts and restores compatible panel sessions with the RetainNote MCP configuration', async (t) => {
	const url = 'http://127.0.0.1:4400';
	const { ai, root } = await assembled(t, (notes) => ({ RETAINNOTE_URL: url, RETAINNOTE_NOTES_DIR: notes }));
	t.after(() => ai.stop());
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
	const mcpServers = [{
		name: 'retainnote', command: process.execPath, args: [join(root, 'bin/retainnote-mcp.mjs')],
		env: [
			{ name: 'RETAINNOTE_URL', value: url },
			{ name: 'RETAINNOTE_MCP_PANEL_READ_ONLY', value: '1' },
			{ name: 'RETAINNOTE_BLOG_DIR', value: blog },
			{ name: 'RETAINNOTE_NOTES_DIR', value: root },
		],
	}];
	assert.deepEqual((await readFile(log, 'utf8')).trim().split('\n').map((line) => JSON.parse(line)), [
		{ method: 'session/new', cwd, mcpServers },
		{ method: 'session/load', cwd, mcpServers },
		{ method: 'session/new', cwd, mcpServers: [] },
	]);
});

test('put together: each part the routes are given, the conversations @blog/agents’ told as the RetainNote tells', async (t) => {
	const { ai } = await assembled(t);
	assert.deepEqual(Object.keys(ai.parts).sort(), ['acpCatalog', 'aiMessages', 'aiUsage', 'answerFolds', 'automations', 'capabilities', 'capabilityAudit', 'chatDigest', 'chatFiling', 'chatLibrary', 'conversations', 'dailyBrief', 'deepseekAccount', 'delegations', 'inbox', 'interestFinder', 'markDesktopTurn', 'memory', 'memoryDream', 'memorySuggest', 'notifier', 'onPageStarted', 'opencode', 'opencodeCredentials', 'panel', 'panelModels', 'qq', 'settled', 'undoCapabilitySetting', 'hasCapabilitySettingUndo'].sort());
	for (const [name, part] of Object.entries(ai.parts)) assert.ok(part, name);
	assert.ok(ai.parts.conversations instanceof AgentSessions);
	assert.deepEqual(ai.parts.capabilities.packages().map(({ id }) => id), ['acp-agents', 'files', 'settings']);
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
