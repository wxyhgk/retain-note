import assert from 'node:assert/strict';
import test from 'node:test';

import { settingRoutes } from './settings.mjs';

test('appearance settings report remote write access and keep remote writes forbidden', async () => {
	const routes = new Map();
	const api = Object.fromEntries(['get', 'put', 'post', 'delete'].map((method) => [method, (path, run) => routes.set(`${method} ${path}`, run)]));
	settingRoutes(api, {
		localeSettings: {},
		appearanceSettings: { shown: async () => ({ theme: 'light', textSize: 16, revision: 2 }) },
		projectRoot: '',
		remote: {},
	});
	const show = routes.get('get /settings/appearance');
	assert.deepEqual(await show({ request: { headers: {} } }), { theme: 'light', textSize: 16, revision: 2, canWrite: true });
	assert.deepEqual(await show({ request: { headers: { 'x-retainnote-remote': '1' } } }), { theme: 'light', textSize: 16, revision: 2, canWrite: false });
	await assert.rejects(routes.get('put /settings/appearance')({ request: { headers: { 'x-retainnote-remote': '1' } }, json: async () => ({ appearance: { theme: 'dark' } }) }), { statusCode: 403 });
});
