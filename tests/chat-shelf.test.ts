import assert from 'node:assert/strict';
import test from 'node:test';

import type { Conversation } from '../packages/agent-protocol/conversation.ts';
import type { ChatFolder, ChatLibraryShown } from '../src/retainnote/api/library.ts';
import { RECENT_MAX, crumbsOf, dropPlan, filterShelf, folderChoices, folderDepth, folderPath, foundRows, homeOf, levelRows, needingYou, offsetsOf, parentOf, placeKey, placeOfKey, rowShowing, shelve, windowOf, type Row } from '../src/retainnote/shell/chat-shelf.ts';
import type { ChatStatus } from '../src/retainnote/shell/chat-status.ts';

const NOW = Date.parse('2026-11-22T12:00:00Z');
const daysAgo = (days: number) => new Date(NOW - days * 24 * 60 * 60 * 1000).toISOString();
const chat = (id: string, days: number, extra: Partial<Conversation> = {}): Conversation => ({ id, title: id, updated: daysAgo(days), created: daysAgo(days), state: 'saved', agent: { id: 'pi', name: 'pi' }, ...extra }) as Conversation;
const folder = (id: string, name: string, parent: string | null = null, extra: Partial<ChatFolder> = {}): ChatFolder => ({ id, name, parent, created: NOW - 100 * 24 * 60 * 60 * 1000, ...extra });
/** A level as its rows' keys. */
const keys = (rows: Row[]) => rows.map((row) => row.key);

const library: ChatLibraryShown = {
	folders: [folder('hf', 'HF'), folder('hf-scf', 'SCF', 'hf'), folder('ocr', 'OCR'), folder('pin', '常看', 'hf', { pinned: true }), folder('old', '旧的', null, { archived: true }), folder('old-in', '旧里的', 'old')],
	chats: {
		a: { folder: 'hf' },
		b: { folder: 'hf-scf' },
		c: { folder: 'ocr' },
		d: { pinned: true },
		e: { archived: true },
		f: { folder: 'old' },
		g: { folder: 'gone' },
		i: { folder: 'hf', pinned: true },
		j: { folder: 'hf', archived: true },
		k: { folder: 'old-in' },
	},
};
const all = [chat('a', 10), chat('b', 1, { state: 'running' }), chat('c', 3), chat('d', 2), chat('e', 1), chat('f', 1), chat('g', 20), chat('h', 40), chat('i', 5), chat('j', 2), chat('k', 6)];

test('the top: 最近, 已归档; what is pinned (anywhere); the folders at the top, the busiest first; those in no folder, newest first', () => {
	const shelf = shelve(all, library);
	assert.deepEqual(keys(levelRows(shelf, { kind: 'root' })), [
		'smart:recent',
		'smart:archived',
		'gap:2',
		'folder:pin',
		'chat:d',
		'chat:i',
		'gap:6',
		// HF holds b (a day ago), so before OCR (3 days).
		'folder:hf',
		'folder:ocr',
		'gap:9',
		// In no folder: one whose folder is gone too.
		'chat:g',
		'chat:h',
	]);
	const rows = levelRows(shelf, { kind: 'root' });
	const pinned = rows.find((row) => row.key === 'chat:i') as Extract<Row, { kind: 'chat' }>;
	assert.equal(pinned.path, 'HF', 'pinned out of its folder: where it is beside it');
	const hf = rows.find((row) => row.key === 'folder:hf') as Extract<Row, { kind: 'folder' }>;
	// Counted all the way down: a, i, b; not the archived one.
	assert.equal(hf.count, 3);
	// Something waiting for the author: 要你处理, after 最近.
	const busy = levelRows(shelf, { kind: 'root' }, { statusOf: (each) => (each.id === 'b' ? 'approval' : null) });
	assert.deepEqual(keys(busy).slice(0, 3), ['smart:recent', 'smart:attention', 'smart:archived']);
	assert.equal((busy[1] as Extract<Row, { kind: 'smart' }>).count, 1);
	// Nothing archived: 已归档 there all the same (a place to drop things); nothing at all: none.
	const plain = shelve([chat('x', 1)], null);
	assert.deepEqual(keys(levelRows(plain, { kind: 'root' })), ['smart:recent', 'smart:archived', 'gap:2', 'chat:x']);
	assert.deepEqual(levelRows(shelve([], null), { kind: 'root' }), []);
});

test('a folder: what is pinned in it first, then its folders, then its conversations newest first; archived ones not; an archived folder whole', () => {
	const shelf = shelve(all, library);
	assert.deepEqual(keys(levelRows(shelf, { kind: 'folder', id: 'hf' })), ['folder:pin', 'chat:i', 'gap:2', 'folder:hf-scf', 'gap:4', 'chat:a']);
	assert.deepEqual(keys(levelRows(shelf, { kind: 'folder', id: 'old' })), ['folder:old-in', 'gap:1', 'chat:f']);
	// Empty, or gone: says so.
	assert.deepEqual(levelRows(shelf, { kind: 'folder', id: 'pin' }).map((row) => row.kind), ['empty']);
	assert.deepEqual(levelRows(shelf, { kind: 'folder', id: 'nowhere' }).map((row) => row.kind), ['empty']);
});

test('最近 (any folder, the latest few), 要你处理 (the 子 AI too, the most urgent first), 已归档', () => {
	const many = Array.from({ length: RECENT_MAX + 5 }, (_, at) => chat(`n${at}`, at));
	const shelf = shelve(many, { folders: [folder('f', 'F')], chats: { n1: { folder: 'f' } } });
	const recent = levelRows(shelf, { kind: 'recent' });
	assert.equal(recent.length, RECENT_MAX);
	assert.equal(recent[0]!.key, 'chat:n0');
	assert.equal((recent[1] as Extract<Row, { kind: 'chat' }>).path, 'F');

	const parent = chat('p', 1);
	const child = chat('child', 1, { delegatedFrom: { conversationId: 'p' } } as Partial<Conversation>);
	const statuses: Record<string, ChatStatus> = { a: 'unseen', child: 'approval', c: 'working', p: 'failed' };
	const withTeam = shelve([...all, parent, child], library);
	assert.deepEqual(needingYou(withTeam, (each) => statuses[each.id] ?? null).map((each) => each.id), ['child', 'c', 'p', 'a']);
	assert.deepEqual(keys(levelRows(withTeam, { kind: 'attention' }, { statusOf: (each) => statuses[each.id] ?? null })), ['chat:child', 'chat:c', 'chat:p', 'chat:a']);
	assert.deepEqual(levelRows(withTeam, { kind: 'attention' }).map((row) => row.kind), ['empty']);
	// The 子 AI's: not listed on their own, under the one it was delegated from.
	assert.equal(levelRows(withTeam, { kind: 'root' }).some((row) => row.key === 'chat:child'), false);
	assert.deepEqual(withTeam.under.get('p')?.map((each) => each.id), ['child']);

	// 已归档: the archived folder (with all in it), the archived conversations not in it.
	const shelf2 = shelve(all, library);
	assert.deepEqual(keys(levelRows(shelf2, { kind: 'archived' })), ['folder:old', 'chat:e', 'chat:j']);
	assert.equal((levelRows(shelf2, { kind: 'archived' })[0] as Extract<Row, { kind: 'folder' }>).count, 2);
});

test('the path, the place above, where a conversation lives, the row showing it', () => {
	const parent = chat('p', 1);
	const child = chat('child', 1, { delegatedFrom: { conversationId: 'p' } } as Partial<Conversation>);
	const shelf = shelve([...all, parent, child], { ...library, chats: { ...library.chats, p: { folder: 'hf-scf' } } });
	assert.deepEqual(crumbsOf(shelf, { kind: 'folder', id: 'hf-scf' }).map((each) => [placeKey(each.place), each.name]), [['root', null], ['folder:hf', 'HF'], ['folder:hf-scf', 'SCF']]);
	assert.deepEqual(crumbsOf(shelf, { kind: 'recent' }).map((each) => placeKey(each.place)), ['root', 'recent']);
	assert.deepEqual(parentOf(shelf, { kind: 'folder', id: 'hf-scf' }), { kind: 'folder', id: 'hf' });
	assert.deepEqual(parentOf(shelf, { kind: 'folder', id: 'hf' }), { kind: 'root' });
	assert.deepEqual(parentOf(shelf, { kind: 'folder', id: 'old' }), { kind: 'archived' });
	assert.equal(parentOf(shelf, { kind: 'root' }), null);
	assert.deepEqual(homeOf(shelf, 'b'), { kind: 'folder', id: 'hf-scf' });
	assert.deepEqual(homeOf(shelf, 'h'), { kind: 'root' });
	assert.deepEqual(homeOf(shelf, 'd'), { kind: 'root' });
	assert.deepEqual(homeOf(shelf, 'e'), { kind: 'archived' });
	assert.deepEqual(homeOf(shelf, 'k'), { kind: 'folder', id: 'old-in' });
	assert.deepEqual(homeOf(shelf, 'child'), { kind: 'folder', id: 'hf-scf' }, 'a 子 AI’s: where its parent lives');
	assert.equal(homeOf(shelf, 'nobody'), null);
	const rows = levelRows(shelf, { kind: 'folder', id: 'hf-scf' });
	assert.equal(rows[rowShowing(shelf, rows, 'child')]!.key, 'chat:p');
	assert.equal(rowShowing(shelf, rows, 'h'), -1);
	assert.deepEqual(placeOfKey('folder:x'), { kind: 'folder', id: 'x' });
	assert.equal(placeOfKey('folder:'), null);
	assert.equal(placeOfKey(3), null);
});

test('the filter: conversations by title or their folder’s path, archived last; folders by path; as rows', () => {
	const lib: ChatLibraryShown = { folders: [folder('top', '课题'), folder('hf', 'HF 推导', 'top')], chats: { a: { folder: 'hf' }, b: { archived: true } } };
	const chats = [chat('a', 5, { title: '密度矩阵' }), { ...chat('b', 1), title: 'HF 的收敛' }, { ...chat('c', 2), title: '别的' }];
	const found = filterShelf(chats, lib, 'hf');
	assert.deepEqual(found.chats.map((each) => [each.chat.id, each.path, each.archived]), [['a', '课题 / HF 推导', false], ['b', '', true]]);
	assert.deepEqual(found.folders.map((each) => each.path), ['课题 / HF 推导']);
	assert.deepEqual(keys(foundRows(shelve(chats, lib), found)), ['folder:hf', 'chat:a', 'chat:b']);
	assert.equal((foundRows(shelve(chats, lib), found)[0] as Extract<Row, { kind: 'folder' }>).path, '课题');
	assert.deepEqual(filterShelf(chats, lib, '课题 密度').chats.map((each) => each.chat.id), ['a']);
	assert.deepEqual(filterShelf(chats, lib, '  ').chats, []);
});

test('folder choices: by path, not archived ones, not a folder into itself', () => {
	const lib: ChatLibraryShown = { folders: [folder('top', '课题'), folder('hf', 'HF', 'top'), folder('x', '归档的', null, { archived: true }), folder('ocr', 'OCR')], chats: {} };
	assert.deepEqual(folderChoices(lib).map((each) => each.path), ['OCR', '课题', '课题 / HF']);
	assert.deepEqual(folderChoices(lib, 'hf').map((each) => each.id), ['hf']);
	assert.deepEqual(folderChoices(lib, '', { except: 'top' }).map((each) => each.id), ['ocr']);
	assert.equal(folderPath(lib.folders, 'hf'), '课题 / HF');
	assert.equal(folderDepth(lib.folders, 'hf'), 2);
});

test('drops: onto a folder, the top, 已归档; those that make no sense refused', () => {
	const lib: ChatLibraryShown = {
		folders: [folder('a', 'A'), folder('b', 'B', 'a'), folder('c', 'C', 'b'), folder('d', 'D', 'c'), folder('x', 'X'), folder('y', 'Y', 'x'), folder('old', '旧', null, { archived: true }), folder('p', 'P', null, { pinned: true })],
		chats: { one: { folder: 'a' }, two: {}, three: { pinned: true }, four: { archived: true } },
	};
	const chats = (...ids: string[]) => ({ chats: ids, folders: [] });
	const folders = (...ids: string[]) => ({ chats: [], folders: ids });
	const into = (id: string) => ({ kind: 'folder', id }) as const;

	// Conversations into a folder: out of 已归档 too, pinned kept; already there: nothing to do.
	assert.deepEqual(dropPlan(lib, chats('two', 'three', 'four'), into('x')), { chats: { ids: ['two', 'three', 'four'], change: { folder: 'x', archived: false } }, folders: [] });
	assert.equal(dropPlan(lib, chats('one'), into('a')), null);
	assert.deepEqual(dropPlan(lib, chats('one', 'two'), into('a'))?.chats?.ids, ['two']);
	// Not into an archived folder.
	assert.equal(dropPlan(lib, chats('two'), into('old')), null);
	// The top: out of their folder, folders too.
	assert.deepEqual(dropPlan(lib, chats('one', 'two'), { kind: 'root' })?.chats, { ids: ['one'], change: { folder: null, archived: false } });
	assert.equal(dropPlan(lib, chats('two'), { kind: 'root' }), null);
	assert.deepEqual(dropPlan(lib, folders('y', 'x'), { kind: 'root' })?.folders, [{ id: 'y', change: { parent: null, archived: false } }]);
	// Folders into folders: not into itself or one inside it, not deeper than 4, not where it is.
	assert.deepEqual(dropPlan(lib, folders('x'), into('a'))?.folders, [{ id: 'x', change: { parent: 'a', archived: false } }]);
	assert.equal(dropPlan(lib, folders('a'), into('c')), null);
	assert.equal(dropPlan(lib, folders('a'), into('a')), null);
	assert.equal(dropPlan(lib, folders('x'), into('c')), null, 'X and Y under C: 5 deep');
	assert.ok(dropPlan(lib, folders('y'), into('c')));
	assert.equal(dropPlan(lib, folders('y'), into('x')), null);
	// 已归档: archived; 最近 and 要你处理 take nothing.
	assert.deepEqual(dropPlan(lib, chats('two', 'four'), { kind: 'archived' })?.chats, { ids: ['two'], change: { archived: true } });
	assert.deepEqual(dropPlan(lib, folders('x'), { kind: 'archived' })?.folders, [{ id: 'x', change: { archived: true } }]);
	assert.equal(dropPlan(lib, chats('two'), { kind: 'recent' }), null);
	assert.equal(dropPlan(lib, chats('two'), { kind: 'attention' }), null);
	assert.equal(dropPlan(lib, chats(), into('x')), null);
});

test('a long level drawn a window at a time: the rows in sight and a few more', () => {
	const offsets = offsetsOf(Array.from({ length: 2000 }, (_, at) => (at === 0 ? 54 : 32)));
	assert.equal(offsets.length, 2001);
	assert.equal(offsets[1], 54);
	assert.equal(offsets.at(-1), 54 + 1999 * 32);
	// Row 19 spans 630–662 px: the last in sight.
	assert.deepEqual(windowOf(offsets, 0, 640, 0), [0, 20]);
	const [first, last] = windowOf(offsets, 32_000, 640, 10);
	assert.ok(first > 900 && last < 1050 && last - first < 50, `${first}–${last}`);
	assert.deepEqual(windowOf(offsets, 1e9, 640, 5), [1994, 2000]);
	assert.deepEqual(windowOf([0], 0, 640), [0, 0]);
});
