import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { CODEX_KEY_ENV, CODEX_OWN, CODEX_PROVIDER, CodexServices, isCodexService } from './codex-services.mjs';
import { fakeResponses } from '../../../../tests/e2e/fake-agents/fake-responses.mjs';

async function settings(t) {
	const folder = await mkdtemp(join(tmpdir(), 'codex-services-'));
	t.after(() => rm(folder, { recursive: true, force: true }));
	const file = join(folder, '.retainnote-settings.json');
	return { file, services: new CodexServices(file) };
}

async function service(t, options) {
	const fake = await fakeResponses(options);
	t.after(() => fake.close());
	return fake;
}

test("Codex's own setting first: nothing given to Codex", async (t) => {
	const { services } = await settings(t);
	const shown = await services.shown();
	assert.equal(shown.last, CODEX_OWN);
	assert.deepEqual(shown.services, []);
	assert.deepEqual(await services.start(null), { env: {}, models: null });
	assert.deepEqual(await services.start(CODEX_OWN), { env: {}, models: null });
	assert.equal(isCodexService(CODEX_OWN), true);
	assert.equal(isCodexService('deepseek'), false);
});

test('a service tried as Codex talks to it: its models listed, a word asked of its Responses API, streamed', async (t) => {
	const { services } = await settings(t);
	const fake = await service(t, { key: 'sk-fake' });
	const checked = await services.check({ preset: 'custom', baseUrl: `${fake.base}/`, apiKey: 'sk-fake' });
	assert.deepEqual(checked, { ok: true, model: 'fake-model-1', answered: '好（fake-model-1）', models: ['fake-model-1', 'fake-model-2'] });
	assert.deepEqual(fake.log.map((entry) => `${entry.method} ${entry.path} ${entry.auth}`), ['GET /v1/models Bearer sk-fake', 'POST /v1/responses Bearer sk-fake']);
	// The model typed, asked.
	assert.equal((await services.check({ baseUrl: fake.base, apiKey: 'sk-fake', model: 'fake-model-2' })).model, 'fake-model-2');
	// Not saved by a check.
	assert.deepEqual((await services.shown()).services, []);
});

test('saved once Codex can use it: its key kept here and never shown, Codex given the service by its environment', async (t) => {
	const { file, services } = await settings(t);
	const fake = await service(t, { key: 'sk-fake' });
	const shown = await services.save({ preset: 'custom', name: '测试服务', baseUrl: fake.base, apiKey: ' sk-fake ', model: 'fake-model-2' });
	assert.equal(JSON.stringify(shown).includes('sk-fake'), false);
	const saved = shown.services[0];
	assert.equal(shown.last, saved.id, 'a new conversation begins on it');
	assert.equal(saved.hasKey, true);
	assert.deepEqual(saved.choices, ['fake-model-2', 'fake-model-1']);
	assert.match(await readFile(file, 'utf8'), /sk-fake/u);

	const started = await services.start(null);
	assert.deepEqual(JSON.parse(started.env.CODEX_CONFIG), { model: 'fake-model-2', model_providers: { [CODEX_PROVIDER]: { name: '测试服务', base_url: fake.base, wire_api: 'responses', env_key: CODEX_KEY_ENV } } });
	assert.equal(started.env.MODEL_PROVIDER, CODEX_PROVIDER);
	assert.equal(started.env[CODEX_KEY_ENV], 'sk-fake');
	assert.equal(started.env.CODEX_CONFIG.includes('sk-fake'), false, 'the key is in its variable alone');
	assert.deepEqual(started.models, { id: saved.id, name: '测试服务', choices: [{ value: 'fake-model-2', name: 'fake-model-2' }, { value: 'fake-model-1', name: 'fake-model-1' }] });
	// Another of its models, asked for; one it has not, its own instead.
	assert.equal(JSON.parse((await services.start(saved.id, 'fake-model-1')).env.CODEX_CONFIG).model, 'fake-model-1');
	assert.equal(JSON.parse((await services.start(saved.id, 'gpt-5.5')).env.CODEX_CONFIG).model, 'fake-model-2');
	// Another AI's service (Claude Code's) is not Codex's: the last used.
	assert.equal((await services.start('deepseek')).models?.id, saved.id);

	// Changed, its key left empty: the one saved kept.
	const renamed = await services.save({ id: saved.id, name: '改了名', apiKey: '' });
	assert.equal(renamed.services[0].name, '改了名');
	assert.equal((await services.start(saved.id)).env[CODEX_KEY_ENV], 'sk-fake');

	// Codex's own chosen for new conversations; the service still there for those on it.
	assert.equal((await services.use(CODEX_OWN)).last, CODEX_OWN);
	assert.deepEqual((await services.start(null)).models, null);
	assert.equal((await services.start(saved.id)).models?.id, saved.id);

	// Let go: a conversation on it is told so, not moved to another silently.
	await services.use(saved.id);
	const after = await services.remove(saved.id);
	assert.equal(after.last, CODEX_OWN);
	await assert.rejects(services.start(saved.id), /已经删掉了/u);
	assert.doesNotMatch(await readFile(file, 'utf8'), /sk-fake/u);
});

test('a service without the Responses API is said so plainly, and not saved', async (t) => {
	const { services } = await settings(t);
	const chatOnly = await service(t, { responses: false });
	await assert.rejects(services.check({ baseUrl: chatOnly.base, apiKey: 'k' }), /这家服务不支持 Responses 接口，Codex 用不了（POST \/v1\/responses 回答 404）/u);
	await assert.rejects(services.save({ baseUrl: chatOnly.base, apiKey: 'k' }), /不支持 Responses 接口/u);
	assert.deepEqual((await services.shown()).services, []);

	const whole = await service(t, { stream: false });
	await assert.rejects(services.check({ baseUrl: whole.base, apiKey: 'k' }), /不会一点一点地回答（stream），Codex 用不了/u);
});

test('a key refused, a model it has not, an address not there, a service with no models and none typed: each said', async (t) => {
	const { services } = await settings(t);
	const fake = await service(t, { key: 'sk-right' });
	await assert.rejects(services.check({ baseUrl: fake.base, apiKey: 'sk-wrong' }), /不认这个 key（401）：Incorrect API key provided/u);
	await assert.rejects(services.check({ baseUrl: fake.base, apiKey: 'sk-right', model: 'nope' }), /回答 404：The model `nope` does not exist（模型 nope）/u);
	const none = await service(t, { models: [] });
	await assert.rejects(services.check({ baseUrl: none.base }), /没有列出模型：填一个模型名再检查/u);
	await assert.rejects(services.check({ baseUrl: 'ftp://x' }), /http:\/\/ 或 https:\/\//u);
	await assert.rejects(services.check({ baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'k' }), /连不上/u);
	await assert.rejects(services.save({ id: 'codex-nothere', apiKey: 'k' }), /没有这个 Codex 服务/u);
});
