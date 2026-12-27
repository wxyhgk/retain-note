import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { loadModules } from './modules.mjs';

test('providers install in order, routes see later providers and start waits for listening', async () => {
	const httpServer = new EventEmitter();
	const calls = [];
	const backend = await loadModules([
		(services, life) => {
			assert.ok(Object.isFrozen(services));
			life.routes((api, { second }) => api.get('/answer', () => second));
			life.onStart(() => calls.push('start'));
			life.onClose(() => calls.push('stop first'));
			return { first: 41 };
		},
		async ({ first }, life) => {
			life.onUpgrade(() => calls.push('upgrade'));
			life.onClose(() => calls.push('stop second'));
			return { second: first + 1 };
		},
	], { httpServer, warn: assert.fail });
	assert.deepEqual(calls, []);
	httpServer.emit('listening');
	httpServer.emit('listening');
	httpServer.emit('upgrade');
	const request = { url: '/api/retainnote/answer', headers: {}, socket: { remoteAddress: '127.0.0.1' } };
	const response = { setHeader() {}, end(body) { calls.push(JSON.parse(body)); } };
	await backend.middleware(request, response, assert.fail);
	assert.equal(response.statusCode, 200);
	httpServer.emit('close');
	await backend.close();
	assert.equal(httpServer.listenerCount('upgrade'), 0);
	assert.deepEqual(calls, ['start', 'upgrade', 42, 'stop second', 'stop first']);
});

test('failed installation cleans up partially installed modules and rejects duplicate providers', async () => {
	for (const failure of ['setup', 'routes', 'duplicate']) {
		const httpServer = new EventEmitter();
		const calls = [];
		await assert.rejects(loadModules([
			(_, life) => {
				life.onUpgrade(assert.fail);
				life.onStart(assert.fail);
				life.onClose(() => calls.push('released'));
				return { files: {} };
			},
			(_, life) => {
				life.onClose(() => { throw new Error('failed stop'); });
				if (failure === 'setup') throw new Error('failed setup');
				if (failure === 'routes') life.routes(() => { throw new Error('failed routes'); });
				else return { files: {} };
			},
		], { httpServer, warn: error => calls.push(error) }), failure === 'duplicate' ? /Duplicate backend service: files/ : new RegExp('failed ' + failure));
		assert.deepEqual(calls, ['failed stop', 'released']);
		assert.equal(httpServer.listenerCount('upgrade'), 0);
		assert.equal(httpServer.listenerCount('listening'), 0);
	}
});

test('an early close prevents startup and waits for asynchronous cleanup exactly once', async () => {
	const httpServer = new EventEmitter();
	const calls = [];
	const backend = await loadModules([(_, life) => {
		life.onStart(assert.fail);
		life.onClose(async () => {
			await new Promise(resolve => setImmediate(resolve));
			assert.equal(life.stopped, true);
			calls.push('done');
		});
	}], { httpServer, warn: assert.fail });
	await Promise.all([backend.close(), backend.close()]);
	assert.equal(httpServer.listenerCount('listening'), 0);
	assert.equal(httpServer.listenerCount('close'), 0);
	assert.deepEqual(calls, ['done']);
});

test('request observers run before forwarding and an unhandled path falls through once', async () => {
	const calls = [];
	const backend = await loadModules([(_, life) => {
		life.use((request, response, path) => {
			calls.push(path);
			return path === '/taken';
		});
		life.onRequest(() => calls.push('observed'));
	}], { warn: assert.fail });
	for (const url of ['/taken?x=1', '/other']) {
		await backend.middleware({ url }, {}, () => calls.push('next'));
	}
	assert.deepEqual(calls, ['observed', '/taken', 'observed', '/other', 'next']);
	await backend.close();
});
