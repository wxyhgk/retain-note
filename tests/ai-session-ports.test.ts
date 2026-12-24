import assert from 'node:assert/strict';
import test from 'node:test';

import { changeStash, stashedTexts, stashKey, STASH_LIMIT, type StashChange } from '../src/retainnote/ai/panel/draft-stash.ts';
import { keepMatch, QUERY_REST, scheduleChatFind, STREAM_REFRESH } from '../src/retainnote/ai/panel/find-refresh.ts';
import { readingBlock, readingOffset } from '../src/retainnote/ai/panel/reading-place.ts';

test('find coalesces a stream without postponing the first lookup or restarting on each chunk', (context) => {
	context.mock.timers.enable({ apis: ['setTimeout'] });
	const runs: number[] = [];
	let revision = 0;
	const work = scheduleChatFind(() => runs.push(revision));
	const chunk = () => { revision++; work.changed(); };
	chunk();
	context.mock.timers.tick(QUERY_REST - 1);
	chunk();
	assert.deepEqual(runs, []);
	context.mock.timers.tick(1);
	assert.deepEqual(runs, [2]);
	for (let i = 0; i < 20; i++) {
		chunk();
		context.mock.timers.tick(STREAM_REFRESH / 20);
	}
	assert.deepEqual(runs, [2, 22]);
	chunk();
	work.stop();
	context.mock.timers.tick(STREAM_REFRESH * 2);
	assert.deepEqual(runs, [2, 22]);
});

test('find retains the selected occurrence after history loads, and the same message after an edit', () => {
	const hit = (id: string, occurrence = 0) => ({ kind: 'message' as const, id, occurrence });
	const chosen = hit('b', 1);
	assert.equal(keepMatch([hit('a'), hit('b'), chosen, hit('b', 2)], chosen, 1), 2);
	assert.equal(keepMatch([hit('a'), hit('a', 1), hit('b'), hit('c')], chosen, 1), 2);
	assert.equal(keepMatch([hit('c')], chosen, 3), 0);
	assert.equal(keepMatch([], chosen, 3), 0);
});

function storage() {
	const table = new Map<string, string>();
	return {
		getItem: (key: string) => table.get(key) ?? null,
		setItem: (key: string, value: string) => { table.set(key, value); },
		removeItem: (key: string) => { table.delete(key); },
	};
}

test('stash preserves whitespace, deduplicates, swaps and undoes within one conversation', () => {
	const db = storage();
	const change = (action: StashChange, text = '') => {
		const result = changeStash('a', action, text, false, db);
		assert.ok('entries' in result);
		return result;
	};
	const original = ' 一\n二 ';
	const saved = change({ kind: 'save' }, original);
	assert.equal(saved.replace, '');
	assert.equal(change({ kind: 'save' }, original).entries.length, 1);
	assert.deepEqual(stashedTexts('b', db), []);
	const swap = change({ kind: 'take', id: saved.entries[0]!.id }, 'current');
	assert.equal(swap.replace, original);
	assert.deepEqual(swap.entries.map((entry) => entry.text), ['current']);
	const removed = change({ kind: 'remove', id: swap.entries[0]!.id });
	assert.equal(removed.replace, undefined);
	assert.equal(db.getItem(stashKey('a')), null);
	assert.deepEqual(change({ kind: 'undo', entry: removed.removed! }).entries, swap.entries);
});

test('stash refuses to clear input on attached content, stale choices, storage failures and limits', () => {
	const db = storage();
	const save = { kind: 'save' } as const;
	for (let i = 0; i < STASH_LIMIT; i++) changeStash('c', save, String(i), false, db);
	const before = stashedTexts('c', db)!;
	const take = { kind: 'take', id: before[0]!.id } as const;
	assert.deepEqual(changeStash('c', save, 'text', true, db), { error: 'attached' });
	assert.deepEqual(changeStash('c', take, 'text', true, db), { error: 'attached' });
	assert.deepEqual(changeStash('c', take, 'a'.repeat(20_001), false, db), { error: 'long' });
	assert.deepEqual(changeStash('c', save, '  ', false, db), { error: 'empty' });
	assert.deepEqual(changeStash('c', save, 'overflow', false, db), { error: 'full' });
	assert.deepEqual(changeStash('c', { ...take, id: 'missing' }, 'text', false, db), { error: 'missing' });
	assert.deepEqual(changeStash('c', take, 'current', false, { ...db, setItem() { throw Error('quota'); } }), { error: 'storage' });
	assert.deepEqual(stashedTexts('c', db), before);
	assert.ok('entries' in changeStash('c', take, 'current', false, db));
	db.setItem(stashKey('c'), 'invalid');
	assert.deepEqual(changeStash('c', save, 'text', false, db), { error: 'storage' });
	assert.equal(db.getItem(stashKey('c')), 'invalid');
});

const block = (markdown: string, top: number, width = 800, height = 100) => ({
	dataset: { markdown }, getBoundingClientRect: () => ({ top, width, height, bottom: top + height }),
});
const row = (...blocks: ReturnType<typeof block>[]) => ({
	getBoundingClientRect: () => ({ top: 50 }), querySelectorAll: () => blocks,
}) as unknown as HTMLElement;

test('reading offset follows the nearest repeated paragraph, rescales within it and falls back if missing', () => {
	const before = row(block('private', 70), block('between', 170), block('private', 270));
	const saved = readingBlock(before, 295)!;
	assert.equal(saved.index, 2);
	assert.equal(JSON.stringify(saved).includes('private'), false);
	assert.equal(readingOffset(before, saved), 245);
	const after = row(block('private', 70), block('between', 170), block('new', 270), block('private', 370, 420, 200));
	assert.equal(readingOffset(after, saved), 370);
	// A duplicate is now exactly where the target used to be. Its neighbour belongs to another passage.
	const shifted = row(block('private', 70), block('new', 170), block('private', 270), block('between', 370), block('private', 470));
	assert.equal(readingOffset(shifted, saved), 445);
	assert.equal(readingOffset(row(block('different', 70)), saved), null);
	assert.equal(readingOffset(after, undefined), null);
	assert.equal(readingBlock(before, 400), undefined);
});
