import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { installPackages } from '../../src/retainnote/server/core/packages.mjs';
import { createUpdateStore, signUpdate } from '../../src/retainnote/server/updates/store.mjs';
import { serverPackages } from '../../src/retainnote/updates/backend-catalog.mjs';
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
	assert.equal(packages.length, 23);
	assert.deepEqual(packages.map(p => p.id), Object.keys(serverPackages));
	assert.deepEqual(modulesForChanges(['src/retainnote/server/routes/repos.mjs',
		'src/retainnote/server/repos/repositories.mjs'], owners), [id]);
	assert.throws(() => modulesForChanges(['src/retainnote/server/api.mjs'], owners));
	assert.deepEqual(modulesForChanges(['core/kernel', 'core/handoff', 'core/dependencies']
		.map(file => 'src/retainnote/server/' + file + '.mjs'), owners), ['server-kernel']);
	assert.deepEqual(modulesForChanges(['src/retainnote/server/router.mjs'], owners), ['server-kernel', 'agent-host']);
	assert.throws(() => modulesForChanges(['src/retainnote/server/api-shared.mjs'], owners));
	assert.throws(() => modulesForChanges(['src/retainnote/server/core/modules.mjs'], owners));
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

test('private handlers switch together, preserve in-flight middleware and revert a failed registration', async t => {
	const { context, store, stage, calls, warnings } = await fixture(t);
	const started = Promise.withResolvers(), finish = Promise.withResolvers();
	const target = 'backend-apps';
	const builtin = {
		name: 'apps', requires: [], provides: [], setupHash: hash, live: { label: () => 'base' },
		install(_, life) {
			calls.push('installed');
			life.onReplace(live => {
				if (live.label() === 'bad') throw new Error('Registration failed');
			});
			life.onRoutes((api, live) => api.get('/value', () => live.label()));
			life.use(async (request, response, path, live) => {
				if (request.wait) {
					started.resolve();
					await finish.promise;
				}
				response.seen = live.label();
			});
			life.onClose(() => calls.push('closed'));
		},
	};
	const backend = await installPackages([builtin], context, store);
	t.after(() => backend.close());
	async function get(wait = false) {
		const req = { wait, url: '/api/retainnote/value', headers: {}, socket: { remoteAddress: '127.0.0.1' } };
		const res = { setHeader() {}, end(body) { this.value = JSON.parse(body); } };
		await backend.middleware(req, res, assert.fail);
		return [res.seen, res.value];
	}
	async function update(version, live) {
		await stage(version, JSON.stringify({
			format: 1, id: target, setup: hash,
			source: `export const appsModule = {name:'apps',requires:[],provides:[],install(){throw Error('reinstalled')},live:{${live}}};`,
		}), target);
		await backend.packages.update(target, version);
	}
	const pending = get(true);
	await started.promise;
	await update(1, "label: () => 'next'");
	assert.deepEqual(await get(), ['next', 'next']);
	finish.resolve();
	assert.deepEqual(await pending, ['base', 'base']);
	await update(2, "label: () => 'bad'");
	await update(3, "label: 'not callable'");
	assert.deepEqual(await get(), ['next', 'next']);
	assert.deepEqual(await store.active(), { [target]: 1 });
	assert.deepEqual(await store.pending(), {});
	assert.match(warnings[0], /Registration failed/);
	assert.match(warnings[1], /Incompatible backend contract/);
	await backend.close();
	assert.deepEqual(calls, ['installed', 'closed']);
});

test('signed installer migration waits for writes, keeps handles and rolls back the latest state', async t => {
	const { context, store, stage, calls, warnings } = await fixture(t);
	const gate = Promise.withResolvers();
	context.gate = () => gate.promise;
	function definition(version, failure) {
		return {
			name: 'repositories', requires: ['record', 'gate'], provides: ['counter'],
			handoff: {
				version, methods: { counter: ['read', 'write'] },
				snapshot: ({ counter }) => counter.data,
				migrate(state) {
					if (failure === 'migrate') {
						state.count = -999;
						throw Error('broken migration');
					}
					return { total: state.count };
				},
				downgrade: state => ({ count: state.total }),
			},
			install({ record, gate }, life) {
				const resource = life.resource(failure === 'handle' ? 'other' : 'connection', () => {
					record('open');
					return {};
				}, () => record('release'));
				life.onClose(() => record('close ' + version));
				if (failure === 'installer') throw Error('broken candidate');
				const field = version === 1 ? 'count' : 'total';
				const data = life.state ?? { [field]: 0 };
				return { counter: {
					data,
					read: () => [version, data[field], resource],
					async write() { await gate(); data[field]++; },
				} };
			},
		};
	}
	const backend = await installPackages([{ ...definition(1), setupHash: hash }], context, store);
	t.after(() => backend.close());
	const { read, write } = backend.services.counter;
	const handle = read()[2];
	const update = async (version, failure = '') => {
		await stage(version, JSON.stringify({
			id, format: 1, setup: String(version).repeat(64),
			source: `export const repositoriesModule = (${definition})(2,"${failure}");`,
		}));
		await backend.packages.update(id, version);
	};
	const writing = write();
	await update(1);
	assert.deepEqual(await store.active(), {});
	assert.deepEqual(await store.pending(), { [id]: 1 });
	assert.deepEqual(calls, ['open']);
	gate.resolve();
	await writing;
	for (const [n, failure] of ['migrate', 'handle', 'installer'].entries()) {
		await update(n + 2, failure);
		assert.deepEqual(await store.active(), {});
		assert.deepEqual(await store.pending(), {});
		assert.equal(read()[1], 1);
		assert.equal(read()[2], handle);
	}
	assert.match(warnings.join(' '), /broken migration.*Unknown backend resource.*broken candidate/);
	await update(5);
	assert.deepEqual(read().slice(0, 2), [2, 1]);
	assert.equal(read()[2], handle);
	await write();
	await stage(6, builtIn);
	await backend.packages.update(id, 6);
	assert.deepEqual(read().slice(0, 2), [1, 2]);
	assert.equal(read()[2], handle);
	assert.deepEqual(await store.active(), { [id]: 6 });
	await backend.close();
	assert.deepEqual(calls, ['open', 'close 2', 'close 1', 'close 2', 'close 1', 'release']);
});

test('only changes to retained constructors and their bundled dependencies require fresh resources', async t => {
	const root = await mkdtemp(join(tmpdir(), 'rn-resource-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const folder = 'src/retainnote/server';
	await cp(join(repository, folder), join(root, folder), { recursive: true });
	const fingerprint = async () => {
		const { source } = JSON.parse(await buildModule('backend-monitor', { root }));
		return source.match(/export const resourceHash = "([a-f0-9]{64})"/u)[1];
	};
	const before = await fingerprint();
	const path = join(root, folder, 'modules/monitor.mjs');
	const original = await readFile(path, 'utf8');
	await writeFile(path, original.replace('life.onRequest', 'void 42; life.onRequest'));
	assert.equal(await fingerprint(), before);
	await writeFile(path, original.replace("name: 'main'", "name: 'new'"));
	assert.notEqual(await fingerprint(), before);
	await writeFile(path, original);
	const live = join(root, folder, 'loop-request.live.mjs');
	await writeFile(live, await readFile(live, 'utf8') + '\n// changed request handler');
	assert.equal(await fingerprint(), before);
	const loop = join(root, folder, 'loop-delay.mjs');
	await writeFile(loop, await readFile(loop, 'utf8') + '\n// changed sampler');
	assert.notEqual(await fingerprint(), before);
});

test('a changed retained resource waits for a clean boot without retiring the running instance', async t => {
	const { store, stage, boot, get, warnings } = await fixture(t);
	const { packages } = await boot();
	const next = JSON.parse(release('changed'));
	next.source += 'export const resourceHash = "changed";';
	await stage(1, JSON.stringify(next));
	await packages.update(id, 1);
	assert.deepEqual(await store.pending(), { [id]: 1 });
	assert.match(warnings.join(' '), /requires restart/);
	assert.deepEqual(await get(), ['base', 'base']);
	await boot();
	assert.deepEqual(await store.pending(), {});
	assert.deepEqual(await get(), ['changed', 'changed']);
});

test('signed resource upgrades retire only committed generations and preserve the original handle on failure', async t => {
	const { context, stage, store, calls, warnings } = await fixture(t);
	function definition(label) {
		return {
			name: 'repositories', requires: ['record'], provides: ['service'],
			handoff: {
				version: 1, methods: {}, forward: ['service'],
				async acquire({ record }, owner, previous) {
					record('prepare ' + label);
					owner.onClose(() => record('release ' + label));
					if (label === 'acquire') throw new Error('acquisition failed');
					return previous ?? new Map();
				},
			},
			install({ record }, life) {
				const service = life.resource('worker', (owner, previous) => {
					const handle = previous?.handle ?? {};
					owner.onClose(() => record('dispose ' + label));
					owner.onShutdown(() => record('shutdown ' + label));
					owner.onActive(() => record('activate ' + label));
					return { handle, read: () => [label, handle, life.acquired.get('key')], set: value => life.acquired.set('key', value) };
				});
				if (label === 'install') throw new Error('factory failed');
				life.onReplace(() => { if (label === 'register') throw new Error('registration failed'); });
				return { service };
			},
		};
	}
	const backend = await installPackages([{ ...definition('base'), setupHash: hash, resourceHash: 'initial' }], context, store);
	t.after(() => backend.close());
	const { read, set } = backend.services.service;
	const handle = read()[1];
	set(42);
	for (const [i, label] of ['acquire', 'install', 'register', 'new'].entries()) {
		await stage(i + 1, JSON.stringify({
			id, format: 1, setup: hash,
			source: `export const resourceHash = "${label}"; export const repositoriesModule = (${definition})("${label}");`,
		}));
		await backend.packages.update(id, i + 1);
		assert.deepEqual(await store.pending(), {});
		assert.equal((await store.active())[id] ?? 0, i === 3 ? 4 : 0);
		assert.deepEqual(read(), [i === 3 ? 'new' : 'base', handle, 42]);
		assert.equal(read()[1], handle);
	}
	assert.match(warnings.join(' '), /acquisition failed.*factory failed.*registration failed/);
	set(43);
	await stage(5, builtIn);
	await backend.packages.update(id, 5);
	assert.deepEqual(read(), ['base', handle, 43]);
	assert.equal(read()[1], handle);
	assert.deepEqual(await store.active(), { [id]: 5 });
	await backend.close();
	assert.deepEqual(calls.filter(item => item.startsWith('activate')), ['activate base', 'activate new', 'activate base']);
	assert.deepEqual(calls.filter(item => item.startsWith('shutdown')), ['shutdown base']);
	assert.deepEqual(calls.filter(item => item.startsWith('dispose')),
		['dispose install', 'dispose register', 'dispose base', 'dispose new', 'dispose base']);
	assert.deepEqual(calls.filter(item => item.startsWith('release')),
		['release acquire', 'release install', 'release register', 'release base', 'release new', 'release base']);
});

const kernelId = 'server-kernel';
function kernelRelease(body, api = 1) {
	// Use the actual kernel with an instrumented dispatcher. The packaged
	// browser test also exercises the independent build and installed bridges.
	const entry = new URL('../../src/retainnote/server/core/kernel.mjs', import.meta.url);
	return JSON.stringify({
		id: kernelId, format: 1, setup: hash,
		source: `import { createKernel as bind } from ${JSON.stringify(entry.href)};
			export const kernelApi = ${api};
			export function createKernel(input) {
				const base = bind(input);
				${body}
			}`,
	});
}

test('signed kernel reloads on boot and rejects bad candidates without reinstalling modules', async t => {
	const { store, stage, calls, boot, get, warnings } = await fixture(t);
	const release = kernelRelease(`return { ...base,
		middleware(...args) { input.context.record('new dispatch'); return base.middleware(...args); }
	};`);
	await stage(1, release, kernelId);
	let backend = await boot();
	assert.deepEqual(await get(), ['base', 'base']);
	assert.deepEqual(calls, ['install base', 'new dispatch']);
	await stage(2, kernelRelease('return base;', 2), kernelId);
	backend = await boot();
	assert.deepEqual(await get(), ['base', 'base']);
	assert.deepEqual(calls, ['install base', 'new dispatch', 'close base', 'install base', 'new dispatch']);
	for (const [i, code] of [
		kernelRelease('throw new Error("binding failed");'),
		kernelRelease('return { ...base, upgrade: null };'),
		kernelRelease('return Promise.reject(new Error("async"));'),
		kernelRelease('return { ...base, signature: () => "different" };'),
		JSON.stringify({ ...JSON.parse(release), id }),
	].entries()) {
		await stage(i + 3, code, kernelId);
		await backend.packages.update(kernelId, i + 3);
		assert.deepEqual(await store.active(), { [kernelId]: 1 });
		assert.deepEqual(await store.pending(), {});
		const count = calls.length;
		await get();
		assert.deepEqual(calls.slice(count), ['new dispatch']);
	}
	assert.equal(warnings.length, 6);
	await stage(8, builtIn, kernelId);
	await backend.packages.update(kernelId, 8);
	assert.deepEqual(await store.active(), { [kernelId]: 8 });
	const count = calls.length;
	await get();
	assert.equal(calls.length, count);
	// Simulate a formerly active release incompatible with a newly installed host.
	await stage(9, kernelRelease('return base;', 99), kernelId);
	await store.activate(kernelId, 9);
	await boot();
	assert.deepEqual(await store.active(), { [kernelId]: 8 });
	assert.deepEqual(calls.slice(count), ['close base', 'install base']);
});

test('kernel swap overtakes acquisition, retires the stale candidate and retries the module under new code', async t => {
	const { store, stage, calls, context } = await fixture(t);
	const entered = Promise.withResolvers(), resume = Promise.withResolvers();
	context.gate = () => { entered.resolve(); return resume.promise; };
	function definition(label) {
		return {
			name: 'repositories', requires: ['gate', 'record'], provides: ['service'],
			handoff: {
				version: 1, methods: { service: ['read'] },
				async acquire({ gate, record }, owner, previous) {
					owner.onClose(() => record('release ' + label));
					owner.onActive(() => record('activate ' + label));
					if (previous) await gate();
					return previous ?? {};
				},
			},
			install(_, life) {
				return { service: { read: () => [label, life.acquired] } };
			},
		};
	}
	const backend = await installPackages([{ ...definition('first'), setupHash: hash, resourceHash: 'base' }], context, store);
	t.after(() => backend.close());
	const { read } = backend.services.service;
	const handle = read()[1];
	await stage(1, JSON.stringify({
		id, format: 1, setup: hash,
		source: `export const repositoriesModule = (${definition})('second'); export const resourceHash = 'different';`,
	}));
	const loading = backend.packages.update(id, 1);
	await entered.promise;
	await stage(1, kernelRelease(`return { ...base,
		prepareReplacement(...args) { input.context.record('new migration'); return base.prepareReplacement(...args); }
	};`), kernelId);
	await backend.packages.update(kernelId, 1);
	resume.resolve();
	await loading;
	assert.deepEqual(await store.pending(), { [id]: 1 });
	assert.deepEqual(calls, ['activate first', 'release second']);
	assert.deepEqual(read(), ['first', handle]);
	await backend.packages.update(id, 1);
	assert.deepEqual(await store.active(), { [id]: 1, [kernelId]: 1 });
	assert.deepEqual(calls.slice(2), ['new migration', 'release first', 'activate second']);
	assert.equal(read()[1], handle);
	assert.equal(read()[0], 'second');
	await backend.close();
	assert.deepEqual(calls.slice(5), ['release second']);
});
