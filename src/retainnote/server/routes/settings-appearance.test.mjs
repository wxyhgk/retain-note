import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { settingRoutes } from './settings.mjs';

test('appearance settings report remote write access and keep remote writes forbidden', async () => {
	const routes = new Map();
	const api = Object.fromEntries(['get', 'put', 'post', 'delete'].map((method) => [method, (path, run) => routes.set(`${method} ${path}`, run)]));
	settingRoutes(api, {
		localeSettings: {},
		appearanceSettings: {
			shown: async () => ({ theme: 'light', textSize: 16, revision: 2 }),
			set: async () => ({ after: { theme: 'dark', textSize: 16, revision: 3 } }),
		},
		projectRoot: '',
		remote: {},
	});
	const show = routes.get('get /settings/appearance');
	assert.deepEqual(await show({ request: { headers: {} } }), { theme: 'light', textSize: 16, revision: 2, canWrite: true });
	assert.deepEqual(await show({ request: { headers: { 'x-retainnote-remote': '1' } } }), { theme: 'light', textSize: 16, revision: 2, canWrite: false });
	assert.deepEqual(await routes.get('put /settings/appearance')({ request: { headers: {} }, json: async () => ({ seed: true, appearance: { theme: 'light', textSize: 16 } }) }), { theme: 'dark', textSize: 16, revision: 3, canWrite: true });
	await assert.rejects(routes.get('put /settings/appearance')({ request: { headers: { 'x-retainnote-remote': '1' } }, json: async () => ({ appearance: { theme: 'dark' } }) }), { statusCode: 403 });
});

test('the first-screen signal starts deferred backend work once', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-started-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const routes = new Map();
	const api = Object.fromEntries(['get', 'put', 'post', 'delete'].map((method) => [method, (path, run) => routes.set(`${method} ${path}`, run)]));
	let calls = 0;
	settingRoutes(api, {
		localeSettings: {},
		appearanceSettings: {},
		projectRoot: root,
		remote: {},
		onPageStarted: () => calls++,
	});
	const started = routes.get('post /started');
	await started();
	await started();
	assert.equal(calls, 1);
});
