import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { acpCatalogProfile, AgentSettings, profileOf } from './agent-settings.mjs';

async function folder(t) {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-agents-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	return root;
}

test('pi first and the default; Claude Code and Codex in the panel only once on, or when conversations were had with them', async (t) => {
	const file = join(await folder(t), 'settings.json');
	const settings = new AgentSettings(file, { env: {} });
	const fresh = await settings.config();
	assert.deepEqual(fresh.list.map((agent) => agent.id), ['pi', 'claude', 'codex', 'deepseek-harness', 'opencode']);
	assert.deepEqual(fresh.listed.map((agent) => agent.id), ['pi', 'deepseek-harness', 'opencode']);
	// A new conversation's AI: OpenCode (on by default: free, no login).
	assert.equal(fresh.default, 'opencode');
	// Nothing said yet: those the author has talked to are on.
	assert.deepEqual((await settings.config(async () => ['pi', 'codex', 'codex'])).listed.map((agent) => agent.id), ['pi', 'codex', 'deepseek-harness', 'opencode']);
	// Said: as said, whatever was talked to.
	const shown = await settings.set({ on: ['claude'] });
	assert.deepEqual(shown.agents.map(({ id, on }) => [id, on]), [['claude', true], ['codex', false], ['deepseek-harness', false], ['opencode', false]]);
	assert.deepEqual((await settings.config(() => ['codex'])).listed.map((agent) => agent.id), ['pi', 'claude']);
	assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).agents, { on: ['claude'] });
	await assert.rejects(settings.set({ on: ['pi'] }), /无效/u);
});

test('saved before (the terminal’s and Alt+Enter’s command lines): an AI added with an adapter kept, the rest let be', async (t) => {
	const file = join(await folder(t), 'settings.json');
	await writeFile(file, JSON.stringify({ agents: { default: 'claude', list: [
		{ id: 'claude', name: 'Claude', launch: 'claude', run: 'claude -p {prompt}', resume: 'claude -p --continue {prompt}' },
		{ id: 'omp', name: 'omp', launch: 'omp', run: 'omp -p {prompt}', resume: 'omp -p -c {prompt}', acp: 'omp-acp --stdio' },
		{ id: 'old', name: 'old', launch: 'old', run: 'old {prompt}', resume: 'old {prompt}' },
	] } }));
	const known = await new AgentSettings(file, { env: {} }).config();
	assert.deepEqual(known.listed.map((agent) => agent.id), ['pi', 'deepseek-harness', 'opencode', 'omp']);
	assert.match(known.listed.find(({ id }) => id === 'deepseek-harness').acp, /retainnote-deepseek-harness-acp/u);
	// The old default was Alt+Enter's: let go (OpenCode's now, on by default).
	assert.equal(known.default, 'opencode');
});

test('the browser tests: the stand-in adapters by their path, Claude on and talked to first', async (t) => {
	const file = join(await folder(t), 'settings.json');
	const known = await new AgentSettings(file, { env: { RETAINNOTE_TERMINAL_AGENT_DIR: '/fakes', RETAINNOTE_AGENTS_ON: 'claude,codex' } }).config();
	assert.equal(known.default, 'claude');
	assert.deepEqual(known.listed.map((agent) => agent.acp), ['pi-acp', 'claude-agent-acp', 'codex-acp'].map(name => join('/fakes', name)));
});

test('agent runtime profiles use declared compatibility and safe defaults for unknown ACP commands', async (t) => {
	const file = join(await folder(t), 'settings.json');
	await writeFile(file, JSON.stringify({ agents: { list: [
		{ id: 'legacy-custom', name: 'Legacy custom', acp: 'legacy-agent-acp', supportsMcpServers: true },
		{ id: 'codex-acp', name: 'Codex adapter', acp: 'codex-acp --stdio', supportsMcpServers: false, service: 'native' },
		{ id: 'custom-no-mcp', name: 'Custom safe', acp: 'safe-acp --stdio' },
	] } }));
	const { list } = await new AgentSettings(file, { env: {} }).config();
	const agents = new Map(list.map((agent) => [agent.id, agent]));
	assert.deepEqual(profileOf(agents.get('pi')), { service: 'pi', supportsMcpServers: false, shellSandbox: true });
	assert.deepEqual(profileOf(agents.get('claude')), { service: 'claude', supportsMcpServers: true, shellSandbox: false });
	assert.deepEqual(profileOf(agents.get('codex')), { service: 'native', supportsMcpServers: true, shellSandbox: false });
	assert.deepEqual(profileOf(agents.get('deepseek-harness')), { service: 'native', supportsMcpServers: true, shellSandbox: false });
	assert.deepEqual(profileOf(agents.get('legacy-custom')), { service: 'native', supportsMcpServers: false, shellSandbox: false });
	assert.deepEqual(profileOf(agents.get('codex-acp')), { service: 'native', supportsMcpServers: true, shellSandbox: false });
	assert.deepEqual(profileOf(agents.get('custom-no-mcp')), { service: 'native', supportsMcpServers: false, shellSandbox: false });
});

test('ACP catalog compatibility is trusted metadata with unknown agents disabled', () => {
	assert.deepEqual(acpCatalogProfile('codex-acp'), {
		acceptsMcpServers: true, deliversMcpServers: true, supportsMcpServers: true, verified: true,
	});
	assert.deepEqual(acpCatalogProfile('openclaw-acp'), {
		acceptsMcpServers: false, deliversMcpServers: false, supportsMcpServers: false, verified: true,
	});
	assert.deepEqual(acpCatalogProfile('pi-acp'), {
		acceptsMcpServers: true, deliversMcpServers: false, supportsMcpServers: false, verified: true,
	});
	assert.deepEqual(acpCatalogProfile('cline'), {
		acceptsMcpServers: true, deliversMcpServers: false, supportsMcpServers: false, verified: true,
	});
	assert.deepEqual(acpCatalogProfile('unknown-agent'), {
		acceptsMcpServers: false, deliversMcpServers: false, supportsMcpServers: false, verified: false,
	});
});

test('an approved ACP catalog entry can be registered dynamically and appears in the next agent listing', async (t) => {
	const file = join(await folder(t), 'settings.json');
	await writeFile(file, JSON.stringify({ agents: { on: ['codex'] } }));
	const settings = new AgentSettings(file, { env: {} });
	const connected = await settings.addCustom({
		id: 'gemini-acp', name: 'Gemini', acp: 'npx --yes @example/gemini-acp@1.2.0',
		service: 'native', supportsMcpServers: true,
	});
	assert.equal(connected.supportsMcpServers, false);
	assert.ok((await settings.config()).list.some(({ id }) => id === 'gemini-acp'));
	assert.ok((await settings.config()).listed.some(({ id }) => id === 'gemini-acp'));
	assert.deepEqual((await settings.shown()).agents.find(({ id }) => id === 'gemini-acp'), {
		id: 'gemini-acp', name: 'Gemini', install: '', on: true,
	});
	assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).agents.list[0], {
		id: 'gemini-acp', name: 'Gemini', acp: 'npx --yes @example/gemini-acp@1.2.0',
		service: 'native', supportsMcpServers: false,
	});
	assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).agents.on, ['codex', 'gemini-acp']);
	await settings.set({ on: [] });
	assert.ok(!(await settings.config()).listed.some(({ id }) => id === 'gemini-acp'));
	await settings.set({ on: ['gemini-acp'] });
	assert.ok((await settings.config()).listed.some(({ id }) => id === 'gemini-acp'));
	await assert.rejects(settings.addCustom({ id: 'pi', name: 'pi clone', acp: 'pi-acp' }), { statusCode: 409 });
});

test('approved ACP distribution metadata survives settings reload and exposes runtime requirements', async (t) => {
	const file = join(await folder(t), 'settings.json');
	const settings = new AgentSettings(file, { env: {} });
	const distribution = {
		kind: 'uvx', package: 'science-agent==2.4.1', version: '2.4.1', args: ['--stdio'],
		source: 'custom', uvRequired: '0.6.12',
	};
	await settings.addCustom({
		id: 'science-agent', name: 'Science Agent', acp: 'uvx --from science-agent==2.4.1 science-agent --stdio',
		distribution, description: 'A custom ACP package', repository: 'https://example.org/science-agent',
	});
	const registered = (await new AgentSettings(file, { env: {} }).config()).list.find(({ id }) => id === 'science-agent');
	assert.equal(registered.supportsMcpServers, false);
	assert.deepEqual(registered.distribution, distribution);
	assert.equal(registered.uvRequired, '0.6.12');
	const shown = (await settings.shown()).agents.find(({ id }) => id === 'science-agent');
	assert.deepEqual(shown.distribution, distribution);
	// What it says of itself, for where it is set up.
	assert.equal(shown.description, 'A custom ACP package');
	assert.equal(shown.repository, 'https://example.org/science-agent');
	assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).agents.list[0].distribution, distribution);
});

test('custom distribution metadata rejects floating package versions and mismatched runtime requirements', async (t) => {
	const file = join(await folder(t), 'settings.json');
	const settings = new AgentSettings(file, { env: {} });
	for (const distribution of [
		{ kind: 'npx', package: 'science-agent@latest', version: '1.0.0', source: 'custom' },
		{ kind: 'npx', package: 'science-agent@1.0.1', version: '1.0.0', source: 'custom' },
		{ kind: 'npx', package: 'science-agent@1.0.0', version: '1.0.0', source: 'custom', uvRequired: '0.6.0' },
	]) {
		await assert.rejects(settings.addCustom({
			id: 'science-agent', name: 'Science Agent', acp: 'npx --yes science-agent@1.0.0', distribution,
		}));
	}
});

test('a turn cut off by a restart is gone on with unless turned off; turning it off leaves which AIs are on as they were', async (t) => {
	const file = join(await folder(t), 'settings.json');
	const settings = new AgentSettings(file, { env: {} });
	assert.equal(await settings.goOnAfterRestart(), true);
	assert.equal((await settings.shown()).goOnAfterRestart, true);
	await settings.set({ on: ['codex'] });
	const shown = await settings.set({ goOnAfterRestart: false });
	assert.equal(shown.goOnAfterRestart, false);
	assert.deepEqual(shown.agents.map(({ id, on }) => [id, on]), [['claude', false], ['codex', true], ['deepseek-harness', false], ['opencode', false]]);
	assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).agents, { on: ['codex'], goOnAfterRestart: false });
	await assert.rejects(settings.set({ goOnAfterRestart: 'no' }), /只能打开或关掉/u);
	await assert.rejects(settings.set({}), /无效/u);
});

test('DeepSeek Harness ACP uses the account route and the shared Harness credential home', async (t) => {
	const file = join(await folder(t), 'settings.json');
	const settings = new AgentSettings(file, { env: {} });
	const agent = (await settings.config()).list.find(({ id }) => id === 'deepseek-harness');
	assert.ok(agent);
	assert.match(agent.acp, /retainnote-deepseek-harness-acp/u);
	const launcher = await readFile(new URL('../../../../bin/retainnote-deepseek-harness-acp.mjs', import.meta.url), 'utf8');
	const profile = await readFile(new URL('./deepseek-harness-acp.patch.yml', import.meta.url), 'utf8');
	assert.match(launcher, /DSH_HOME: process\.env\.DSH_HOME \|\| join\(homedir\(\), '\.dsh'\)/u);
	assert.match(launcher, /--profile', 'acp', '--patch'/u);
	assert.match(profile, /provider: deepseek-account/u);
	assert.doesNotMatch(profile, /apiKeyEnv|DEEPSEEK_API_KEY/u);
});

test('新对话默认用: the author’s choice of those in the panel; none chosen, OpenCode when on, else pi', async (t) => {
	const file = join(await folder(t), 'settings.json');
	const settings = new AgentSettings(file, { env: {} });
	assert.equal((await settings.config()).default, 'opencode');
	assert.equal((await settings.shown()).panelDefault, 'opencode');
	// Chosen: kept, and said.
	const shown = await settings.set({ panelDefault: 'deepseek-harness' });
	assert.equal(shown.panelDefault, 'deepseek-harness');
	assert.equal(JSON.parse(await readFile(file, 'utf8')).agents.panelDefault, 'deepseek-harness');
	// Not one in the panel: refused.
	await assert.rejects(settings.set({ panelDefault: 'codex' }), /默认的 AI/u);
	await assert.rejects(settings.set({ panelDefault: 'nobody' }), /默认的 AI/u);
	// The one chosen turned off: OpenCode again while it is on; OpenCode off too: pi.
	await settings.set({ on: ['opencode'] });
	assert.equal((await settings.config()).default, 'opencode');
	await settings.set({ on: [] });
	assert.equal((await settings.config()).default, 'pi');
	// pi chosen: pi, OpenCode on or not.
	await settings.set({ on: ['opencode'], panelDefault: 'pi' });
	assert.equal((await settings.config()).default, 'pi');
});
