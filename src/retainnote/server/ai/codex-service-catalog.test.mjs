import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { AiServices } from './ai-services.mjs';
import { CodexServiceCatalog } from './codex-service-catalog.mjs';

async function setup(t, options) {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-codex-service-test-'));
	// The adapter's subprocess may still hold CODEX_HOME briefly on Windows.
	t.after(() => rm(root, { force: true, recursive: true, maxRetries: 10, retryDelay: 200 }));
	const codexCatalog = new CodexServiceCatalog(join(root, 'catalogs'), options?.runtime);
	const services = new AiServices(join(root, 'settings.json'), { fetch: options?.fetch, codexCatalog });
	const { saved } = await services.configure({
		kind: 'codex', baseUrl: options.baseUrl ?? 'https://models.test/v1?tenant=example', apiKey: 'example-secret',
		protocols: { responses: true }, extraModels: ['manual-model'],
	});
	return { root, services, id: saved };
}

test('refresh recognizes provider formats and keeps the previous catalog on a failure', async (t) => {
	const asked = [];
	let reply = () => Response.json({ data: [{ id: 'vendor/gpt-5.5-custom', context_length: 65536 }] });
	const run = async (args) => {
		if (args[0] === '--version') return 'codex-cli 0.172.0';
		if (args.at(-1) === '--bundled') return JSON.stringify({ models: [{ slug: 'gpt-5.5', display_name: '5.5', context_window: 272000, visibility: 'list', supported_in_api: true }] });
		const file = JSON.parse(args.at(-1).slice('model_catalog_json='.length));
		return readFile(file, 'utf8');
	};
	const { services, id } = await setup(t, { runtime: { run }, fetch: async (url, options) => {
		asked.push([url, options.headers.authorization]);
		return reply();
	} });
	const first = await services.refresh(id, 'responses', 'codex');
	assert.equal(first.ok, true);
	assert.deepEqual(asked, [['https://models.test/v1/models?tenant=example&client_version=0.172.0', 'Bearer example-secret']]);
	assert.equal(first.services[0].codexCatalog.format, 'openai');
	assert.deepEqual(first.services[0].codexCatalog.models.map(({ slug, from, like }) => [slug, from, like]), [
		['vendor/gpt-5.5-custom', 'cloned', 'gpt-5.5'], ['manual-model', 'cloned', 'gpt-5.5'],
	]);
	const firstEnv = (await services.start('codex', id, 'vendor/gpt-5.5-custom')).env;
	const firstPath = JSON.parse(firstEnv.CODEX_CONFIG).model_catalog_json;
	const firstFile = await readFile(firstPath, 'utf8');
	assert.equal(JSON.parse(firstFile).models[0].context_window, 65536);
	assert.doesNotMatch(firstFile, /example-secret/u);

	reply = () => Response.json({ models: [{ slug: 'vendor-native', display_name: 'Vendor Native', context_window: 32000, base_instructions: 'untrusted upstream prompt' }, { slug: 'internal', visibility: 'hide' }] });
	const native = await services.refresh(id, 'responses', 'codex');
	assert.equal(native.services[0].codexCatalog.format, 'native');
	assert.equal(native.services[0].codexCatalog.models[0].name, 'Vendor Native');
	assert.equal(native.services[0].codexCatalog.models[0].from, 'native');
	const nativePath = JSON.parse((await services.start('codex', id)).env.CODEX_CONFIG).model_catalog_json;
	assert.notEqual(nativePath, firstPath);
	const nativeFile = await readFile(nativePath, 'utf8');
	assert.doesNotMatch(nativeFile, /untrusted upstream prompt/u);

	reply = () => Response.json({ error: { message: 'invalid key' } }, { status: 401 });
	assert.equal((await services.refresh(id, 'responses', 'codex')).code, 'unauthorized');
	assert.equal((await services.shown()).services[0].codexCatalog.error.code, 'unauthorized');
	assert.equal(JSON.parse((await services.start('codex', id)).env.CODEX_CONFIG).model_catalog_json, nativePath);
	assert.equal(await readFile(nativePath, 'utf8'), nativeFile);

	const other = await services.configure({ kind: 'codex', baseUrl: 'https://models.test/v1?tenant=example', apiKey: 'second-secret', protocols: { responses: true } });
	reply = () => Response.json({ data: [{ id: 'other-model' }] });
	assert.equal((await services.refresh(other.saved, 'responses', 'codex')).ok, true);
	const otherLaunch = await services.start('codex', other.saved);
	assert.notEqual(JSON.parse(otherLaunch.env.CODEX_CONFIG).model_catalog_json, nativePath);
	assert.deepEqual(otherLaunch.models.choices.map(({ value }) => value), ['other-model']);
	assert.equal(asked.at(-1)[1], 'Bearer second-secret');
	assert.equal(JSON.parse((await services.start('codex', id)).env.CODEX_CONFIG).model_catalog_json, nativePath);

	await services.configure({ id, codexCatalog: 'builtin' });
	assert.equal(JSON.parse((await services.start('codex', id)).env.CODEX_CONFIG).model_catalog_json, undefined);
});

test('installed Codex ACP lists the published provider models at session startup', { timeout: 20_000 }, async (t) => {
	const { root, services, id } = await setup(t, {
		baseUrl: 'http://127.0.0.1:1/v1',
		fetch: async () => Response.json({ data: [{ id: 'merchant-coder', context_window: 32768 }] }),
	});
	const result = await services.refresh(id, 'responses', 'codex');
	assert.equal(result.ok, true, result.why);
	const { env } = await services.start('codex', id, 'merchant-coder');
	// Invoke the installed adapter directly, including on Windows where .bin uses a cmd shim.
	const child = spawn(process.execPath, [fileURLToPath(import.meta.resolve('@agentclientprotocol/codex-acp'))], {
		windowsHide: true,
		env: { PATH: process.env.PATH, HOME: root, CODEX_HOME: root, ...env },
		stdio: ['pipe', 'pipe', 'ignore'],
	});
	const closed = new Promise((resolve) => child.once('close', resolve));
	const stop = setTimeout(() => child.kill(), 10_000);
	const send = (id, method, params) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
	const lines = createInterface({ input: child.stdout });
	try {
		send(1, 'initialize', { protocolVersion: 1, clientCapabilities: {} });
		for await (const line of lines) {
			const response = JSON.parse(line);
			assert.equal(response.error, undefined);
			if (response.id === 1) send(2, 'session/new', { cwd: root, mcpServers: [] });
			if (response.id !== 2) continue;
			const model = response.result.configOptions.find((option) => option.category === 'model');
			assert.equal(model.currentValue, 'merchant-coder');
			assert.deepEqual(model.options.map((option) => option.value), ['merchant-coder', 'manual-model']);
			return;
		}
		assert.fail('Codex ACP closed before returning session options');
	} finally {
		child.stdin.end();
		await closed;
		clearTimeout(stop);
	}
});
