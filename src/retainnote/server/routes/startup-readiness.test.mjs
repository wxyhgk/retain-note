import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';

import { RetainNoteApi } from '../api.mjs';
import { appRoutes } from './apps.mjs';
import { taskRoutes } from './tasks.mjs';

async function serve(api, t) {
	let received;
	const requestReceived = new Promise((resolve) => { received = resolve; });
	const server = createServer((request, response) => {
		received();
		void api.handle(request, response);
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => server.close());
	return {
		request: (path, options) => fetch('http://127.0.0.1:' + server.address().port + '/api/retainnote' + path, options),
		requestReceived,
	};
}

function pending() {
	let resolve;
	const promise = new Promise((done) => { resolve = done; });
	return { promise, resolve };
}

test('task routes wait for persisted tasks before reading task state', async (t) => {
	const readiness = pending();
	let restored = false;
	const api = new RetainNoteApi();
	taskRoutes(api, {
		tasks: { ready: readiness.promise, get: () => ({ restored }) },
	});
	const server = await serve(api, t);
	const response = server.request('/tasks/task-1');
	await server.requestReceived;
	assert.equal(restored, false);
	restored = true;
	readiness.resolve();
	assert.deepEqual(await (await response).json(), { restored: true });
});

test('listing manifests does not wait for capabilities, but creating an app does', { timeout: 5000 }, async (t) => {
	const readiness = pending();
	const api = new RetainNoteApi();
	let created = false;
	appRoutes(api, {
		appsReady: readiness.promise,
		miniApps: {
			list: async () => [{ id: 'sample' }],
			create: async ({ name }) => { created = true; return { name }; },
		},
		appPackages: { list: async () => [] },
	});
	const server = await serve(api, t);
	const creating = server.request('/apps', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'new' }) });
	await server.requestReceived;
	try {
		assert.deepEqual(await (await server.request('/apps')).json(), { apps: [{ id: 'sample' }] });
		assert.equal(created, false);
	} finally {
		readiness.resolve();
	}
	assert.deepEqual(await (await creating).json(), { name: 'new' });
	assert.equal(created, true);
});
