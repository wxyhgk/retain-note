import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { AiServices, OPENCODE_KEY_ENV, piProviderOf, piProvidersIn, presetOf } from './ai-services.mjs';
import { ModelMetadata, modelMetadataFile } from './model-metadata.mjs';

const day = 24 * 60 * 60 * 1000;
const mirror = 'https://models.opencode.ai/api.json';
const upstream = 'https://models.dev/api.json';
const model = {
	name: 'Shared Model', reasoning: true, tool_call: true, attachment: true,
	modalities: { input: ['text', 'image'], output: ['text'] },
	limit: { context: 90_000, output: 8_000 },
	cost: { input: 1, output: 3, cache_read: 0.1 },
};
const catalog = {
	deepseek: { api: 'https://api.deepseek.com', models: { listed: model, publicOnly: model } },
	relay: { api: 'https://relay.example/v1', models: { listed: { ...model, name: 'Relay Model', cost: { input: 2, output: 4 } } } },
};

async function files(t) {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-model-metadata-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const settings = join(root, 'settings.json');
	return { settings, cache: modelMetadataFile(settings) };
}

test('lookup uses local data while refresh is pending, falls back to upstream, and persists the last good catalog', async (t) => {
	const { cache } = await files(t);
	let now = day;
	const fetched = [];
	let release;
	const pending = new Promise((resolve) => { release = resolve; });
	const state = new ModelMetadata(cache, {
		now: () => now, bundled: async () => null,
		fetch: async (url, options) => {
			fetched.push(url);
			assert.deepEqual(options.headers, { accept: 'application/json' });
			return url === mirror ? pending : Response.json(catalog);
		},
	});
	const preset = presetOf('deepseek');
	const lookingUp = Promise.all([
		state.forService(preset.openai, preset, 'chat'), state.forService(preset.openai, preset, 'chat'),
	]);
	const [lookup] = await lookingUp;
	assert.equal(lookup('listed'), undefined);
	assert.deepEqual(fetched, [mirror]);
	release(new Response('blocked', { status: 503 }));
	assert.equal(await state.refresh(), true);
	assert.deepEqual(fetched, [mirror, upstream]);
	const good = await readFile(cache, 'utf8');
	assert.equal(JSON.parse(good).updatedAt, now);

	now += day + 1;
	let attempts = 0;
	const restarted = new ModelMetadata(cache, { now: () => now, fetch: async () => {
		attempts += 1;
		throw new Error('offline');
	} });
	assert.equal((await restarted.forService(preset.openai, preset, 'chat'))('listed').name, model.name);
	assert.equal(await restarted.refresh(), false);
	assert.equal(await restarted.refresh(), false);
	assert.equal(attempts, 2);
	assert.equal(await readFile(cache, 'utf8'), good);
});

test('shared metadata reaches OpenCode and Pi without growing their lists or borrowing another provider price', async (t) => {
	const { cache, settings } = await files(t);
	const metadata = new ModelMetadata(cache, { fetch: async () => Response.json(catalog) });
	await metadata.refresh();
	const services = new AiServices(settings, { modelMetadata: metadata });
	const { saved } = await services.configure({
		preset: 'deepseek', protocols: { chat: true }, apiKey: 'private-key', extraModels: ['listed', 'manual'],
	});
	const launched = await services.start('opencode', saved);
	const configured = JSON.parse(launched.env.OPENCODE_CONFIG_CONTENT).provider.retainnote;
	assert.deepEqual(configured.models, { listed: model, manual: { name: 'manual' } });
	assert.equal(configured.options.apiKey, '{env:RETAINNOTE_OPENCODE_API_KEY}');
	assert.equal(launched.env[OPENCODE_KEY_ENV], 'private-key');

	const [service] = (await services.kept()).services;
	const mainPi = piProviderOf(service, {}, await services.modelMetadataFor(service, 'pi'));
	const [, childPi] = (await piProvidersIn(settings, {}, new ModelMetadata(cache, { fetch: null })))[0];
	assert.deepEqual(childPi.models, mainPi.models);
	assert.deepEqual(mainPi.models[0], {
		id: 'listed', name: model.name, reasoning: true, input: ['text', 'image'],
		cost: { input: 1, output: 3, cacheRead: 0.1, cacheWrite: 0 }, contextWindow: 90_000, maxTokens: 8_000,
	});
	assert.deepEqual(mainPi.models.map(({ id }) => id), ['listed', 'manual']);

	const relay = { ...service, baseUrl: 'https://relay.example/v1' };
	assert.equal((await services.modelMetadataFor(relay, 'pi'))('listed').cost.input, 2);
	const unknown = { ...service, baseUrl: 'https://other.example/v1' };
	const lookup = await services.modelMetadataFor(unknown, 'pi');
	assert.equal(lookup('listed'), undefined);
	const pi = piProviderOf(unknown, { deepseek: { listed: { contextWindow: 90_000, cost: { input: 1 } } } }, lookup);
	assert.equal(pi.models[0].cost.input, 0);
	assert.equal(pi.models[0].contextWindow, 128_000);
});

test('on an offline first run, only matching installed Pi metadata can supply fallback fields', async (t) => {
	const { cache } = await files(t);
	const state = new ModelMetadata(cache, { fetch: null });
	const preset = presetOf('anthropic');
	const { getBuiltinModels } = await import('@earendil-works/pi-ai/providers/all');
	const native = getBuiltinModels('anthropic')[0];
	assert.ok(native);
	const lookup = await state.forService(preset.anthropic, preset, 'anthropic');
	assert.equal(lookup(native.id).limit.context, native.contextWindow);
	const relay = await state.forService('https://relay.example', preset, 'anthropic');
	assert.equal(relay(native.id), undefined);
});
