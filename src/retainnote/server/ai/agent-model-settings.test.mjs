import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { AgentModelSettings } from './agent-model-settings.mjs';

async function temporaryHome(t) {
	const home = await mkdtemp(join(tmpdir(), 'retainnote-agent-models-'));
	t.after(() => rm(home, { recursive: true, force: true }));
	return home;
}

function chatResponse() {
	return new Response(JSON.stringify({ choices: [{ message: { content: '好' } }] }), {
		status: 200,
		headers: { 'content-type': 'application/json' },
	});
}

test('Qwen model setup verifies once, replaces the same endpoint, preserves other providers and omits keys from reads', async (t) => {
	const home = await temporaryHome(t);
	const path = join(home, '.qwen', 'settings.json');
	const secret = 'qwen-test-secret';
	await import('node:fs/promises').then(({ mkdir }) => mkdir(join(home, '.qwen'), { recursive: true }));
	await writeFile(path, JSON.stringify({
		env: { OLD_KEY: 'existing-secret', KEEP: 'keep-value' },
		model: { name: 'old-model', baseUrl: 'https://old.example/v1', reasoningEffort: 'medium' },
		modelProviders: { openai: [
			{ id: 'old-provider', name: 'old', baseUrl: 'https://old.example/v1', wireApi: 'responses', envKey: 'OLD_KEY' },
			{ id: 'replace-me', name: 'old qwen', baseUrl: 'https://api.example/v1', wireApi: 'responses', envKey: 'OLD_PROVIDER_KEY', generationConfig: { temperature: 0.2 } },
		] },
		mcpServers: { keep: { command: 'stay' } },
	}));
	const requests = [];
	const settings = new AgentModelSettings({
		home,
		fetch: async (url, init) => {
			requests.push({ url: String(url), key: new Headers(init.headers).get('authorization') });
			return chatResponse();
		},
	});
	const result = await settings.setModel({
		agentId: 'qwen-code', name: 'laoyou', baseUrl: 'https://api.example/v1/', apiKey: secret, model: 'qwen4-35b-a3b',
	});
	assert.equal(result.wrote, 'replaced');
	assert.equal(result.protocol, 'chat');
	assert.equal(result.verified, true);
	assert.equal(result.verifiedModel, 'qwen4-35b-a3b');
	assert.equal(result.existing, 'replace-me');
	assert.doesNotMatch(JSON.stringify(result), new RegExp(secret));
	assert.deepEqual(requests.map(({ key }) => key), ['Bearer ' + secret, 'Bearer ' + secret]);

	const saved = JSON.parse(await readFile(path, 'utf8'));
	assert.equal(saved.model.name, 'qwen4-35b-a3b');
	assert.equal(saved.model.baseUrl, 'https://api.example/v1');
	assert.equal(saved.model.reasoningEffort, 'medium');
	assert.equal(saved.modelProviders.openai.length, 2);
	assert.deepEqual(saved.modelProviders.openai[1], {
		id: 'replace-me', name: 'laoyou', baseUrl: 'https://api.example/v1', wireApi: 'chat-completions',
		envKey: 'OLD_PROVIDER_KEY', generationConfig: { temperature: 0.2 },
	});
	assert.equal(saved.env.OLD_PROVIDER_KEY, secret);
	assert.equal(saved.env.OLD_KEY, 'existing-secret');
	assert.equal(saved.env.KEEP, 'keep-value');
	assert.deepEqual(saved.mcpServers, { keep: { command: 'stay' } });
	assert.ok((await readdir(join(home, '.qwen'))).some((name) => name.endsWith('.bak')));

	const listed = await settings.list();
	assert.deepEqual(listed, [{
		id: 'qwen-code',
		managed: false,
		modelConfig: { file: '~/.qwen/settings.json', path: 'modelProviders.openai' },
		services: [
			{ baseUrl: 'https://old.example/v1', model: 'old-provider', protocol: 'responses', default: false },
			{ baseUrl: 'https://api.example/v1', model: 'qwen4-35b-a3b', protocol: 'chat', default: true },
		],
	}]);
	assert.doesNotMatch(JSON.stringify(listed), /existing-secret|qwen-test-secret/u);

	const repeated = await settings.setModel({ agentId: 'qwen-code', name: 'laoyou', baseUrl: 'https://api.example/v1', model: 'qwen4-35b-a3b' });
	assert.equal(repeated.wrote, 'replaced');
	assert.equal(JSON.parse(await readFile(path, 'utf8')).modelProviders.openai.length, 2);
	assert.equal(requests.length, 4);
});

test('Qwen model setup leaves config alone when probing fails or the settings file is unsafe', async (t) => {
	const home = await temporaryHome(t);
	const folder = join(home, '.qwen');
	const path = join(folder, 'settings.json');
	await import('node:fs/promises').then(({ mkdir }) => mkdir(folder, { recursive: true }));
	const initial = JSON.stringify({ modelProviders: { openai: [] } });
	await writeFile(path, initial);
	const refused = new AgentModelSettings({ home, fetch: async () => new Response('Forbidden', { status: 403 }) });
	await assert.rejects(refused.setModel({ agentId: 'qwen-code', baseUrl: 'https://api.example/v1', apiKey: 'secret', model: 'm' }), { code: 'unauthorized' });
	assert.equal(await readFile(path, 'utf8'), initial);
	await assert.rejects(refused.setModel({ agentId: 'other', baseUrl: 'https://api.example/v1', apiKey: 'secret', model: 'm' }), { code: 'agent_writer_unavailable' });

	const linkHome = await temporaryHome(t);
	const target = join(linkHome, 'outside.json');
	const linkFolder = join(linkHome, '.qwen');
	await import('node:fs/promises').then(({ mkdir }) => mkdir(linkFolder, { recursive: true }));
	await writeFile(target, initial);
	await symlink(target, join(linkFolder, 'settings.json'));
	const linked = new AgentModelSettings({ home: linkHome, fetch: async () => chatResponse() });
	await assert.rejects(linked.setModel({ agentId: 'qwen-code', baseUrl: 'https://api.example/v1', apiKey: 'secret', protocol: 'chat', model: 'm' }), { code: 'unsafe_agent_config' });
	assert.equal(await readFile(target, 'utf8'), initial);
});
