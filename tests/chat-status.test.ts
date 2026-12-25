import assert from 'node:assert/strict';
import test from 'node:test';

import type { Conversation } from '@blog/agent-protocol/conversation.ts';
import { chatStatus, folderDot, mergeLive, pendingRequests } from '../src/retainnote/shell/chat-status.ts';
import { openAt } from '../src/retainnote/ai/panel/reading-place.ts';
import { tallEnoughToFold } from '../src/retainnote/ai/panel/fold.ts';
import { draftWords, hasDraft, keepDraft, onDrafts } from '../src/retainnote/common/chat-drafts.ts';
import { keepDrafts } from '../src/retainnote/ai/panel/panel-drafts.ts';
import { createStore } from '../src/retainnote/common/create-store.ts';
import type { PanelState } from '../src/retainnote/ai/panel/panel-types.ts';

const chat = (fields: Partial<Conversation>): Conversation => ({ id: 'c', agent: { id: 'pi', name: 'pi' }, slug: null, cwd: '', title: 'T', state: 'saved', error: '', created: '', updated: '', configOptions: [], commands: [], usage: null, service: null, pageThrough: null, onPage: true, ...fields }) as Conversation;

test('inbox keeps running requests only, permissions first and oldest activity first within each group', () => {
	const source = [
		chat({ id: 'q', state: 'running', waiting: 'question', updated: '2026-01-01' }),
		chat({ id: 'new', state: 'running', waiting: 'permission', updated: '2026-01-03' }),
		chat({ id: 'stale', state: 'idle', waiting: 'permission' }),
		chat({ id: 'old', state: 'running', waiting: 'permission', updated: '2026-01-02' }),
		chat({ id: 'busy', state: 'running' }),
	];
	assert.deepEqual(pendingRequests(source).map(chat => chat.id), ['old', 'new', 'q']);
	assert.equal(source[0]!.id, 'q');
});

test('a conversation’s line: what it waits for first, then at work; a failure or an answer since it was last looked at; none once seen or stopped', () => {
	assert.equal(chatStatus(chat({ state: 'running', waiting: 'permission' }), 0), 'approval');
	assert.equal(chatStatus(chat({ state: 'running', waiting: 'question' }), 0), 'input');
	assert.equal(chatStatus(chat({ state: 'running', waiting: null }), 0), 'working');
	assert.equal(chatStatus(chat({ state: 'starting' }), 0), 'working');
	// Waiting is only so while it runs (one kept with a permission left open waits for nothing).
	assert.equal(chatStatus(chat({ state: 'saved', waiting: 'permission' }), 0), null);
	const done = chat({ state: 'idle', lastTurn: { ended: 'done', endedAt: 2000 } });
	assert.equal(chatStatus(done, 1000), 'unseen');
	assert.equal(chatStatus(done, 3000), null);
	assert.equal(chatStatus(chat({ state: 'idle', lastTurn: { ended: 'stopped', endedAt: 2000 } }), 1000), null);
	assert.equal(chatStatus(chat({ state: 'idle', lastTurn: { ended: 'failed', endedAt: 2000 } }), 1000), 'failed');
	assert.equal(chatStatus(chat({ state: 'idle', lastTurn: { ended: 'failed', endedAt: 2000 } }), 3000), null);
	assert.equal(chatStatus(chat({ state: 'failed' }), 3000), 'failed');
	// Kept before turns were (no record): nothing to date it by.
	assert.equal(chatStatus(chat({ state: 'saved', lastTurn: null }), 0), null);
	// A scheduled task's run that found nothing ([quiet]): not unseen; one that found something still is till looked at.
	assert.equal(chatStatus(chat({ state: 'idle', lastTurn: { ended: 'done', endedAt: 2000, automated: true, quiet: true } }), 1000), null);
	assert.equal(chatStatus(chat({ state: 'idle', lastTurn: { ended: 'done', endedAt: 2000, quiet: true } }), 1000), null);
	assert.equal(chatStatus(chat({ state: 'idle', lastTurn: { ended: 'done', endedAt: 2000, automated: true } }), 1000), 'unseen');
	assert.equal(chatStatus(chat({ state: 'idle', lastTurn: { ended: 'done', endedAt: 2000, automated: true } }), 3000), null);
	assert.equal(chatStatus(chat({ state: 'idle', lastTurn: { ended: 'failed', endedAt: 2000, automated: true } }), 1000), 'failed');
});

test('a folder’s dot: the most urgent of those in it', () => {
	assert.equal(folderDot([null, 'working', 'unseen']), 'unseen');
	assert.equal(folderDot(['working', 'failed', 'unseen']), 'failed');
	assert.equal(folderDot(['failed', 'input']), 'attention');
	assert.equal(folderDot(['approval']), 'attention');
	assert.equal(folderDot(['working', null]), 'working');
	assert.equal(folderDot([null, null]), null);
});

test('those in memory put over those listed: the same list when nothing changed; one not listed said so', () => {
	const listed = [chat({ id: 'a', state: 'saved' }), chat({ id: 'b', state: 'saved' })];
	const same = mergeLive(listed, [chat({ id: 'a', state: 'saved' })]);
	assert.equal(same.changed, false);
	assert.equal(same.chats[0], listed[0]);
	const running = mergeLive(listed, [chat({ id: 'b', state: 'running', waiting: 'question' })]);
	assert.equal(running.changed, true);
	assert.equal(running.chats[1]!.waiting, 'question');
	assert.equal(running.chats[0], listed[0]);
	assert.equal(mergeLive(listed, [chat({ id: 'new', onPage: true })]).unknown, true);
	assert.equal(mergeLive(listed, [chat({ id: 'new', onPage: false })]).unknown, false);
	// Its turn found quiet once its answer was marked so: the line changes too.
	const ended = [chat({ id: 'q', state: 'idle', lastTurn: { ended: 'done', endedAt: 5 } })];
	const quiet = mergeLive(ended, [chat({ id: 'q', state: 'idle', lastTurn: { ended: 'done', endedAt: 5, quiet: true } })]);
	assert.equal(quiet.changed, true);
	assert.equal(quiet.chats[0]!.lastTurn?.quiet, true);
});

test('opened again where it was read: the row it was left at, when it is there and nothing came since', () => {
	const place = { row: 'r2', offset: 30, count: 5, at: 0 };
	assert.deepEqual(openAt(place, ['r1', 'r2', 'r3'], 5), { index: 1, offset: 30 });
	assert.equal(openAt(place, ['r1', 'r2', 'r3'], 6), null);
	assert.equal(openAt(place, ['r1', 'r3'], 5), null);
	assert.equal(openAt(null, ['r1'], 1), null);
});

test('folded only when opening it at least doubles what is seen', () => {
	assert.equal(tallEnoughToFold(12), false);
	assert.equal(tallEnoughToFold(15), false);
	assert.equal(tallEnoughToFold(16), true);
});

test('each conversation its own draft: kept as another is opened, back when it is opened again; a new one’s goes on in it once begun', () => {
	const state = () =>
		({ conversation: null, draft: '', pictures: [], files: [], quotes: [], pastes: [], chats: [] }) as unknown as PanelState;
	const store = createStore<PanelState>(state());
	const stop = keepDrafts(store);
	let told = 0;
	const untell = onDrafts(() => (told += 1));
	const conversation = (id: string) => ({ id }) as unknown as PanelState['conversation'];
	// Written to a new one, which is begun: it goes on in it.
	store.set({ draft: '第一句' });
	store.set({ conversation: conversation('a') });
	assert.equal(store.get().draft, '第一句');
	assert.equal(draftWords('a'), '第一句');
	assert.equal(hasDraft('a'), true);
	// Another opened: its own (none), and back.
	store.set({ conversation: conversation('b') });
	assert.equal(store.get().draft, '');
	store.set({ draft: '给 b 的', quotes: ['引用'] });
	store.set({ conversation: conversation('a') });
	assert.equal(store.get().draft, '第一句');
	assert.deepEqual(store.get().quotes, []);
	store.set({ conversation: conversation('b') });
	assert.equal(store.get().draft, '给 b 的');
	assert.deepEqual(store.get().quotes, ['引用']);
	// Sent (emptied): forgotten.
	store.set({ draft: '', quotes: [] });
	assert.equal(hasDraft('b'), false);
	assert.ok(told > 0);
	untell();
	stop();
	keepDraft('a', '');
});
