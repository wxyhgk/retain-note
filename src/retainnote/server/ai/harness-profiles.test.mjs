import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { HarnessProfiles, memoryHarnessSecretStore } from './harness-profiles.mjs';

async function fixture(t) {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-harness-profiles-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const secretStore = memoryHarnessSecretStore();
	const profiles = new HarnessProfiles({ settingsFile: join(root, 'settings.json'), runtimeRoot: join(root, 'runtime'), secretStore });
	return { root, profiles, secretStore };
}

test('two Codex profiles keep separate keys, provider endpoints and runtime homes without saving secrets in settings', async (t) => {
	const { root, profiles } = await fixture(t);
	const one = await profiles.save({
		harness: 'codex', name: 'Codex OpenAI', provider: 'openai',
		baseUrl: 'https://api.openai.com/v1', model: 'gpt-5-codex', apiKey: 'secret-openai',
	});
	const two = await profiles.save({
		harness: 'codex', name: 'Codex Relay', provider: 'relay',
		baseUrl: 'https://relay.example/v1', model: 'gpt-5-codex-custom', apiKey: 'secret-relay',
	});

	assert.notEqual(one.id, two.id);
	assert.deepEqual((await profiles.list()).map(({ id, hasKey }) => [id, hasKey]), [[one.id, true], [two.id, true]]);
	assert.doesNotMatch(JSON.stringify(await profiles.list()), /secret-openai|secret-relay|secretRef/u);
	const saved = await readFile(join(root, 'settings.json'), 'utf8');
	assert.doesNotMatch(saved, /secret-openai|secret-relay/u);
	assert.match(saved, /secretRef/u);

	const firstRuntime = await profiles.runtime(one.id);
	const secondRuntime = await profiles.runtime(two.id);
	assert.notEqual(firstRuntime.configDir, secondRuntime.configDir);
	assert.equal(firstRuntime.env.CODEX_HOME, firstRuntime.configDir);
	assert.equal(firstRuntime.env.OPENAI_API_KEY, 'secret-openai');
	assert.equal(secondRuntime.env.OPENAI_API_KEY, 'secret-relay');
	const firstConfig = await readFile(join(firstRuntime.configDir, 'config.toml'), 'utf8');
	const secondConfig = await readFile(join(secondRuntime.configDir, 'config.toml'), 'utf8');
	assert.match(firstConfig, /base_url = "https:\/\/api\.openai\.com\/v1"/u);
	assert.match(secondConfig, /base_url = "https:\/\/relay\.example\/v1"/u);
	assert.doesNotMatch(firstConfig + secondConfig, /secret-openai|secret-relay/u);
	assert.equal((await stat(join(firstRuntime.configDir, 'config.toml'))).mode & 0o777, 0o600);
});

test('a Claude Code profile uses its own home and API environment with the key omitted from files', async (t) => {
	const { root, profiles } = await fixture(t);
	const profile = await profiles.save({
		harness: 'claude-code', name: 'Claude via DeepSeek', provider: 'deepseek',
		baseUrl: 'https://api.deepseek.com/anthropic', model: 'deepseek-chat', fastModel: 'deepseek-chat', keyStyle: 'bearer', apiKey: 'sk-test-secret',
	});
	const runtime = await profiles.runtime(profile.id);
	assert.equal(runtime.env.CLAUDE_CONFIG_DIR, runtime.configDir);
	assert.equal(runtime.env.ANTHROPIC_BASE_URL, 'https://api.deepseek.com/anthropic');
	assert.equal(runtime.env.ANTHROPIC_API_KEY, '');
	assert.equal(runtime.env.ANTHROPIC_AUTH_TOKEN, 'sk-test-secret');
	assert.deepEqual(await readdir(runtime.configDir), []);
	assert.equal((await stat(runtime.configDir)).mode & 0o777, 0o700);
	assert.doesNotMatch(await readFile(join(root, 'settings.json'), 'utf8'), /sk-test-secret/u);
});

test('updating rotates the credential reference and removing preserves native session files', async (t) => {
	const { root, profiles, secretStore } = await fixture(t);
	const original = await profiles.save({
		harness: 'codex', name: 'Codex lab', provider: 'lab',
		baseUrl: 'https://lab.example/v1', model: 'lab-coder', apiKey: 'old-secret',
	});
	const originalReference = JSON.parse(await readFile(join(root, 'settings.json'), 'utf8')).harnessProfiles[0].secretRef;
	const { configDir } = await profiles.runtime(original.id);
	await profiles.save({
		id: original.id, harness: 'codex', name: 'Codex lab', provider: 'lab',
		baseUrl: 'https://lab.example/v1', model: 'lab-coder', apiKey: 'new-secret',
	});
	const updatedReference = JSON.parse(await readFile(join(root, 'settings.json'), 'utf8')).harnessProfiles[0].secretRef;
	assert.notEqual(updatedReference, originalReference);
	assert.equal(await secretStore.get(originalReference), null);
	assert.equal((await profiles.runtime(original.id)).env.OPENAI_API_KEY, 'new-secret');
	await assert.rejects(profiles.save({ ...original, baseUrl: 'https://other.example/v1' }), { statusCode: 409 });
	await profiles.save({ ...original, name: 'Renamed' });
	assert.equal((await profiles.runtime(original.id)).env.OPENAI_API_KEY, 'new-secret');
	await profiles.remove(original.id);
	assert.deepEqual(await profiles.list(), []);
	assert.equal(await secretStore.get(updatedReference), null);
	assert.ok((await stat(configDir)).isDirectory());
	await assert.rejects(profiles.runtime(original.id), { statusCode: 404 });
	const neverLaunched = await profiles.save({
		harness: 'claude-code', name: 'Unused', provider: 'test',
		baseUrl: 'https://api.example/anthropic', model: 'test-model', apiKey: 'unused-secret',
	});
	assert.equal((await profiles.remove(neverLaunched.id)).removed, true);
});

test('rejects unsafe ids, unsupported harnesses, external cleartext endpoints and malformed URLs', async (t) => {
	const { profiles } = await fixture(t);
	const base = { harness: 'codex', name: 'local', provider: 'test', model: 'm', apiKey: 'k' };
	for (const bad of [
		{ ...base, id: '../escape', baseUrl: 'https://api.example/v1' },
		{ ...base, id: 'bad', baseUrl: 'http://api.example/v1' },
		{ ...base, id: 'bad', baseUrl: 'https://user:password@api.example/v1' },
		{ ...base, id: 'bad', baseUrl: 'https://api.example/v1?token=secret' },
		{ ...base, id: 'bad', baseUrl: 'file:///etc/passwd' },
		{ ...base, id: 'bad', harness: 'opencode', baseUrl: 'https://api.example/v1' },
	]) await assert.rejects(profiles.save(bad));
	const local = await profiles.save({ ...base, baseUrl: 'http://127.0.0.1:8000/v1' });
	assert.equal(local.baseUrl, 'http://127.0.0.1:8000/v1');
});
