import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { AgentSessions } from '@blog/agents/agent-sessions.mjs';
import { LocaleSettings } from '../locale-settings.mjs';
import { EmbeddingSettings } from '../semantic/embedding-settings.mjs';
import { assembleAi, piBashSandboxEnabled } from './assemble.mjs';
import { AgentSettings } from './agent-settings.mjs';
import { AiSettings } from './ai-settings.mjs';

/** The AI put together in a folder of its own, as a browser test's server has it (`testing`). */
async function assembled(t) {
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
		programEnv: () => ({}),
		articleTitle: async () => null,
		warn: (message) => warned.push(message),
	});
	return { ai, root, warned };
}

test('put together: each part the routes are given, the conversations @blog/agents’ told as the RetainNote tells', async (t) => {
	const { ai } = await assembled(t);
	assert.deepEqual(Object.keys(ai.parts).sort(), ['aiMessages', 'aiUsage', 'automations', 'capabilities', 'chatDigest', 'chatFiling', 'chatLibrary', 'conversations', 'dailyBrief', 'inbox', 'interestFinder', 'markDesktopTurn', 'memory', 'memoryDream', 'memorySuggest', 'notifier', 'panel', 'panelModels', 'qq', 'settled', 'undoCapabilitySetting', 'hasCapabilitySettingUndo'].sort());
	for (const [name, part] of Object.entries(ai.parts)) assert.ok(part, name);
	assert.ok(ai.parts.conversations instanceof AgentSessions);
	assert.deepEqual(ai.parts.capabilities.packages().map(({ id }) => id), ['files', 'settings']);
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

test('the Pi OS shell sandbox is opt-in', () => {
	assert.equal(piBashSandboxEnabled({}), false);
	assert.equal(piBashSandboxEnabled({ RETAINNOTE_PI_BASH_SANDBOX: '0' }), false);
	assert.equal(piBashSandboxEnabled({ RETAINNOTE_PI_BASH_SANDBOX: '1' }), true);
});
