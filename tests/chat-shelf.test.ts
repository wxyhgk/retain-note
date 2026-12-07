import assert from 'node:assert/strict';
import test from 'node:test';

import type { Conversation } from '../packages/agent-protocol/conversation.ts';
import type { ChatFolder, ChatLibraryShown } from '../src/retainnote/api/library.ts';
import { FOLDER_REVEAL, MANAGER_RECENT, SIDEBAR_RECENT, boxBetween, countLive, edgeScroll, gridHits, lassoChoose, listHits, crumbsOf, dropPlan, filterShelf, folderChoices, folderDepth, folderPath, foldersAbove, foundRows, gridWindow, homeOf, needingYou, offsetsOf, parentOf, placeKey, placeOfKey, placeRows, rangeOf, rowShowing, shelve, sidebarSections, sortRows, treeRows, windowOf, type Row } from '../src/retainnote/shell/chat-shelf.ts';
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

test('a place of 对话管理: the top, its folders and those in no folder; a folder, its folders and conversations; archived ones not; an archived folder whole', () => {
	const shelf = shelve(all, library);
	// The top: the folders at the top (not archived), the conversations in none (one whose folder is gone too).
	assert.deepEqual(keys(placeRows(shelf, { kind: 'root' })).sort(), ['chat:d', 'chat:g', 'chat:h', 'folder:hf', 'folder:ocr']);
	const hf = placeRows(shelf, { kind: 'root' }).find((row) => row.key === 'folder:hf') as Extract<Row, { kind: 'folder' }>;
	// Counted all the way down: a, i, b; not the archived one.
	assert.equal(hf.count, 3);
	assert.deepEqual(keys(placeRows(shelf, { kind: 'folder', id: 'hf' })).sort(), ['chat:a', 'chat:i', 'folder:hf-scf', 'folder:pin']);
	assert.deepEqual(keys(placeRows(shelf, { kind: 'folder', id: 'old' })), ['folder:old-in', 'chat:f']);
	assert.deepEqual(placeRows(shelf, { kind: 'folder', id: 'pin' }), []);
	assert.deepEqual(placeRows(shelf, { kind: 'folder', id: 'nowhere' }), []);
	assert.deepEqual(placeRows(shelve([], null), { kind: 'root' }), []);
	// How many are listed (not those archived, not a 子 AI's).
	assert.equal(countLive(shelf), 7);
});

test('sorted as Finder’s columns: the folders first always; by name (pinyin), AI, time, status; either way', () => {
	const lib: ChatLibraryShown = { folders: [folder('z', '综述'), folder('a', 'AI 笔记')], chats: {} };
	const chats = [chat('x', 3, { title: '北京' }), chat('y', 1, { title: '安徽', agent: { id: 'codex', name: 'Codex' } }), chat('w', 2, { title: '重庆', state: 'running' })];
	const shelf = shelve(chats, lib);
	const rows = placeRows(shelf, { kind: 'root' });
	assert.deepEqual(keys(sortRows(rows, { by: 'time', desc: true })).slice(2), ['chat:y', 'chat:w', 'chat:x']);
	assert.deepEqual(keys(sortRows(rows, { by: 'time', desc: false })).slice(2), ['chat:x', 'chat:w', 'chat:y']);
	// 安徽 北京 重庆 by pinyin (Chinese before Latin, as ICU's zh has it); the folders by name, first either way.
	assert.deepEqual(keys(sortRows(rows, { by: 'name', desc: false })), ['folder:z', 'folder:a', 'chat:y', 'chat:x', 'chat:w']);
	assert.deepEqual(keys(sortRows(rows, { by: 'name', desc: true })), ['folder:a', 'folder:z', 'chat:w', 'chat:x', 'chat:y']);
	assert.deepEqual(keys(sortRows(rows, { by: 'agent', desc: false })).slice(2), ['chat:y', 'chat:w', 'chat:x']);
	assert.deepEqual(keys(sortRows(rows, { by: 'status', desc: false }, (each) => (each.id === 'w' ? 'working' : each.id === 'x' ? 'approval' : null))).slice(2), ['chat:x', 'chat:w', 'chat:y']);
});

test('最近 (any folder, the latest few), 要你处理 (the 子 AI too, the most urgent first), 已归档', () => {
	const many = Array.from({ length: MANAGER_RECENT + 5 }, (_, at) => chat(`n${at}`, at));
	const shelf = shelve(many, { folders: [folder('f', 'F')], chats: { n1: { folder: 'f' } } });
	const recent = placeRows(shelf, { kind: 'recent' });
	assert.equal(recent.length, MANAGER_RECENT);
	assert.equal(recent[0]!.key, 'chat:n0');
	assert.equal((recent[1] as Extract<Row, { kind: 'chat' }>).path, 'F');

	const parent = chat('p', 1);
	const child = chat('child', 1, { delegatedFrom: { conversationId: 'p' } } as Partial<Conversation>);
	const statuses: Record<string, ChatStatus> = { a: 'unseen', child: 'approval', c: 'working', p: 'failed' };
	const withTeam = shelve([...all, parent, child], library);
	assert.deepEqual(needingYou(withTeam, (each) => statuses[each.id] ?? null).map((each) => each.id), ['child', 'c', 'p', 'a']);
	// Listed: the 子 AI's by the one it was delegated from (once).
	assert.deepEqual(keys(placeRows(withTeam, { kind: 'attention' }, { statusOf: (each) => statuses[each.id] ?? null })), ['chat:p', 'chat:c', 'chat:a']);
	assert.deepEqual(placeRows(withTeam, { kind: 'attention' }), []);
	// The 子 AI's: not listed on their own, under the one it was delegated from.
	assert.equal(placeRows(withTeam, { kind: 'root' }).some((row) => row.key === 'chat:child'), false);
	assert.deepEqual(withTeam.under.get('p')?.map((each) => each.id), ['child']);

	// 已归档: the archived folder (with all in it), the archived conversations not in it.
	const shelf2 = shelve(all, library);
	assert.deepEqual(keys(placeRows(shelf2, { kind: 'archived' })), ['folder:old', 'chat:e', 'chat:j']);
	assert.equal((placeRows(shelf2, { kind: 'archived' })[0] as Extract<Row, { kind: 'folder' }>).count, 2);
});

test('the left column’s short list: 要你处理, 置顶 (folders and conversations anywhere), 最近 (the latest of the rest); each once', () => {
	const many = Array.from({ length: 20 }, (_, at) => chat(`n${at}`, at + 1));
	const lib: ChatLibraryShown = { folders: [folder('f', 'F'), folder('pf', '常看', 'f', { pinned: true }), folder('old', '旧', null, { archived: true, pinned: true })], chats: { n0: { pinned: true, folder: 'f' }, n2: { archived: true }, n3: { folder: 'old' } } };
	const shelf = shelve(many, lib);
	const sections = sidebarSections(shelf, (each) => (each.id === 'n0' || each.id === 'n5' ? 'working' : null));
	assert.deepEqual(sections.attention.map((row) => row.key), ['chat:n0', 'chat:n5']);
	// Pinned: the folder (not the archived one), and no conversation already above.
	assert.deepEqual(sections.pinned.map((row) => row.key), ['folder:pf']);
	assert.equal((sections.pinned[0] as Extract<Row, { kind: 'folder' }>).path, 'F');
	assert.equal(sections.recent.length, SIDEBAR_RECENT);
	assert.deepEqual(sections.recent.slice(0, 3).map((row) => row.key), ['chat:n1', 'chat:n4', 'chat:n6']);
	// Nothing waiting: the pinned one in 置顶, not in 最近.
	const calm = sidebarSections(shelf, () => null);
	assert.deepEqual(calm.pinned.map((row) => row.key), ['folder:pf', 'chat:n0']);
	assert.equal(calm.recent.some((row) => row.key === 'chat:n0'), false);
	assert.equal((calm.pinned[1] as Extract<Row, { kind: 'chat' }>).path, 'F');
});

test('the left column, as OpenChamber’s folders: a pinned folder opened lists what is in it a level in, its own (none of it in 最近); 显示更多', () => {
	const many = Array.from({ length: 30 }, (_, at) => chat(`m${at}`, at + 1));
	const placedIn = Object.fromEntries(many.slice(0, 14).map((each) => [each.id, { folder: 'pf' }]));
	const lib: ChatLibraryShown = { folders: [folder('pf', '常看', null, { pinned: true }), folder('sub', '下层', 'pf'), folder('pinsub', '也置顶', 'pf', { pinned: true })], chats: { ...placedIn, m1: { folder: 'pf', pinned: true }, m20: { folder: 'sub' } } };
	const shelf = shelve(many, lib);
	// Shut: the folder alone, what is in it still in 最近.
	const shut = sidebarSections(shelf, () => null);
	assert.deepEqual(shut.pinned.map((row) => row.key), ['folder:pf', 'folder:pinsub', 'chat:m1'], 'the busiest folder first, then the conversations');
	const pf = shut.pinned.find((row) => row.key === 'folder:pf') as Extract<ReturnType<typeof sidebarSections>['pinned'][number], { kind: 'folder' }>;
	assert.equal(pf.open, false);
	assert.equal(pf.kids, true);
	assert.equal(shut.recent.some((row) => row.key === 'chat:m0'), true);
	// Opened: its folder (not the pinned one: that is at the top), then its conversations (not the pinned m1), the first ten, then 显示更多.
	const open = sidebarSections(shelf, () => null, SIDEBAR_RECENT, { opened: new Set(['pf']) });
	const at = open.pinned.findIndex((row) => row.key === 'folder:pf');
	const under = open.pinned.slice(at + 1, at + 1 + 1 + FOLDER_REVEAL + 1);
	assert.deepEqual(under.map((row) => [row.key, 'depth' in row ? row.depth : null]).slice(0, 3), [['folder:sub', 1], ['chat:m0', 1], ['chat:m2', 1]]);
	assert.equal(under.at(-1)?.kind, 'reveal');
	assert.deepEqual((under.at(-1) as Extract<typeof under[number], { kind: 'reveal' }>).hidden.map((each) => each.id), ['m11', 'm12', 'm13']);
	assert.equal(open.pinned.filter((row) => row.key === 'chat:m1').length, 1, 'the pinned conversation once, at the top level');
	// What is in it, its own: none in 最近 (m20, in the shut folder under it, still is).
	assert.equal(open.recent.some((row) => ['chat:m0', 'chat:m11', 'chat:m13'].includes(row.key)), false);
	assert.equal(open.recent.some((row) => row.key === 'chat:m20'), true);
	// 显示更多: as many as asked for.
	const more = sidebarSections(shelf, () => null, SIDEBAR_RECENT, { opened: new Set(['pf']), reveal: new Map([['pf', 20], ['recent', 12]]) });
	assert.equal(more.pinned.some((row) => row.kind === 'reveal'), false);
	assert.equal(more.recent.length, 12);
	assert.equal(more.recentHidden.length, open.recent.length + open.recentHidden.length - 12);
});

test('the tree of folders: by name, those inside only under an open one; archived ones not; the folders above a place', () => {
	const shelf = shelve(all, library);
	assert.deepEqual(treeRows(shelf, new Set()).map(({ row, depth, kids }) => [row.key, depth, kids]), [['folder:hf', 1, true], ['folder:ocr', 1, false]]);
	assert.deepEqual(treeRows(shelf, new Set(['hf'])).map(({ row, depth }) => [row.key, depth]), [['folder:hf', 1], ['folder:pin', 2], ['folder:hf-scf', 2], ['folder:ocr', 1]], '常看 (chang) before SCF: by pinyin');
	assert.equal(treeRows(shelf, new Set(['hf']))[0]!.open, true);
	assert.deepEqual(foldersAbove(shelf, { kind: 'folder', id: 'hf-scf' }), ['hf']);
	assert.deepEqual(foldersAbove(shelf, { kind: 'root' }), []);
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
	const rows = placeRows(shelf, { kind: 'folder', id: 'hf-scf' });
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

test('a long grid drawn a window at a time; ⇧-click chooses from the anchor', () => {
	// 10 000 tiles, 6 across, 116px a row: the rows in sight and two more each side.
	assert.deepEqual(gridWindow(10_000, 6, 116, 0, 600), [0, 6 * 8]);
	const [first, last] = gridWindow(10_000, 6, 116, 116 * 500, 600);
	assert.equal(first, 6 * 498);
	assert.ok(last - first <= 6 * 10);
	assert.deepEqual(gridWindow(5, 6, 116, 0, 600), [0, 5]);
	assert.deepEqual(rangeOf(['a', 'b', 'c', 'd'], 'c', 'a'), ['a', 'b', 'c']);
	assert.deepEqual(rangeOf(['a', 'b', 'c'], null, 'b'), ['b']);
	assert.deepEqual(rangeOf(['a', 'b'], 'a', 'z'), []);
});

test('a lasso: the rows and tiles it touches, from where they are (those out of sight too); what is chosen after, as in Finder', () => {
	// Rows 30px tall from 2px: dragged from y 40 down to y 100 touches rows 1, 2, 3.
	assert.deepEqual(boxBetween({ x: 50, y: 100 }, { x: 10, y: 40 }), { left: 10, top: 40, right: 50, bottom: 100 });
	assert.deepEqual(listHits(10, 30, 2, boxBetween({ x: 10, y: 40 }, { x: 50, y: 100 })), [1, 4]);
	// A flat one (dragged sideways) still touches the row it is in.
	assert.deepEqual(listHits(10, 30, 2, { left: 0, top: 50, right: 90, bottom: 50 }), [1, 2]);
	// Far down a list of 2000 (scrolled there): from where they are, not what is drawn.
	assert.deepEqual(listHits(2000, 30, 2, { left: 0, top: 2 + 30 * 1500 + 5, right: 10, bottom: 2 + 30 * 1600 }), [1500, 1601]);
	// Below the last row, above the first: none; past the end: up to the last.
	assert.deepEqual(listHits(3, 30, 2, { left: 0, top: 200, right: 10, bottom: 400 }), [0, 0]);
	assert.deepEqual(listHits(3, 30, 2, { left: 0, top: -50, right: 10, bottom: 1 }), [0, 0]);
	assert.deepEqual(listHits(3, 30, 2, { left: 0, top: 40, right: 10, bottom: 9999 }), [1, 3]);
	assert.deepEqual(listHits(0, 30, 2, { left: 0, top: 0, right: 10, bottom: 100 }), [0, 0]);

	// Tiles 112 × 116 in cells from (8, 8), 4 across, the tile 4px in from its cell: the gaps touch none.
	const cell = { width: 112, height: 116 };
	const origin = { left: 8, top: 8 };
	assert.deepEqual(gridHits(10, 4, cell, 4, origin, { left: 60, top: 60, right: 180, bottom: 70 }), [0, 1]);
	assert.deepEqual(gridHits(10, 4, cell, 4, origin, { left: 60, top: 60, right: 180, bottom: 200 }), [0, 1, 4, 5]);
	// In the gap between two tiles (x 118–126): none.
	assert.deepEqual(gridHits(10, 4, cell, 4, origin, { left: 119, top: 10, right: 123, bottom: 300 }), []);
	// The last row, short: only the tiles there are.
	assert.deepEqual(gridHits(10, 4, cell, 4, origin, { left: 0, top: 8 + 2 * 116 + 10, right: 9999, bottom: 9999 }), [8, 9]);
	// Far down 10 000 tiles: those rows' tiles.
	assert.deepEqual(gridHits(10_000, 4, cell, 4, origin, { left: 0, top: 8 + 116 * 2000 + 20, right: 20, bottom: 8 + 116 * 2001 + 20 }), [8000, 8004]);

	// Chosen after: only those touched; ⇧ added; ⌘ turned over. In the list's order.
	const keys = ['a', 'b', 'c', 'd', 'e'];
	assert.deepEqual(lassoChoose(keys, ['a'], ['d', 'c'], 'replace'), ['c', 'd']);
	assert.deepEqual(lassoChoose(keys, ['e', 'a'], ['c', 'd'], 'add'), ['a', 'c', 'd', 'e']);
	assert.deepEqual(lassoChoose(keys, ['a', 'c'], ['c', 'd'], 'toggle'), ['a', 'd']);
	assert.deepEqual(lassoChoose(keys, ['gone'], [], 'add'), []);

	// Scrolling while near an edge: none inside, faster nearer, fastest past it.
	assert.equal(edgeScroll(300, 100, 700), 0);
	assert.ok(edgeScroll(690, 100, 700) > 0 && edgeScroll(690, 100, 700) < edgeScroll(699, 100, 700));
	assert.equal(edgeScroll(900, 100, 700), 24);
	assert.equal(edgeScroll(50, 100, 700), -24);
	assert.ok(edgeScroll(110, 100, 700) < 0);
});
