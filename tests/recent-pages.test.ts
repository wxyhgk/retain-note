import assert from 'node:assert/strict';
import test from 'node:test';

import { recentAmong, recentPages, recentTimes, rememberRecent, renameRecent } from '../src/retainnote/state/recent-pages.ts';
import { clampSidebarWidth, SIDEBAR_WIDTH } from '../src/retainnote/shell/sidebar-sizes.ts';

/** A browser's storage, as a map; `refusing`, one that throws at every touch (a private window). */
function storage(refusing = false): Map<string, string> {
	const items = new Map<string, string>();
	const touch = () => {
		if (refusing) throw new Error('SecurityError');
	};
	Object.defineProperty(globalThis, 'localStorage', {
		configurable: true,
		value: {
			getItem: (key: string) => (touch(), items.get(key) ?? null),
			setItem: (key: string, value: string) => (touch(), items.set(key, String(value))),
			removeItem: (key: string) => (touch(), items.delete(key)),
		},
	});
	return items;
}

const pages = (...slugs: string[]) => slugs.map((slug) => ({ slug, title: slug.toUpperCase() }));

test('the pages opened last, the latest first, each once', () => {
	storage();
	for (const slug of ['a', 'b', 'c', 'a']) rememberRecent(slug);
	assert.deepEqual(recentPages(), ['a', 'c', 'b']);
});

test('最近打开: those deleted since left out, the page open left out, at most so many', () => {
	storage();
	for (const slug of ['gone', 'b', 'c', 'open', 'd']) rememberRecent(slug);
	assert.deepEqual(recentAmong(pages('b', 'c', 'd', 'open', 'x')).map((page) => page.slug), ['d', 'open', 'c', 'b']);
	assert.deepEqual(recentAmong(pages('b', 'c', 'd', 'open'), { except: 'open' }).map((page) => page.slug), ['d', 'c', 'b']);
	assert.deepEqual(recentAmong(pages('b', 'c', 'd', 'open'), { except: 'open', count: 2 }).map((page) => page.slug), ['d', 'c']);
});

test('a page given another folder name stays where it was among them, by its new name', () => {
	storage();
	for (const slug of ['a', 'note-1', 'b']) rememberRecent(slug);
	renameRecent('note-1', 'readable');
	assert.deepEqual(recentPages(), ['b', 'readable', 'a']);
	renameRecent('not-there', 'x');
	assert.deepEqual(recentPages(), ['b', 'readable', 'a']);
});

test('when each was opened last is kept beside the list, by its new name too; none for those from before', () => {
	storage().set('retainnote.recentPages', JSON.stringify(['old']));
	rememberRecent('a', 1000);
	rememberRecent('b', 2000);
	rememberRecent('a', 3000);
	assert.deepEqual(recentPages(), ['a', 'b', 'old']);
	assert.deepEqual(recentTimes(), { a: 3000, b: 2000 });
	renameRecent('b', 'c');
	assert.deepEqual(recentTimes(), { a: 3000, c: 2000 });
});

test('storage refused: nothing kept, nothing listed, nothing thrown', () => {
	storage(true);
	rememberRecent('a');
	renameRecent('a', 'b');
	assert.deepEqual(recentPages(), []);
	assert.deepEqual(recentAmong(pages('a')), []);
});

test('the left column dragged no narrower and no wider than it may be', () => {
	assert.equal(clampSidebarWidth(10), SIDEBAR_WIDTH.min);
	assert.equal(clampSidebarWidth(9999), SIDEBAR_WIDTH.max);
	assert.equal(clampSidebarWidth(300.6), 301);
});
