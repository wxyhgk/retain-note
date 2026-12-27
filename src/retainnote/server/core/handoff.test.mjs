import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runProgram } from '@blog/process/tasks.mjs';
import { tasksModule } from '../modules/tasks.mjs';
import { articlesModule } from '../modules/articles.mjs';
import { databasesModule } from '../modules/databases.mjs';
import { settingsModule } from '../modules/settings.mjs';
import { terminalModule } from '../modules/terminal.mjs';
import { loadModules } from './modules.mjs';

async function fixture(t, mod) {
	const root = await mkdtemp(join(tmpdir(), 'rn-handoff-'));
	let backend;
	t.after(async () => {
		await backend?.close();
		await rm(root, { recursive: true, force: true, maxRetries: 5 });
	});
	const context = { projectRoot: root, privateRoot: root, blogRoot: join(root, 'blog'), settingsFile: join(root, 'settings.json'), warn: assert.fail };
	const module = { ...mod, routes: [] };
	backend = await loadModules([module], context);
	return {
		root, services: backend.services,
		replace: () => backend.prepareReplacement(module, true).commit(),
		rebuild: async () => backend.prepareReplacement(module, true, await backend.prepareResources(module)).commit(),
	};
}

test('old subscriptions follow new device and draft services and still unsubscribe', async t => {
	const { services, replace } = await fixture(t, settingsModule);
	const { devicesHere, authorPrefs } = services;
	const pages = [], drafts = [];
	const leave = devicesHere.subscribe(items => pages.push(items.length));
	const stop = authorPrefs.subscribe(event => drafts.push(event.text));
	devicesHere.report('desktop', null, { title: 'first' });
	devicesHere.leave('gone');
	const writing = authorPrefs.setDraft('chat', 'before');
	assert.throws(replace, { code: 'UPDATE_BUSY' });
	await writing;
	replace();
	assert.equal(devicesHere.list()[0].view.title, 'first');
	assert.equal(devicesHere.report('gone', null, {}).length, 1);
	devicesHere.report('other', null, {});
	assert.equal((await authorPrefs.drafts()).chat.text, 'before');
	await authorPrefs.setDraft('chat', 'after');
	replace();
	leave();
	stop();
	devicesHere.leave('other');
	await authorPrefs.setDraft('chat', 'unsubscribed');
	assert.deepEqual(pages, [1, 2]);
	assert.deepEqual(drafts, ['before', 'after']);
});

const binary = process.platform === 'win32' ? 'retainnote-terminal.exe' : 'retainnote-terminal';
const executable = new URL('../../../../tools/retainnote-terminal/target/release/' + binary, import.meta.url);

test('a replacement terminal talks to the same process through its original acknowledgement reader', {
	skip: !existsSync(executable) && 'build the terminal first', timeout: 15000,
}, async t => {
	const { root, services: { terminals }, replace } = await fixture(t, terminalModule);
	const folder = join(root, 'tools', 'retainnote-terminal', 'target', 'release');
	await mkdir(folder, { recursive: true });
	await copyFile(executable, join(folder, binary));
	const before = new URL((await terminals.open(root)).url);
	replace();
	const after = new URL((await terminals.open(root)).url);
	assert.equal(before.origin, after.origin);
	assert.notEqual(before.searchParams.get('ticket'), after.searchParams.get('ticket'));
});

test('database handoff waits for conversion, reuses its result and keeps one subscription', async t => {
	const gate = Promise.withResolvers();
	let scans = 0, conversions = 0, watches = 0, stops = 0, observe;
	const module = { ...databasesModule, routes: [] };
	const backend = await loadModules([module], {
		articles: { async list() { scans++; return []; }, sources() { conversions++; return gate.promise; } },
		watcher: { subscribe(fn) { watches++; observe = fn; return () => stops++; } },
		history: {}, site: {}, settingsFile: null, testBlogRoot: true, cheap: {}, warn: assert.fail,
	});
	t.after(() => backend.close());
	const replace = () => backend.prepareReplacement(module, true).commit();
	assert.throws(replace, { code: 'UPDATE_BUSY' });
	gate.resolve([]);
	await backend.services.migrated;
	replace();
	observe([{ slug: 'missing', paths: ['index.md'] }]);
	assert.throws(replace, { code: 'UPDATE_BUSY' });
	await new Promise(resolve => setImmediate(resolve));
	replace();
	assert.deepEqual({ scans, conversions, watches, stops }, { scans: 1, conversions: 1, watches: 1, stops: 0 });
	await backend.close();
	assert.equal(stops, 1);
});

test('a running task retains its signal, output and original subscriber through two replacements', async t => {
	const { services: { tasks }, rebuild } = await fixture(t, tasksModule);
	const started = Promise.withResolvers(), done = Promise.withResolvers();
	const states = [];
	const unsubscribe = tasks.subscribe(event => {
		if (event.type !== 'task') return;
		states.push(event.task.state);
		if (event.task.state !== 'running') done.resolve();
	});
	const gate = Promise.withResolvers();
	const task = tasks.start({ kind: 'test', title: 'hold' }, async ({ log, signal }) => {
		log('start');
		started.resolve();
		await gate.promise;
		assert.equal(signal.aborted, false);
		log('end');
		return 42;
	});
	await started.promise;
	await rebuild();
	assert.equal(tasks.get(task.id).state, 'running');
	gate.resolve();
	await done.promise;
	await rebuild();
	assert.equal(tasks.get(task.id).log, 'startend');
	assert.equal(tasks.get(task.id).result, 42);
	assert.deepEqual(states, ['running', 'done']);
	unsubscribe();
});

test('a replacement queue can still cancel a process started by its predecessor', { timeout: 15000 }, async t => {
	const { root, services: { tasks }, rebuild } = await fixture(t, tasksModule);
	const started = Promise.withResolvers(), ended = Promise.withResolvers();
	const unsubscribe = tasks.subscribe(event => {
		if (event.type === 'log') started.resolve();
		if (event.type === 'task' && event.task.state !== 'running') ended.resolve(event.task.state);
	});
	t.after(unsubscribe);
	const task = tasks.start({ kind: 'test', title: 'cancel after handoff' }, ({ log, signal }) =>
		runProgram([process.execPath, '-e', 'console.log("ready"); setInterval(() => {}, 1000)'], { cwd: root, log, signal }));
	await started.promise;
	await rebuild();
	assert.equal(tasks.cancel(task.id), true);
	assert.equal(await ended.promise, 'cancelled');
	assert.equal(tasks.cancel(task.id), false);
});

test('the current page, selection, remote flag and timestamp survive an article instance change', async t => {
	const root = await mkdtemp(join(tmpdir(), 'rn-page-'));
	const blogRoot = join(root, 'blog');
	await mkdir(blogRoot);
	const module = { ...articlesModule, routes: [] };
	const backend = await loadModules([module], {
		notesRoot: root, blogRoot, settingsFile: join(root, 'settings.json'), testBlogRoot: blogRoot,
		articleFolder: slug => join(blogRoot, slug), warn: assert.fail,
	});
	t.after(async () => {
		await backend.close();
		await rm(root, { recursive: true, force: true, maxRetries: 5 });
	});
	const { openPage, watcher, articles } = backend.services;
	articles.list = async () => [{ slug: 'selected' }];
	const selection = { start: 2, end: 4, text: 'kept' };
	openPage.set({ slug: 'selected', selection }, { remote: true });
	const before = await openPage.read();
	assert.equal(before.device, 'remote');
	assert.deepEqual(before.selection, selection);
	const changed = { ...module, handoff: { ...module.handoff, version: 2,
		migrate: state => ({ ...state, selection: { ...state.selection, text: 'changed' } }),
		downgrade: state => state,
	} };
	const plan = backend.prepareReplacement(changed, true);
	assert.deepEqual(await openPage.read(), before);
	plan.commit();
	assert.deepEqual(await openPage.read(), { ...before, selection: { ...selection, text: 'changed' } });
	assert.equal(backend.services.watcher, watcher);
	openPage.set(null);
	backend.prepareReplacement(module, true).commit();
	assert.deepEqual(await openPage.read(), { open: false });
});

test('staged hooks are invisible until commit and failed private routes leave no listeners behind', async t => {
	const httpServer = new EventEmitter(), trace = [];
	let acquisitions = 0, releases = 0;
	function definition(label, fail = false) {
		return {
			name: 'hooks', provides: ['read'], requires: [],
			handoff: { version: 1, methods: {}, functions: ['read'], async acquire(_, owner) {
				acquisitions++;
				owner.onClose(() => releases++);
				return 'handle';
			} },
			install(_, life) {
				assert.equal(life.acquired, 'handle');
				life.onClose(() => trace.push('stop ' + label));
				life.onUpgrade(() => trace.push('upgrade ' + label));
				life.onRequest(() => trace.push('request ' + label));
				life.use(() => { trace.push('use ' + label); return true; });
				life.onRoutes(() => { if (fail) throw new Error('bad routes'); });
				return { read: () => label };
			},
		};
	}
	const backend = await loadModules([definition('old')], { httpServer, warn: assert.fail });
	t.after(() => backend.close());
	const { read } = backend.services;
	const replace = (...args) => backend.prepareReplacement(definition(...args), true);
	assert.throws(() => replace('bad', true), /bad routes/);
	replace('aborted').abort();
	const plan = replace('next');
	httpServer.emit('upgrade');
	assert.equal(read(), 'old');
	await backend.middleware({}, {}, assert.fail);
	plan.commit();
	assert.equal(httpServer.listenerCount('upgrade'), 1);
	assert.equal(read(), 'next');
	httpServer.emit('upgrade');
	await backend.middleware({}, {}, assert.fail);
	assert.equal(releases, 0);
	await backend.close();
	assert.equal(httpServer.listenerCount('upgrade'), 0);
	assert.deepEqual({ acquisitions, releases }, { acquisitions: 1, releases: 1 });
	assert.deepEqual(trace, ['stop bad', 'stop aborted', 'upgrade old', 'request old', 'use old',
		'stop old', 'upgrade next', 'request next', 'use next', 'stop next']);
});

test('all resources can be replaced twice with in-process AI and a single set of dev watchers', { timeout: 15000 }, async t => {
	const root = await mkdtemp(join(tmpdir(), 'rn-all-handoff-'));
	const env = {
		RETAINNOTE_BLOG_DIR: join(root, 'blog'), RETAINNOTE_NOTES_DIR: root, RETAINNOTE_DRIVE_DIR: join(root, 'drive'),
		RETAINNOTE_AI_PROCESS: '0', RETAINNOTE_SESSIONS_HOME: root, RETAINNOTE_MODS_DIR: join(root, 'mods'),
	};
	const previous = { ...process.env };
	Object.assign(process.env, env);
	let backend;
	t.after(async () => {
		await backend?.close();
		for (const name of Object.keys(env)) {
			if (previous[name] === undefined) delete process.env[name];
			else process.env[name] = previous[name];
		}
		await rm(root, { recursive: true, force: true, maxRetries: 5 });
	});
	const { backendContext, backendModules } = await import('../modules/index.mjs');
	const httpServer = new EventEmitter(), watcher = new EventEmitter();
	backend = await loadModules(backendModules, backendContext({ projectRoot: root, httpServer, devServer: { watcher } }));
	const { services } = backend;
	await Promise.all([services.migrated, services.plugins, services.tasks.ready]);
	assert.equal(services.aiProcess, null);
	assert.equal(typeof services.answering, 'function');
	assert.equal(backendModules.length, 22);
	const before = { ...services };
	const firstCursor = services.watcher.cursor;
	const watcherEvents = [];
	const done = Promise.withResolvers();
	const unwatch = services.watcher.subscribe(changes => {
		if (changes.some(change => change.slug === 'hot-resource')) {
			watcherEvents.push(changes);
			done.resolve();
		}
	});
	for (let pass = 0; pass < 2; pass++) {
		for (const mod of backendModules) {
			assert.ok(mod.handoff, mod.name);
			for (let retry = 0; ; retry++) {
				try {
					const candidate = await backend.prepareResources(mod);
					backend.prepareReplacement(mod, true, candidate).commit();
					break;
				} catch (error) {
					if (error.code !== 'UPDATE_BUSY' || retry >= 100) throw error;
					await new Promise(resolve => setTimeout(resolve, 10));
				}
			}
		}
		for (const key of Object.keys(before)) assert.equal(services[key], before[key], key);
		assert.equal(httpServer.listenerCount('upgrade'), 3);
		assert.equal(watcher.listenerCount('add'), 2);
		assert.equal(watcher.listenerCount('change'), 1);
		assert.equal(watcher.listenerCount('unlink'), 2);
	}
	assert.ok(Array.isArray(services.watcher.changesSince(firstCursor)), 'original cursor still valid');
	await mkdir(join(env.RETAINNOTE_BLOG_DIR, 'hot-resource'));
	await done.promise;
	assert.equal(watcherEvents.length, 1);
	assert.ok(services.watcher.changesSince(firstCursor).some(change => change.slug === 'hot-resource'));
	unwatch();
	await backend.close();
	assert.equal(httpServer.listenerCount('upgrade'), 0);
	assert.deepEqual(watcher.eventNames(), []);
});
