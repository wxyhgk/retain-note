import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { installPackages } from '../../src/retainnote/server/core/packages.mjs';
import { createUpdateStore, signUpdate } from '../../src/retainnote/server/updates/store.mjs';
import { backendEntries } from '../../src/retainnote/updates/backend-catalog.mjs';
import { builtIn } from '../../src/retainnote/updates/catalog.mjs';
import { desktopPackages } from './backend.mjs';
import { buildModule, repository } from './build.mjs';
import { modulesForChanges, publish } from './publish.mjs';

const id = 'backend-repositories';
const hash = 'a'.repeat(64);

test('the release CLI builds the same independent packages as the installed backend', async t => {
	const dir = await mkdtemp(join(tmpdir(), 'rn-pack-'));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const { packages, owners } = await desktopPackages(repository);
	assert.equal(packages.length, 22);
	assert.deepEqual(packages.map(p => p.id), Object.keys(backendEntries));
	assert.deepEqual(modulesForChanges(['src/retainnote/server/routes/repos.mjs',
		'src/retainnote/server/repos/repositories.mjs'], owners), [id]);
	assert.throws(() => modulesForChanges(['src/retainnote/server/api.mjs'], owners));
	assert.throws(() => modulesForChanges(['src/retainnote/server/files/file-repository.mjs'], owners));
	const out = join(dir, 'output');
	await publish(['pack', id, '--out', out]);
	const packed = await readFile(join(out, id + '.json'), 'utf8');
	assert.equal(packed, await buildModule(id));
	assert.equal(JSON.parse(packed).source, packages.find(p => p.id === id).source);
	await assert.rejects(publish(['pack', id, '--out', out]), /EEXIST/);
	await assert.rejects(publish(['pack', 'backend-unknown', '--out', out]));
});

function release(label, { setup = hash, path = '/value', fail = false } = {}) {
	return JSON.stringify({
		format: 1, id, setup,
		source: `export const repositoriesModule = {
			name: 'repositories', requires: ['record'], provides: ['service'],
			install({ record }, life) {
				record('install ${label}');
				life.onClose(() => record('close ${label}'));
				${fail ? 'throw new Error("broken installer");' : ''}
				return { service: '${label}' };
			},
			routes: [{ requires: ['service', 'gate'], register(api, { service, gate }) {
				api.get('${path}', async () => { await gate(); return [service, '${label}']; });
			} }]
		};`,
	});
}

async function fixture(t) {
	const dir = await mkdtemp(join(tmpdir(), 'rn-package-'));
	const { publicKey, privateKey } = generateKeyPairSync('ed25519');
	const store = createUpdateStore({ dir, publicKey });
	const calls = [], warnings = [];
	const context = { projectRoot: dir, record: value => calls.push(value), warn: message => warnings.push(message), gate: () => {} };
	const builtin = {
		name: 'repositories', setupHash: hash, requires: ['record'], provides: ['service'],
		install({ record }, life) {
			record('install base');
			life.onClose(() => record('close base'));
			return { service: 'base' };
		},
		routes: [{ requires: ['service', 'gate'], register(api, { service, gate }) {
			api.get('/value', async () => { await gate(); return [service, 'base']; });
		} }],
	};
	const stage = (version, code, target = id) => store.install(signUpdate({ id: target, version, api: 1, code }, privateKey));
	let backend;
	async function boot() {
		await backend?.close();
		backend = await installPackages([builtin], context, store);
		return backend;
	}
	t.after(async () => {
		await backend?.close();
		await rm(dir, { recursive: true, force: true });
	});
	async function get() {
		const request = { url: '/api/retainnote/value', headers: {}, socket: { remoteAddress: '127.0.0.1' } };
		let value;
		await backend.middleware(request, { setHeader() {}, end(body) { value = JSON.parse(body); } }, assert.fail);
		return value;
	}
	return { context, store, stage, calls, warnings, boot, get };
}

test('a live replacement keeps old requests, installer state and the last good route on failure', async t => {
	const { context, store, stage, calls, boot, get } = await fixture(t);
	const started = Promise.withResolvers(), finish = Promise.withResolvers();
	let wait = true;
	context.gate = () => {
		if (!wait) return;
		wait = false;
		started.resolve();
		return finish.promise;
	};
	const { packages } = await boot();
	const pending = get();
	await started.promise;
	await stage(1, release('new'));
	await packages.update(id, 1);
	assert.deepEqual(await get(), ['base', 'new']);
	finish.resolve();
	assert.deepEqual(await pending, ['base', 'base']);
	await stage(2, release('invalid', { path: '/different' }));
	await packages.update(id, 2);
	assert.deepEqual(await store.active(), { [id]: 1 });
	assert.deepEqual(await store.pending(), {});
	assert.deepEqual(await get(), ['base', 'new']);
	await stage(3, builtIn);
	await packages.update(id, 3);
	assert.deepEqual(await get(), ['base', 'base']);
	assert.deepEqual(calls, ['install base']);
});

test('a changed installer waits for boot, survives restart, and a failed upgrade releases before recovery', async t => {
	const { store, stage, calls, warnings, boot, get } = await fixture(t);
	const { packages } = await boot();
	await stage(1, release('one', { setup: 'b'.repeat(64) }));
	await packages.update(id, 1);
	assert.deepEqual(await store.pending(), { [id]: 1 });
	assert.deepEqual(await get(), ['base', 'base']);
	await boot();
	assert.deepEqual(await get(), ['one', 'one']);
	assert.deepEqual(await store.active(), { [id]: 1 });
	await stage(2, release('bad', { setup: 'c'.repeat(64), fail: true }));
	await boot();
	assert.deepEqual(calls.slice(-3), ['install bad', 'close bad', 'install one']);
	assert.deepEqual(await store.active(), { [id]: 1 });
	assert.deepEqual(await store.pending(), {});
	assert.deepEqual(await get(), ['one', 'one']);
	assert.match(warnings.join(' '), /broken installer/);
	await stage(3, builtIn);
	await boot();
	assert.deepEqual(await get(), ['base', 'base']);
	assert.equal(await store.previous(id), 1);
});

test('wrong module, changed contracts and missing host imports are rejected before installation', async t => {
	const { store, stage, calls, boot } = await fixture(t);
	const valid = JSON.parse(release('bad'));
	for (const [n, data] of [
		{ ...valid, id: 'backend-files' }, { ...valid, format: 42 },
		{ ...valid, source: valid.source.replace("['service']", "['other']") },
		{ ...valid, source: 'import "./host-0123456789abcdef01234567.mjs";' + valid.source },
	].entries()) {
		await stage(n + 1, JSON.stringify(data));
		await boot();
		assert.deepEqual(await store.active(), {});
		assert.deepEqual(await store.pending(), {});
	}
	assert.ok(!calls.includes('install bad'));
});

test('a superseding publish during boot cannot partially commit a batch', async t => {
	const { store, stage } = await fixture(t);
	await stage(1, release('one'));
	await stage(1, builtIn, 'backend-apps');
	await stage(2, builtIn, 'backend-apps');
	await assert.rejects(store.activateBatch([[id, 1], ['backend-apps', 1]]), { code: 'UPDATE_STALE' });
	assert.deepEqual(await store.active(), {});
	assert.deepEqual(await store.pending(), { [id]: 1, 'backend-apps': 2 });
});
