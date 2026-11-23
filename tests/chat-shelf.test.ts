import assert from 'node:assert/strict';
import test from 'node:test';

import type { Conversation } from '../packages/agent-protocol/conversation.ts';
import type { ChatFolder, ChatLibraryShown } from '../src/studio/api/library.ts';
import { filterShelf, folderChoices, folderPath, foldersAbove, shelve, splitEarlier } from '../src/studio/shell/chat-shelf.ts';

const NOW = Date.parse('2026-11-22T12:00:00Z');
const daysAgo = (days: number) => new Date(NOW - days * 24 * 60 * 60 * 1000).toISOString();
const chat = (id: string, days: number, extra: Partial<Conversation> = {}): Conversation => ({ id, title: id, updated: daysAgo(days), created: daysAgo(days), state: 'saved', agent: { id: 'pi', name: 'pi' }, ...extra }) as Conversation;
const folder = (id: string, name: string, parent: string | null = null, extra: Partial<ChatFolder> = {}): ChatFolder => ({ id, name, parent, created: NOW - 100 * 24 * 60 * 60 * 1000, ...extra });
const ids = (chats: Conversation[]) => chats.map((each) => each.id);

test('shelved: pinned, folders by their latest conversation (nested), the last 7 days wherever they are, those in no folder, archived', () => {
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
	assert.deepEqual(foldersAbove(library.folders, 'hf'), ['top']);
});
