import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';

import { RetainNoteApi } from '../api.mjs';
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
		request: (path) => fetch('http://127.0.0.1:' + server.address().port + '/api/retainnote' + path),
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
		miniApps: {},
		appPackages: {},
		projectApps: {},
		appCapabilities: {},
		appCheckpoints: {},
		programEnv: () => ({}),
		articleFolder: () => '',
	});
	const server = await serve(api, t);
	const response = server.request('/tasks/task-1');
	await server.requestReceived;
	assert.equal(restored, false);
	restored = true;
	readiness.resolve();
	assert.deepEqual(await (await response).json(), { restored: true });
});

test('app routes wait for the initial app capability scan', async (t) => {
	const readiness = pending();
	let listed = false;
	const api = new RetainNoteApi();
	taskRoutes(api, {
		tasks: { ready: Promise.resolve() },
		startupReady: { apps: readiness.promise },
		miniApps: { list: async () => { listed = true; return [{ id: 'sample' }]; } },
		appPackages: { list: async () => [] },
		projectApps: {},
		appCapabilities: {},
		appCheckpoints: {},
		programEnv: () => ({}),
		articleFolder: () => '',
	});
	const server = await serve(api, t);
	const response = server.request('/apps');
	await server.requestReceived;
	assert.equal(listed, false);
	readiness.resolve();
	assert.deepEqual(await (await response).json(), { apps: [{ id: 'sample' }] });
});
