import assert from 'node:assert/strict';
import test from 'node:test';

import type { Conversation } from '../packages/agent-protocol/conversation.ts';
import type { ChatLibraryShown } from '../src/retainnote/api/library.ts';
import { attentionOrder, shelve, sidebarMatches, sidebarSections } from '../src/retainnote/shell/chat-shelf.ts';
import { chatStatus } from '../src/retainnote/shell/chat-status.ts';

const chat = (id: string, at: number, extra: Partial<Conversation> = {}) =>
	({ id, title: id, updated: new Date(at).toISOString(), state: 'saved', ...extra }) as Conversation;
const status = (entry: Conversation) => chatStatus(entry, 0);
const library: ChatLibraryShown = {
	folders: [
		{ id: 'root', name: '课题 2', parent: null, created: 10 },
		{ id: 'inner', name: '文献', parent: 'root', created: 10 },
		{ id: 'other', name: '课题 10', parent: null, created: 20 },
		{ id: 'star', name: '常看', parent: 'root', pinned: true, created: 30 },
		{ id: 'hidden', name: '隐藏', parent: 'root', archived: true, created: 40 },
	],
	chats: { a: { folder: 'inner' }, b: { folder: 'inner' }, c: { folder: 'inner', pinned: true }, d: { folder: 'hidden' }, e: { folder: 'inner' } },
};

test('an expanded topic owns its visible conversations, excluding archived, active and pinned rows', () => {
	const list = [chat('b', 5), chat('a', 5), chat('c', 7), chat('d', 8), chat('e', 9, { state: 'running' })];
	for (const entries of [list, [...list].reverse()]) {
		const shelf = shelve(entries, library);
		const shut = sidebarSections(shelf, status);
		assert.deepEqual(shut.recent.map((row) => row.key), ['chat:a', 'chat:b']);
		const opened = new Set(['root', 'inner']);
		const shown = sidebarSections(shelf, status, 10, { opened, sort: 'name' });
		assert.deepEqual(shown.topics.map(({ key, depth }) => [key, depth]), [['folder:root', 0], ['folder:inner', 1], ['chat:a', 2], ['chat:b', 2], ['folder:other', 0]]);
		assert.deepEqual(shown.attention.map((row) => row.key), ['chat:e']);
		assert.deepEqual(shown.pinned.map((row) => row.key), ['folder:star', 'chat:c']);
		assert.deepEqual(shown.recent, []);
	}
});

test('progress updates keep active rows in place until a different urgency takes priority', () => {
	const working = (id: string, at: number) => chat(id, at, { state: 'running' });
	const projects = { ...library, chats: { a: { folder: 'root' }, b: { folder: 'other' } } };
	const first = attentionOrder(shelve([working('a', 1), working('b', 2)], projects), status);
	const updated = shelve([working('a', 3), working('b', 2)], projects);
	const later = attentionOrder(updated, status, first);
	assert.deepEqual([...later.keys()], ['b', 'a']);
	assert.deepEqual(sidebarSections(updated, status, 10, { active: later }).topics.map(({ key }) => key), ['folder:other', 'folder:root']);
	const waiting = attentionOrder(shelve([chat('a', 3, { state: 'running', waiting: 'question' }), working('b', 4)], null), status, later);
	assert.deepEqual([...waiting.keys()], ['a', 'b']);
	assert.deepEqual([...attentionOrder(shelve([chat('a', 3)], null), status, waiting)], []);
});

test('status narrows quick search, including folder names and pinyin, while quiet completions stay out of unread', () => {
	const done = { ended: 'done', endedAt: 20 } as const;
	const shelf = shelve([chat('a', 1, { title: '周报', lastTurn: done }), chat('b', 2, { title: '周报', lastTurn: { ...done, quiet: true } }), chat('c', 3, { title: '周报', state: 'running' })], library);
	const ids = (query: string, filter: Parameters<typeof sidebarMatches>[3]) => sidebarMatches(shelf, library, query, filter, status)?.chats.map(({ chat }) => chat.id);
	assert.deepEqual(ids('文献 zb', 'unseen'), ['a']);
	assert.deepEqual(ids('文献', 'working'), ['c']);
	assert.deepEqual(ids('', 'working'), ['c']);
	assert.deepEqual(ids('周报', null), ['c', 'b', 'a']);
	assert.equal(ids('', null), undefined);
});
