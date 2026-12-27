import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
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
	const context = { projectRoot: root, blogRoot: join(root, 'blog'), settingsFile: join(root, 'settings.json'), warn: assert.fail };
	const module = { ...mod, routes: [] };
	backend = await loadModules([module], context);
	return { root, services: backend.services, replace: () => backend.prepareReplacement(module, true).commit() };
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
