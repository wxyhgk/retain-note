import assert from 'node:assert/strict';
import test from 'node:test';

import { forget, keep, kept, keepText, keptText, STORED } from '../src/retainnote/common/kept.ts';
import { migrateStorageNames } from '../src/retainnote/common/storage-migration.mjs';

/** A browser's storage, as a map; `refusing`, one that throws at every touch (a private window, storage turned off). */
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

test('kept as JSON, read back; the fallback when none, unreadable, null or failing the check', () => {
	const items = storage();
	assert.deepEqual(kept('a', []), []);
	keep('a', ['x', 'y']);
	assert.equal(items.get('a'), '["x","y"]');
	assert.deepEqual(kept('a', [], Array.isArray), ['x', 'y']);
	items.set('b', '{not json');
	assert.deepEqual(kept('b', { fallback: true }), { fallback: true });
	items.set('c', 'null');
	assert.equal(kept('c', 5), 5);
	items.set('d', '"words"');
	assert.deepEqual(kept('d', [], Array.isArray), []);
	keep('n', 17);
	assert.equal(items.get('n'), '17', 'a number kept as String(number) was');
	assert.equal(kept('n', 16), 17);
	forget('a');
	assert.equal(items.has('a'), false);
});

test('words kept as they are, not as JSON', () => {
	const items = storage();
	assert.equal(keptText(STORED.theme), null);
	keepText(STORED.theme, 'dark');
	assert.equal(items.get('theme'), 'dark');
	assert.equal(keptText('theme'), 'dark');
});

test('storage refused: the fallback, and nothing thrown', () => {
	storage(true);
	assert.deepEqual(kept('a', ['fallback']), ['fallback']);
	assert.equal(keptText('a'), null);
	assert.doesNotThrow(() => keep('a', 1));
	assert.doesNotThrow(() => keepText('a', 'x'));
	assert.doesNotThrow(() => forget('a'));
});

test('the keys the page reads before anything loads are the ones kept so far', () => {
	assert.deepEqual(STORED, { theme: 'theme', sidePanel: 'retainnote.side-panel', lastArticle: 'retainnote.lastArticle', snapshot: 'retainnote.snapshot' });
});

test('the previous browser-storage namespace migrates while newer values win', () => {
	const values = new Map([['studio.side-panel', 'old-panel'], ['retainnote.side-panel', 'new-panel'], ['studio.app.mini.count', '3']]);
	const storage = {
		get length() { return values.size; },
		key(index: number) { return [...values.keys()][index] ?? null; },
		getItem(key: string) { return values.get(key) ?? null; },
		setItem(key: string, value: string) { values.set(key, value); },
		removeItem(key: string) { values.delete(key); },
		clear() { values.clear(); },
	};
	migrateStorageNames(storage);
	assert.deepEqual([...values], [['retainnote.side-panel', 'new-panel'], ['retainnote.app.mini.count', '3']]);
});
