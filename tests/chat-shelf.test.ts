import assert from 'node:assert/strict';
import test from 'node:test';

import type { Conversation } from '../packages/agent-protocol/conversation.ts';
import type { ChatFolder, ChatLibraryShown } from '../src/retainnote/api/library.ts';
import { ROOT, chatKey, dropPlan, filterShelf, folderChoices, folderDepth, folderKey, folderPath, foundTree, partKey, shelfTree, shelve, splitEarlier, type ShelfItem, type ShelfTree } from '../src/retainnote/shell/chat-shelf.ts';

const NOW = Date.parse('2026-11-22T12:00:00Z');
const daysAgo = (days: number) => new Date(NOW - days * 24 * 60 * 60 * 1000).toISOString();
const chat = (id: string, days: number, extra: Partial<Conversation> = {}): Conversation => ({ id, title: id, updated: daysAgo(days), created: daysAgo(days), state: 'saved', agent: { id: 'pi', name: 'pi' }, ...extra }) as Conversation;
const folder = (id: string, name: string, parent: string | null = null, extra: Partial<ChatFolder> = {}): ChatFolder => ({ id, name, parent, created: NOW - 100 * 24 * 60 * 60 * 1000, ...extra });
const ids = (chats: Conversation[]) => chats.map((each) => each.id);

test('shelved: pinned, folders by their latest conversation (nested), those in no folder, archived', () => {
	const library: ChatLibraryShown = {
		folders: [folder('hf', 'HF'), folder('hf-scf', 'SCF', 'hf'), folder('ocr', 'OCR'), folder('pin', '常看', null, { pinned: true }), folder('old', '旧的', null, { archived: true })],
		chats: {
			a: { folder: 'hf' },
			b: { folder: 'hf-scf' },
			c: { folder: 'ocr' },
			d: { pinned: true },
			e: { archived: true },
			f: { folder: 'old' },
			g: { folder: 'gone' },
		},
	};
	const shelf = shelve([chat('a', 10), chat('b', 1, { state: 'running' }), chat('c', 3), chat('d', 2), chat('e', 1), chat('f', 1), chat('g', 20), chat('h', 40)], library, NOW);
	assert.deepEqual(shelf.pinnedFolders.map((node) => node.folder.id), ['pin']);
	assert.deepEqual(ids(shelf.pinnedChats), ['d']);
	// HF holds b (a day ago, at work), so before OCR (3 days); counted all the way down.
	assert.deepEqual(shelf.folders.map((node) => node.folder.id), ['hf', 'ocr']);
	const hf = shelf.folders[0]!;
	assert.equal(hf.count, 2);
	assert.equal(hf.busy, true);
	assert.equal(hf.folders[0]!.path, 'HF / SCF');
	assert.deepEqual(ids(hf.chats), ['a']);
	// 未归类: in no folder (one whose folder is gone counts), newest first; each listed once: not those in a folder,
	// pinned or archived.
	assert.deepEqual(ids(shelf.loose), ['g', 'h']);
	assert.equal([...ids(shelf.loose), ...ids(shelf.pinnedChats)].filter((id) => ['a', 'b', 'c'].includes(id)).length, 0);
	assert.deepEqual(shelf.archivedFolders.map((node) => node.folder.id), ['old']);
	assert.deepEqual(ids(shelf.archivedFolders[0]!.chats), ['f']);
	assert.deepEqual(ids(shelf.archivedChats), ['e']);
});

test('folders not touched for 14 days go into 其他文件夹; one at work does not', () => {
	const library: ChatLibraryShown = { folders: [folder('new', 'N'), folder('quiet', 'Q'), folder('busy', 'B'), folder('empty', 'E')], chats: { a: { folder: 'new' }, b: { folder: 'quiet' }, c: { folder: 'busy' } } };
	const shelf = shelve([chat('a', 2), chat('b', 20), chat('c', 30, { state: 'running' })], library, NOW);
	assert.deepEqual(shelf.folders.map((node) => node.folder.id), ['new', 'busy']);
	assert.deepEqual(shelf.quiet.map((node) => node.folder.id), ['quiet', 'empty']);
});

test('a folder archived inside one that is not: gone from it, listed under 已归档 with its path', () => {
	const library: ChatLibraryShown = { folders: [folder('top', '课题', null, { created: NOW }), folder('sub', 'HF', 'top', { archived: true })], chats: { a: { folder: 'sub' } } };
	const shelf = shelve([chat('a', 1)], library, NOW);
	assert.deepEqual(shelf.folders[0]!.folders, []);
	assert.equal(shelf.folders[0]!.count, 0);
	assert.equal(shelf.archivedFolders[0]!.path, '课题 / HF');
	assert.deepEqual(ids(shelf.loose), []);
});

test('更早: older than 30 days (未归类: than 7), those at work never', () => {
	const { recent, earlier } = splitEarlier([chat('a', 1), chat('b', 31), chat('c', 60, { state: 'running' })], NOW);
	assert.deepEqual(ids(recent), ['a', 'c']);
	assert.deepEqual(ids(earlier), ['b']);
	const loose = splitEarlier([chat('a', 1), chat('b', 8), chat('c', 60, { state: 'running' })], NOW, 7);
	assert.deepEqual(ids(loose.recent), ['a', 'c']);
	assert.deepEqual(ids(loose.earlier), ['b']);
});

test('the filter: conversations by title or their folder’s path, archived last; folders by path', () => {
	const library: ChatLibraryShown = { folders: [folder('top', '课题'), folder('hf', 'HF 推导', 'top')], chats: { a: { folder: 'hf' }, b: { archived: true } } };
	const chats = [chat('a', 5, { title: '密度矩阵' }), { ...chat('b', 1), title: 'HF 的收敛' }, { ...chat('c', 2), title: '别的' }];
	const found = filterShelf(chats, library, 'hf');
	assert.deepEqual(found.chats.map((each) => [each.chat.id, each.path, each.archived]), [['a', '课题 / HF 推导', false], ['b', '', true]]);
	assert.deepEqual(found.folders.map((each) => each.path), ['课题 / HF 推导']);
	// Each word somewhere.
	assert.deepEqual(filterShelf(chats, library, '课题 密度').chats.map((each) => each.chat.id), ['a']);
	assert.deepEqual(filterShelf(chats, library, '  ').chats, []);
});

test('folder choices: by path, not archived ones, not a folder into itself', () => {
	const library: ChatLibraryShown = { folders: [folder('top', '课题'), folder('hf', 'HF', 'top'), folder('x', '归档的', null, { archived: true }), folder('ocr', 'OCR')], chats: {} };
	assert.deepEqual(folderChoices(library).map((each) => each.path), ['OCR', '课题', '课题 / HF']);
	assert.deepEqual(folderChoices(library, 'hf').map((each) => each.id), ['hf']);
	assert.deepEqual(folderChoices(library, '', { except: 'top' }).map((each) => each.id), ['ocr']);
	assert.equal(folderPath(library.folders, 'hf'), '课题 / HF');
	assert.equal(folderDepth(library.folders, 'hf'), 2);
});

/** Every line under `key`, all the way down (folded ones too), in order. */
function walk(tree: ShelfTree, key = ROOT): string[] {
	return (tree.children.get(key) ?? []).flatMap((child) => [child, ...walk(tree, child)]);
}

test('the tree: each conversation once (pinned ones out of their folder, pinned folders out of theirs), parts in order, 更早 and 其他文件夹 folding the old', () => {
	const library: ChatLibraryShown = {
		folders: [
			folder('top', '课题', null, { created: NOW }),
			folder('sub', 'HF', 'top', { created: NOW }),
			folder('pin-sub', '常看的', 'top', { pinned: true, created: NOW }),
			folder('arch', '旧', null, { archived: true }),
			folder('arch-sub', '旧里的', 'arch', { pinned: true }),
			folder('quiet', '放下的'),
		],
		chats: {
			a: { folder: 'top' },
			b: { folder: 'sub' },
			c: { folder: 'top', pinned: true },
			d: { folder: 'pin-sub' },
			e: { folder: 'arch' },
			f: { folder: 'arch-sub', pinned: true },
			g: { archived: true, pinned: true },
			h: { folder: 'top' },
			i: { folder: 'quiet' },
			j: { folder: 'gone' },
		},
	};
	const all = [chat('a', 1), chat('b', 2), chat('c', 3), chat('d', 4), chat('e', 5), chat('f', 6), chat('g', 7), chat('h', 40), chat('i', 20), chat('j', 9), chat('k', 1), chat('l', 3)];
	const tree = shelfTree(shelve(all, library, NOW), { now: NOW });
	const lines = walk(tree);
	const listed = lines.filter((key) => key.startsWith('chat:'));
	assert.deepEqual([...listed].sort(), all.map((each) => chatKey(each.id)).sort(), 'every conversation, once');
	assert.equal(new Set(lines).size, lines.length, 'no line twice');
	assert.deepEqual(tree.children.get(ROOT), [partKey('pinned'), partKey('folders'), partKey('loose'), partKey('archived')]);
	// 置顶: the pinned folder (not again inside 课题), the pinned conversation (with where it is).
	assert.deepEqual(tree.children.get(partKey('pinned')), [folderKey('pin-sub'), chatKey('c')]);
	const pinned = tree.items.get(chatKey('c')) as Extract<ShelfItem, { kind: 'chat' }>;
	assert.equal(pinned.path, '课题');
	assert.equal(tree.parents.get(chatKey('d')), folderKey('pin-sub'));
	// 课题: its folder, its conversations; the one of 40 days ago under 更早.
	assert.deepEqual(tree.children.get(folderKey('top')), [folderKey('sub'), chatKey('a'), `earlier:${folderKey('top')}`]);
	assert.deepEqual(tree.children.get(`earlier:${folderKey('top')}`), [chatKey('h')]);
	assert.equal((tree.items.get(folderKey('top')) as Extract<ShelfItem, { kind: 'folder' }>).node.count, 3);
	// 放下的 (20 days) folded into 其他文件夹.
	assert.deepEqual(tree.children.get(partKey('folders')), [folderKey('top'), 'quiet']);
	assert.deepEqual(tree.children.get('quiet'), [folderKey('quiet')]);
	// 未归类: in no folder (one whose folder is gone too), a week and older under 更早.
	assert.deepEqual(tree.children.get(partKey('loose')), [chatKey('k'), chatKey('l'), `earlier:${partKey('loose')}`]);
	assert.deepEqual(tree.children.get(`earlier:${partKey('loose')}`), [chatKey('j')]);
	// 已归档: the archived folder with everything in it (pinned or not), the archived conversation though pinned.
	assert.deepEqual(tree.children.get(partKey('archived')), [folderKey('arch'), chatKey('g')]);
	assert.deepEqual(walk(tree, folderKey('arch')), [folderKey('arch-sub'), chatKey('f'), chatKey('e')]);
	// Each line knows its part and the folder it is in.
	assert.deepEqual([tree.items.get(chatKey('b'))!.part, tree.items.get(chatKey('b'))!.in], ['folders', 'sub']);
	assert.deepEqual([tree.items.get(chatKey('f'))!.part, tree.items.get(chatKey('f'))!.in], ['archived', 'arch-sub']);
});

test('the tree: 置顶, 未归类, 已归档 only when they hold something (未归类 and 已归档 while dragging, to drop on); an empty folder says so; a new folder named in place', () => {
	const library: ChatLibraryShown = { folders: [folder('top', '课题', null, { created: NOW })], chats: { a: { folder: 'top' } } };
	const shelf = shelve([chat('a', 1)], library, NOW);
	assert.deepEqual(shelfTree(shelf, { now: NOW }).children.get(ROOT), [partKey('folders')]);
	assert.deepEqual(shelfTree(shelf, { now: NOW, dragging: true }).children.get(ROOT), [partKey('folders'), partKey('loose'), partKey('archived')]);
	const none = shelve([], { folders: [folder('top', '课题', null, { created: NOW })], chats: {} }, NOW);
	assert.deepEqual(shelfTree(none, { now: NOW }).children.get(folderKey('top')), ['empty:top']);
	assert.deepEqual(shelfTree(none, { now: NOW, naming: { parent: 'top' } }).children.get(folderKey('top')), ['new:top']);
	assert.deepEqual(shelfTree(shelve([], null, NOW), { now: NOW }).children.get(partKey('folders')), ['add-folder']);
	assert.deepEqual(shelfTree(shelve([], null, NOW), { now: NOW, naming: { parent: null } }).children.get(partKey('folders')), ['new:']);
});

test('found: flat, the folders then the conversations', () => {
	const library: ChatLibraryShown = { folders: [folder('hf', 'HF 推导')], chats: { a: { folder: 'hf' } } };
	const tree = foundTree(filterShelf([chat('a', 1, { title: '密度矩阵' }), chat('b', 1, { title: 'HF 收敛' })], library, 'hf'));
	assert.deepEqual(tree.children.get(ROOT), ['found:hf', chatKey('b'), chatKey('a')]);
});

test('drops: what goes where, and those that make no sense refused', () => {
	const library: ChatLibraryShown = {
		folders: [folder('a', 'A'), folder('b', 'B', 'a'), folder('c', 'C', 'b'), folder('d', 'D', 'c'), folder('x', 'X'), folder('y', 'Y', 'x'), folder('old', '旧', null, { archived: true }), folder('p', 'P', null, { pinned: true })],
		chats: { one: { folder: 'a' }, two: {}, three: { pinned: true }, four: { archived: true } },
	};
	const tree = shelfTree(shelve([chat('one', 1), chat('two', 1), chat('three', 1), chat('four', 1)], library, NOW), { now: NOW, dragging: true });
	const at = (key: string) => tree.items.get(key)!;
	const folderLine = (id: string): ShelfItem => ({ key: folderKey(id), kind: 'folder', node: { folder: library.folders.find((each) => each.id === id)!, path: '', folders: [], chats: [], count: 0, busy: false, active: 0 }, part: 'folders', in: null });
	const chatLine = (id: string) => at(chatKey(id));

	// Conversations into a folder: out of 置顶 and 已归档 too; already there: nothing to do.
	assert.deepEqual(dropPlan(library, [chatLine('two'), chatLine('three')], folderLine('x')), { chats: { ids: ['two', 'three'], change: { folder: 'x', pinned: false, archived: false } }, folders: [], into: 'x' });
	assert.equal(dropPlan(library, [chatLine('one')], folderLine('a')), null);
	assert.deepEqual(dropPlan(library, [chatLine('one'), chatLine('two')], folderLine('a'))?.chats?.ids, ['two']);
	// Not into an archived folder.
	assert.equal(dropPlan(library, [chatLine('two')], folderLine('old')), null);
	// 未归类: out of their folder; folders not.
	assert.deepEqual(dropPlan(library, [chatLine('one')], at(partKey('loose')))?.chats, { ids: ['one'], change: { folder: null, pinned: false, archived: false } });
	assert.equal(dropPlan(library, [chatLine('two')], at(partKey('loose'))), null);
	assert.equal(dropPlan(library, [folderLine('x')], at(partKey('loose'))), null);
	// 文件夹: folders to the top (a pinned one unpinned); conversations not.
	assert.deepEqual(dropPlan(library, [folderLine('y')], at(partKey('folders')))?.folders, [{ id: 'y', change: { parent: null, pinned: false, archived: false } }]);
	assert.equal(dropPlan(library, [folderLine('x')], at(partKey('folders'))), null);
	assert.deepEqual(dropPlan(library, [folderLine('p')], at(partKey('folders')))?.folders.map((each) => each.id), ['p']);
	assert.equal(dropPlan(library, [chatLine('two')], at(partKey('folders'))), null);
	// Folders into folders: not into itself or one inside it, not deeper than 4, not where it is.
	assert.deepEqual(dropPlan(library, [folderLine('x')], folderLine('a'))?.folders, [{ id: 'x', change: { parent: 'a', pinned: false, archived: false } }]);
	assert.equal(dropPlan(library, [folderLine('a')], folderLine('c')), null);
	assert.equal(dropPlan(library, [folderLine('a')], folderLine('a')), null);
	assert.equal(dropPlan(library, [folderLine('x')], folderLine('c')), null, 'X and Y under C: 5 deep');
	assert.ok(dropPlan(library, [folderLine('y')], folderLine('c')));
	assert.equal(dropPlan(library, [folderLine('y')], folderLine('x')), null);
	// 置顶, 已归档.
	assert.deepEqual(dropPlan(library, [chatLine('two'), chatLine('three')], at(partKey('pinned')))?.chats, { ids: ['two'], change: { pinned: true, archived: false } });
	assert.deepEqual(dropPlan(library, [chatLine('two'), chatLine('four')], at(partKey('archived')))?.chats, { ids: ['two'], change: { archived: true } });
	assert.deepEqual(dropPlan(library, [folderLine('x')], at(partKey('archived')))?.folders, [{ id: 'x', change: { archived: true } }]);
	// Onto anything else (a conversation, 更早): none (the tree takes its folder or part then).
	assert.equal(dropPlan(library, [chatLine('two')], chatLine('one')), null);
	assert.equal(dropPlan(library, [], at(partKey('loose'))), null);
	assert.equal(dropPlan(library, [at(partKey('loose'))], folderLine('x')), null);
});
