import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
