import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { AuthorPrefs, DRAFT_AGE_MAX, DRAFTS_MAX, DRAFT_WORDS_MAX } from './author-prefs.mjs';
import { prefRoutes } from './routes/prefs.mjs';

async function folder(t) {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-prefs-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	return root;
}

test('preferences: kept in the settings file beside the others, told once each change, refused when not one or not readable as one', async (t) => {
	const root = await folder(t);
	const settingsFile = join(root, '.retainnote-settings.json');
	await writeFile(settingsFile, JSON.stringify({ locale: 'zh' }));
	const prefs = new AuthorPrefs({ settingsFile });
	const told = [];
	prefs.subscribe((event) => told.push(event));

	assert.deepEqual(await prefs.shown(), {});
	const starred = [{ agent: 'claude', provider: null, value: 'opus', name: 'Opus' }];
	await prefs.set('favorites', starred, { from: 'mac' });
	await prefs.set('sidebarLayout', { pinned: ['drive', 'table'] }, { from: 'ipad' });
	// The same again: nothing told.
	await prefs.set('favorites', starred, { from: 'ipad' });
	assert.deepEqual(await prefs.shown(), { favorites: starred, sidebarLayout: { pinned: ['drive', 'table'] } });
	assert.deepEqual(told, [
		{ kind: 'pref', key: 'favorites', value: starred, from: 'mac' },
		{ kind: 'pref', key: 'sidebarLayout', value: { pinned: ['drive', 'table'] }, from: 'ipad' },
	]);
	const saved = JSON.parse(await readFile(settingsFile, 'utf8'));
	assert.equal(saved.locale, 'zh');
	assert.deepEqual(saved.authorPrefs.favorites, starred);

	// Emptied is a value too (not "never set": a device's own is then not given again).
	await prefs.set('sidebarLayout', { pinned: [] });
	assert.deepEqual((await prefs.shown()).sidebarLayout, { pinned: [] });

	await assert.rejects(prefs.set('theme', 'dark'), { statusCode: 404 });
	await assert.rejects(prefs.set('favorites', [{ agent: 'claude' }]), { statusCode: 400 });
	await assert.rejects(prefs.set('sidebarLayout', { pinned: 'drive' }), { statusCode: 400 });
	await assert.rejects(prefs.set('favorites', Array.from({ length: 201 }, () => starred[0])), { statusCode: 400 });
	assert.equal(told.length, 3);
});

test('drafts: one per conversation, written over and let go (sent, emptied), told with the device; kept in their file', async (t) => {
	const root = await folder(t);
	const draftsFile = join(root, 'chats', 'drafts.json');
	let now = 1_000;
	const prefs = new AuthorPrefs({ settingsFile: join(root, 'settings.json'), draftsFile, now: () => now });
	const told = [];
	prefs.subscribe((event) => told.push(event));

	assert.deepEqual(await prefs.drafts(), {});
	assert.deepEqual(await prefs.setDraft('c-1', '写到一半', { from: 'mac' }), { id: 'c-1', text: '写到一半', at: 1_000 });
	now = 2_000;
	await prefs.setDraft('c-2', 'other', { from: 'mac' });
	now = 3_000;
	await prefs.setDraft('c-1', '写到一半了', { from: 'ipad' });
	assert.deepEqual(await prefs.drafts(), { 'c-1': { text: '写到一半了', at: 3_000 }, 'c-2': { text: 'other', at: 2_000 } });
	// Another server reading the same file (restarted) has them.
	assert.deepEqual(Object.keys(await new AuthorPrefs({ settingsFile: '', draftsFile, now: () => now }).drafts()), ['c-1', 'c-2']);

	// Sent (emptied, or only spaces): let go.
	await prefs.setDraft('c-1', '  ', { from: 'mac' });
	assert.deepEqual(Object.keys(await prefs.drafts()), ['c-2']);
	// Emptied again: nothing to tell.
	await prefs.setDraft('c-1', '', { from: 'mac' });
	assert.deepEqual(told.map(({ id, text, from }) => [id, text, from]), [
		['c-1', '写到一半', 'mac'],
		['c-2', 'other', 'mac'],
		['c-1', '写到一半了', 'ipad'],
		['c-1', '', 'mac'],
	]);

	await assert.rejects(prefs.setDraft('../x', 'a'), { statusCode: 400 });
	await assert.rejects(prefs.setDraft('c-3', 'x'.repeat(DRAFT_WORDS_MAX + 1)), { statusCode: 400 });
	await assert.rejects(prefs.setDraft('c-3', 42), { statusCode: 400 });
});

test('drafts are bounded: the latest so many, none untouched for weeks', async () => {
	let now = 0;
	const prefs = new AuthorPrefs({ settingsFile: '', now: () => now });
	for (let index = 0; index < DRAFTS_MAX + 5; index++) {
		now = index + 1;
		await prefs.setDraft(`c-${index}`, `words ${index}`);
	}
	const kept = await prefs.drafts();
	assert.equal(Object.keys(kept).length, DRAFTS_MAX);
	assert.ok(!('c-0' in kept) && 'c-104' in kept);
	now += DRAFT_AGE_MAX + 1;
	await prefs.setDraft('fresh', 'new');
	assert.deepEqual(Object.keys(await prefs.drafts()), ['fresh']);
});

test('the routes: read and changed from any device, the author\'s other devices too', async () => {
	const routes = new Map();
	const api = Object.fromEntries(['get', 'put', 'post', 'delete'].map((method) => [method, (path, run) => routes.set(`${method} ${path}`, run)]));
	const authorPrefs = new AuthorPrefs({ settingsFile: join(tmpdir(), `retainnote-prefs-route-${process.pid}-${Date.now()}.json`) });
	prefRoutes(api, { authorPrefs });
	const remote = { headers: { 'x-retainnote-remote': '1' } };
	await routes.get('put /prefs/:key')({ request: remote, params: { key: 'sidebarLayout' }, json: async () => ({ value: { pinned: ['apps'] }, from: 'ipad' }) });
	assert.deepEqual(await routes.get('get /prefs')({ request: remote }), { prefs: { sidebarLayout: { pinned: ['apps'] } } });
	await assert.rejects(routes.get('put /prefs/:key')({ request: remote, params: { key: 'nope' }, json: async () => ({ value: 1 }) }), { statusCode: 404 });
	await routes.get('put /prefs/drafts/:id')({ request: remote, params: { id: 'c-1' }, json: async () => ({ text: 'hi', from: 'ipad' }) });
	const { drafts } = await routes.get('get /prefs/drafts')({ request: {} });
	assert.equal(drafts['c-1'].text, 'hi');
	await rm(authorPrefs.settingsFile, { force: true });
});
