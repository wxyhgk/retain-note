import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { pluginRoutes } from '../routes/plugins.mjs';
import { CapabilitySettings } from './package-settings.mjs';
import { CapabilityRegistry } from './registry.mjs';

async function fixture(t) {
	const dir = await mkdtemp(join(tmpdir(), 'retainnote-capability-settings-'));
	t.after(() => rm(dir, { recursive: true, force: true }));
	return join(dir, 'settings.json');
}

test('the package settings endpoint is read-only remotely and local changes survive restart', async (t) => {
	const file = await fixture(t);
	await writeFile(file, JSON.stringify({ locale: 'system', capabilities: { retained: 1 } }));
	const capabilitySettings = new CapabilitySettings(file);
	const capabilities = new CapabilityRegistry();
	const definition = { id: 'example', version: 1, operations: { read: {
		description: 'Read',
		access: 'read',
		inputSchema: { type: 'object', properties: {}, additionalProperties: false },
		execute: () => 'ok',
	} } };
	capabilities.register(definition);

	const routes = new Map();
	const api = Object.fromEntries(['get', 'put'].map((method) => [method, (path, run) => routes.set(`${method} ${path}`, run)]));
	pluginRoutes({ ...api, route() {} }, { capabilities, capabilitySettings });
	const local = { request: { headers: {} } };
	const remote = { request: { headers: { 'x-retainnote-remote': '1' } } };
	const packages = routes.get('get /capability-packages');
	const toggle = (context, args) => routes.get('put /capability-packages')({ ...context, json: async () => args });
	assert.equal(packages(remote).canManage, false);
	await assert.rejects(toggle(remote, { id: 'example', enabled: false }), { statusCode: 403 });
	assert.equal(await capabilities.invoke('example.read'), 'ok');
	await assert.rejects(toggle(local, { id: 'invalid', enabled: true }), { statusCode: 404 });
	await assert.rejects(toggle(local, { id: 'example', enabled: 'false' }), { statusCode: 400 });
	assert.deepEqual(await toggle(local, { id: 'example', enabled: false }), { packages: [{ id: 'example', version: 1, enabled: false }], canManage: true });
	await assert.rejects(capabilities.invoke('example.read'), { code: 'unavailable' });
	assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { locale: 'system', capabilities: { retained: 1, disabled: ['example'] } });
	const restored = new CapabilityRegistry({ disabled: await new CapabilitySettings(file).disabled() });
	restored.register(definition);
	assert.deepEqual(restored.list(), []);

	await Promise.all([
		toggle(local, { id: 'example', enabled: true }),
		toggle(local, { id: 'example', enabled: false }),
		toggle(local, { id: 'example', enabled: true }),
	]);
	assert.deepEqual(await capabilitySettings.disabled(), []);
	assert.equal(await capabilities.invoke('example.read'), 'ok');
});

test('a rejected settings write leaves availability unchanged', async (t) => {
	const file = await fixture(t);
	await writeFile(file, 'incomplete JSON');
	const settings = new CapabilitySettings(file);
	const registry = new CapabilityRegistry();
	let changed = false;
	registry.setEnabled = () => { changed = true; };
	await assert.rejects(settings.setEnabled(registry, 'example', false), { name: 'SettingsFileError' });
	assert.equal(changed, false);
});
