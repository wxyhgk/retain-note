import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { loadModules } from './modules.mjs';

function moduleOf(name, install, fields = {}) {
	return { name, requires: [], provides: [], install, ...fields };
}

test('providers install in dependency order, routes see only requested services and startup waits for listening', async () => {
	const httpServer = new EventEmitter();
	const calls = [];
	const backend = await loadModules([
		moduleOf('consumer', async (services, life) => {
			assert.deepEqual(services, { first: 41 });
			assert.ok(Object.isFrozen(services));
			life.onUpgrade(() => calls.push('upgrade'));
			life.onClose(() => calls.push('stop second'));
			return { second: services.first + 1 };
		}, { requires: ['first'], provides: ['second'] }),
		moduleOf('provider', (services, life) => {
			assert.deepEqual(services, {});
			life.onStart(() => calls.push('start'));
			life.onClose(() => calls.push('stop first'));
			return { first: 41 };
		}, {
			provides: ['first'],
			routes: [{
				requires: ['second'],
				register(api, services) {
					assert.ok(Object.isFrozen(services));
					assert.deepEqual(services, { second: 42 });
					api.get('/answer', () => services.second);
				},
			}],
		}),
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

test('invalid dependency graphs fail before the first installer runs', async () => {
	let calls = 0;
	const provider = moduleOf('provider', () => { calls++; }, { provides: ['files'] });
	for (const [fields, error] of [
		[{ name: 'provider' }, /duplicate backend module: provider/],
		[{ provides: ['files'] }, /Duplicate backend service: files .*provider, other/],
		[{ provides: ['warn'] }, /Duplicate backend service: warn .*host, other/],
		[{ requires: ['missing'] }, /missing required by other/],
		[{ routes: [{ register: function list() {}, requires: ['missing'] }] }, /missing required by other.list/],
		[{ provides: ['self'], requires: ['self'] }, /other -> other/],
	]) {
		await assert.rejects(loadModules([provider, moduleOf('other', null, fields)], { warn: assert.fail }), error);
	}
	await assert.rejects(loadModules([
		provider,
		moduleOf('a', null, { requires: ['b'], provides: ['a'] }),
		moduleOf('b', null, { requires: ['c'], provides: ['b'] }),
		moduleOf('c', null, { requires: ['a'], provides: ['c'] }),
	], { warn: assert.fail }), /a -> b -> c -> a/);
	assert.equal(calls, 0);
});

test('installation, export and route failures release resources in reverse order', async () => {
	for (const failure of ['setup', 'routes', 'missing', 'extra']) {
		const httpServer = new EventEmitter();
		const calls = [];
		await assert.rejects(loadModules([
			moduleOf('one', (_, life) => {
				life.onUpgrade(assert.fail);
				life.onStart(assert.fail);
				life.onClose(() => calls.push('released'));
			}),
			moduleOf('two', (_, life) => {
				life.onClose(() => { throw new Error('failed stop'); });
				if (failure === 'setup') throw new Error('failed setup');
				if (failure === 'routes') life.onRoutes(() => { throw new Error('failed routes'); });
				if (failure === 'extra') return { extra: true };
			}, { provides: failure === 'missing' ? ['missing'] : [] }),
		], { httpServer, warn: error => calls.push(error) }), new RegExp('failed ' + failure + '|export: two\\.' + failure));
		assert.deepEqual(calls, ['failed stop', 'released']);
		assert.equal(httpServer.listenerCount('upgrade'), 0);
		assert.equal(httpServer.listenerCount('listening'), 0);
	}
});

test('an early close prevents startup and waits for asynchronous cleanup exactly once', async () => {
	const httpServer = new EventEmitter();
	const calls = [];
	const backend = await loadModules([moduleOf('test', (_, life) => {
		life.onStart(assert.fail);
		life.onClose(async () => {
			await new Promise(resolve => setImmediate(resolve));
			assert.equal(life.stopped, true);
			calls.push('done');
		});
	})], { httpServer, warn: assert.fail });
	await Promise.all([backend.close(), backend.close()]);
	assert.equal(httpServer.listenerCount('listening'), 0);
	assert.equal(httpServer.listenerCount('close'), 0);
	assert.deepEqual(calls, ['done']);
});

test('request observers run before forwarding and an unhandled path falls through once', async () => {
	const calls = [];
	const backend = await loadModules([moduleOf('test', (_, life) => {
		life.use((request, response, path) => {
			calls.push(path);
			return path === '/taken';
		});
		life.onRequest(() => calls.push('observed'));
	})], { warn: assert.fail });
	for (const url of ['/taken?x=1', '/other']) {
		await backend.middleware({ url }, {}, () => calls.push('next'));
	}
	assert.deepEqual(calls, ['observed', '/taken', 'observed', '/other', 'next']);
	await backend.close();
});

test('the HTTP entrypoint and upgrade listener switch together while old requests finish and services stay busy', async t => {
	const { createKernel } = await import('./kernel.mjs');
	const httpServer = new EventEmitter();
	const entered = Promise.withResolvers(), finish = Promise.withResolvers();
	const calls = [];
	const mod = moduleOf('device', (_, life) => {
		life.onUpgrade(value => calls.push(value));
		life.onClose(() => calls.push('stop'));
		return { device: { hold: () => finish.promise } };
	}, {
		provides: ['device'], handoff: { version: 1, methods: { device: ['hold'] } },
		routes: [{ requires: ['device'], register(api, { device }) {
			api.get('/slow', async () => {
				entered.resolve();
				await device.hold();
				return true;
			});
		} }],
	});
	const backend = await loadModules([mod], { httpServer, warn: assert.fail });
	t.after(() => backend.close());
	const { middleware, services: { device } } = backend;
	const listener = httpServer.listeners('upgrade')[0];
	const request = () => ({ url: '/api/retainnote/slow', headers: {}, socket: { remoteAddress: '127.0.0.1' } });
	const response = { setHeader() {}, end() {} };
	const pending = middleware(request(), response, assert.fail);
	await entered.promise;
	const plan = backend.prepareKernel({ kernelApi: 1, createKernel(input) {
		const base = createKernel(input);
		return { ...base,
			upgrade(name, value) { base.upgrade(name, 'new ' + value); },
			async middleware(...args) { await base.middleware(...args); calls.push('new request'); },
		};
	} });
	httpServer.emit('upgrade', 'before');
	plan.commit();
	assert.deepEqual(httpServer.listeners('upgrade'), [listener]);
	httpServer.emit('upgrade', 'after');
	assert.equal(backend.services.device, device);
	assert.throws(() => backend.prepareReplacement(mod, true), { code: 'UPDATE_BUSY' });
	finish.resolve();
	await pending;
	assert.equal(response.statusCode, 200);
	assert.deepEqual(calls, ['before', 'new after']);
	await middleware(request(), response, assert.fail);
	backend.prepareReplacement(mod, true).commit();
	backend.prepareKernel().commit();
	httpServer.emit('upgrade', 'restored');
	await backend.close();
	assert.deepEqual(calls, ['before', 'new after', 'new request', 'stop', 'restored', 'stop']);
	assert.equal(httpServer.listenerCount('upgrade'), 0);
	assert.throws(() => backend.prepareKernel(), /closed/);
});
