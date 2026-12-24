import assert from 'node:assert/strict';
import { generateKeyPairSync, randomInt } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';

import { builtIn } from '../../updates/catalog.mjs';
import { updateDirectory } from './config.mjs';
import { moduleRuntime } from './runtime.mjs';
import { createUpdateStore, signUpdate } from './store.mjs';

async function until(predicate) {
	const expires = Date.now() + 5000;
	while (!await predicate()) {
		assert.ok(Date.now() < expires, 'Module transition timed out');
		await wait(15);
	}
}

// Only the module endpoint, on an isolated loopback port. No application server,
// real agent, external downloads, user configuration or note data.
async function fixture(t, apply = () => {}) {
	const dir = await mkdtemp(join(tmpdir(), 'retainnote-updates-runtime-'));
	const { publicKey, privateKey } = generateKeyPairSync('ed25519');
	const store = createUpdateStore({ dir: updateDirectory(dir, publicKey), publicKey });
	const warnings = [];
	const stage = (id, version, code = 'export default ' + version) =>
		store.install(signUpdate({ id, version, api: 1, code }, privateKey));
	let runtime;
	async function start() {
		await runtime?.dispose();
		runtime = moduleRuntime({ dir, publicKey, pollMs: 25, backend: { apply }, warn: (message) => warnings.push(message) });
		await runtime.start();
	}
	const server = createServer((incoming, response) => runtime.handle(incoming, response));
	t.after(async () => {
		if (server.listening) await new Promise((done) => server.close(done));
		await runtime?.dispose();
		await rm(dir, { recursive: true, force: true, maxRetries: 3 });
	});
	for (let attempt = 0; ; attempt++) {
		try {
			await new Promise((resolve, reject) => {
				server.once('error', reject);
				server.listen(randomInt(4900, 9900), '127.0.0.1', () => {
					server.off('error', reject);
					resolve();
				});
			});
			break;
		} catch (error) {
			if (error.code !== 'EADDRINUSE' || attempt >= 5) throw error;
		}
	}
	const { port } = server.address();
	const origin = 'http://127.0.0.1:' + port;
	const send = (path, method = 'GET', headers = {}) => new Promise((resolve, reject) => {
		const req = request(origin + path, { method, headers, agent: false }, (res) => {
			let body = '';
			res.setEncoding('utf8').on('data', (text) => { body += text; })
				.once('end', () => resolve({ body, headers: res.headers, status: res.statusCode })).once('error', reject);
		});
		req.setTimeout(3000, () => req.destroy(new Error('Module request timeout')));
		req.once('error', reject).end();
	});
	const manifest = async () => {
		const res = await send('/manifest');
		assert.equal(res.status, 200);
		assert.equal(res.headers['cache-control'], 'no-store');
		return JSON.parse(res.body);
	};
	const report = (path, token) => send(path, 'POST', { origin, 'x-retainnote-update': token });
	return { store, warnings, stage, start, origin, send, manifest, report };
}

test('only local same-origin clients can acknowledge a view and only published view code is served', async (t) => {
	const { store, stage, start, send, manifest, origin, report } = await fixture(t);
	await stage('ai-answer', 1);
	await stage('server-runtime', 1);
	await start();
	const { api, token, modules } = await manifest();
	assert.equal(api, 1);
	assert.deepEqual(modules, { 'ai-answer': { active: 0, pending: 1 } });
	const module = await send('/ai-answer/1.mjs');
	assert.equal(module.status, 200);
	assert.match(module.headers['content-type'], /^text\/javascript/u);
	assert.equal(module.headers['cross-origin-resource-policy'], 'same-origin');
	assert.equal(module.body, 'export default 1');
	const other = 'http://untrusted.invalid';
	assert.equal((await send('/manifest', 'GET', { origin: other })).status, 403);
	assert.equal((await send('/manifest', 'GET', { host: 'untrusted.invalid' })).status, 403);
	assert.equal((await send('/ai-answer/1.mjs', 'GET', { origin: other })).status, 403);
	for (const path of ['/server-runtime/1.mjs', '/ai-answer/2.mjs', '/unknown/1.mjs', '/ai-answer/../1.mjs']) {
		assert.equal((await send(path)).status, 404);
	}
	const ok = '/ai-answer/1/ok';
	assert.equal((await send(ok)).status, 405);
	assert.equal((await send(ok, 'POST', { origin })).status, 403);
	assert.equal((await send(ok, 'POST', { 'x-retainnote-update': token })).status, 403);
	assert.equal((await send(ok, 'POST', { origin: other, 'x-retainnote-update': token })).status, 403);
	assert.equal((await report(ok, 'invalid')).status, 403);
	assert.deepEqual(await store.active(), { 'server-runtime': 1 });
	assert.equal((await report(ok, token)).status, 204);
	assert.deepEqual((await manifest()).modules, { 'ai-answer': { active: 1, pending: 0 } });
	assert.deepEqual(await store.active(), { 'ai-answer': 1, 'server-runtime': 1 });
});

test('restart recovers a pending view, rejects a failed mount and rolls back late failures without replay', async (t) => {
	const { store, stage, start, send, manifest, report } = await fixture(t);
	await stage('page-tree', 1);
	await start();
	const first = await manifest();
	await report('/page-tree/1/ok', first.token);
	await stage('page-tree', 2);
	await until(async () => (await manifest()).modules['page-tree']?.pending === 2);
	await start();
	const { token, modules } = await manifest();
	assert.notEqual(token, first.token);
	assert.deepEqual(modules['page-tree'], { active: 1, pending: 2 });
	assert.equal((await report('/page-tree/2/ok', first.token)).status, 403);
	assert.equal((await report('/page-tree/2/failed', token)).status, 204);
	assert.deepEqual(await store.pending(), {});
	assert.equal((await send('/page-tree/2.mjs')).status, 404);
	await assert.rejects(stage('page-tree', 2), { code: 'UPDATE_STALE' });
	await stage('page-tree', 3);
	await until(async () => (await manifest()).modules['page-tree']?.pending === 3);
	await report('/page-tree/3/ok', token);
	assert.deepEqual(await store.active(), { 'page-tree': 3 });
	await report('/page-tree/3/failed', token);
	assert.deepEqual((await manifest()).modules['page-tree'], { active: 1, pending: 0 });
	assert.equal((await send('/page-tree/1.mjs')).status, 200);
	assert.equal((await send('/page-tree/3.mjs')).status, 404);
	await report('/page-tree/3/ok', token);
	assert.deepEqual(await store.active(), { 'page-tree': 1 });
	await report('/page-tree/1/failed', token);
	assert.deepEqual((await manifest()).modules, {});
	await start();
	assert.deepEqual((await manifest()).modules, {});
	assert.equal(await store.highest('page-tree'), 3);
});

test('a busy host retries on idle while other services and views progress, and invalid services never replace the active version', async (t) => {
	let busy = true;
	const calls = [];
	const { store, stage, start, warnings, manifest, send } = await fixture(t, async (id, version, code) => {
		calls.push([id, version, code]);
		if (id === 'agent-host' && busy) throw Object.assign(new Error('active'), { code: 'UPDATE_BUSY' });
		if (code === 'invalid') throw new Error('invalid');
	});
	await stage('agent-host', 1);
	await stage('compute-xtb', 1);
	await stage('settings', 1, builtIn);
	await start();
	assert.deepEqual(await store.active(), { 'compute-xtb': 1 });
	assert.equal((await manifest()).modules.settings.pending, 1);
	assert.match((await send('/settings/1.mjs')).body, /useInstalledView/u);
	await until(() => calls.filter(([id]) => id === 'agent-host').length > 1);
	assert.deepEqual(warnings, []);
	busy = false;
	await until(async () => (await store.active())['agent-host'] === 1);
	await stage('compute-xtb', 2, 'invalid');
	await until(async () => !(await store.pending())['compute-xtb']);
	assert.equal(warnings.length, 1);
	assert.equal((await store.active())['compute-xtb'], 1);
	await stage('compute-xtb', 3, builtIn);
	await until(async () => (await store.active())['compute-xtb'] === 3);
	assert.deepEqual(calls.at(-1), ['compute-xtb', 0, null]);
});
