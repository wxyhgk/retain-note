import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { test } from 'node:test';

import { CapabilityRegistry } from '../capabilities/registry.mjs';
import { AppCapabilities } from './app-capabilities.mjs';
import { MiniApps } from './mini-apps.mjs';

test('app controls expose the declared app only and follow activation and manifest changes', async (t) => {
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-app-controls-'));
	t.after(() => rm(folder, { recursive: true, force: true }));
	async function manifest(id, capabilities) {
		await mkdir(join(folder, id), { recursive: true });
		await writeFile(join(folder, id, 'app.json'), JSON.stringify({ capabilities }));
	}

	const registry = new CapabilityRegistry();
	const miniApps = new MiniApps(folder);
	const appData = {
		async readJson(id, name) {
			assert.equal(id, 'research-csv');
			assert.equal(name, 'batch');
			return { revision: 'first', value: { name: 'results.csv', checkDuplicates: true, csv: 'run_id,energy_hartree,imaginary_modes\nTS01,-154.2,1\nTS01,missing,1.5' } };
		},
	};
	const controls = new AppCapabilities(registry, { miniApps, projectApps: null, appData });
	const id = 'research-csv';
	const path = '/apps/' + id;
	await manifest(id, ['status', 'csv-preflight']);
	await manifest('other', ['status']);
	await manifest('invalid', ['exec']);
	await manifest('1-old-app', ['status']);
	for (const app of await miniApps.list()) controls.sync(app.id, app);
	assert.deepEqual(registry.listControls('/apps').map((node) => node.path), ['/apps/other', path]);
	assert.deepEqual(await registry.readControl(path + '/status'), { kind: 'page', state: 'ready' });
	assert.deepEqual(await registry.readControl(path + '/batch'), { name: 'results.csv', revision: 'first', checkDuplicates: true });
	const expected = {
		revision: 'first', ok: false, rows: 2, issueCount: 3, truncated: false,
		issues: [
			{ code: 'unique', row: 3, column: 'run_id' },
			{ code: 'number', row: 3, column: 'energy_hartree' },
			{ code: 'integer', row: 3, column: 'imaginary_modes' },
		],
	};
	assert.deepEqual(await registry.invoke('app.research-csv.preflight', {}), expected);
	assert.deepEqual(await controls.preflight(id), expected);
	await assert.rejects(controls.preflight('other'), { statusCode: 404 });

	registry.setEnabled('app.research-csv', false);
	assert.throws(() => registry.listControls(path), { code: 'unavailable' });
	await assert.rejects(registry.invoke('app.research-csv.preflight', {}), { code: 'unavailable' });
	registry.setEnabled('app.research-csv', true);
	await manifest(id, ['status']);
	controls.sync(id, await miniApps.get(id));
	assert.equal(registry.listControls(path).length, 1);
	await assert.rejects(registry.invoke('app.research-csv.preflight', {}), { code: 'unavailable' });
	await rm(join(folder, id), { recursive: true });
	controls.sync(id, await miniApps.get(id));
	assert.throws(() => registry.listControls(path), { code: 'unavailable' });
});

test('apps can declare validated JSON data and managed backend control nodes', async (t) => {
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-app-controls-'));
	const saved = new Map([['preferences.json', { theme: 'light' }]]);
	const schema = { type: 'object', properties: { theme: { enum: ['light', 'dark'] } }, required: ['theme'], additionalProperties: false };
	const declarations = [
		{ path: 'preferences', description: 'Read or change the app preferences.', source: 'data', name: 'preferences.json', mode: 'write', schema },
		{ path: 'backend/state', description: 'Read the managed app state.', source: 'backend', endpoint: '/api/control/state', mode: 'read', schema: { type: 'object', properties: { running: { type: 'boolean' } }, required: ['running'], additionalProperties: false } },
	];
	await mkdir(join(folder, 'control-demo'), { recursive: true });
	await writeFile(join(folder, 'control-demo', 'app.json'), JSON.stringify({
		name: 'Control demo', controlNodes: declarations,
		dev: { command: ['npm', 'run', 'dev'], backend: { command: ['npm', 'run', 'backend'] } },
	}));
	const backend = createServer((request, response) => {
		response.setHeader('Content-Type', 'application/json');
		response.end(JSON.stringify({ running: request.url === '/api/control/state' }));
	});
	await new Promise((resolve) => backend.listen(0, '127.0.0.1', resolve));
	t.after(async () => {
		backend.close();
		await rm(folder, { recursive: true, force: true });
	});
	const port = backend.address().port;
	const appData = {
		async readJson(_id, name) { return saved.has(name) ? { value: saved.get(name), revision: 'rev-1' } : null; },
		async writeJson(_id, name, value, revision) { assert.equal(revision, 'rev-1'); saved.set(name, value); },
	};
	const registry = new CapabilityRegistry({ approve: async () => true });
	const apps = new MiniApps(folder);
	const projectApps = { backendPort: () => port, status: () => ({ state: 'running' }) };
	const controls = new AppCapabilities(registry, { miniApps: apps, projectApps, appData });
	const app = await apps.get('control-demo');
	assert.equal(app.managedBackend, true);
	controls.sync(app.id, app);
	assert.deepEqual(await registry.readControl('/apps/control-demo/preferences'), { theme: 'light' });
	await registry.writeControl('/apps/control-demo/preferences', { theme: 'dark' });
	assert.deepEqual(await registry.readControl('/apps/control-demo/preferences'), { theme: 'dark' });
	assert.deepEqual(await registry.readControl('/apps/control-demo/backend/state'), { running: true });
	assert.equal(registry.listControls('/apps/control-demo').length, 2);
	await rm(join(folder, 'control-demo', 'app.json'));
	await writeFile(join(folder, 'control-demo', 'app.json'), JSON.stringify({ name: 'Control demo', controlNodes: [{ ...declarations[0], path: '../escape' }] }));
	assert.match((await apps.get('control-demo')).problem, /controlNodes/u);
});
