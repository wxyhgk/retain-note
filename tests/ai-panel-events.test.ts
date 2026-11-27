import assert from 'node:assert/strict';
import test from 'node:test';

import type { AsideRecord, Conversation, ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { followedAfter, type Followed } from '../src/retainnote/ai/panel/panel-events.ts';

const conversation = (state: Conversation['state'] = 'idle'): Conversation => ({
	id: 'c1',
	agent: { id: 'pi', name: 'pi' },
	slug: null,
	cwd: '/notes',
	title: '',
	state,
	error: '',
	created: '2026-11-20T00:00:00Z',
	updated: '2026-11-20T00:00:00Z',
	configOptions: [],
	commands: [],
	usage: null,
	service: null,
	pageThrough: null,
	onPage: false,
});
const said = (id: string, text: string): ConversationItem => ({ kind: 'user', id, text });
const answered = (id: string, text: string): ConversationItem => ({ kind: 'message', id, text });
const aside = (id: string, item: string): AsideRecord => ({ id, item, selected: '质量', created: '2026-11-20T00:00:00Z', turns: [{ question: '解释一下', answer: '……' }] });

const shown = (): Followed => ({
	conversation: conversation(),
	items: [said('u1', '你好'), answered('m1', '你好！'), { kind: 'error', id: 'e1', message: '断了' }],
	asides: [aside('a1', 'm1'), aside('a2', 'x')],
});

test('items taken out (gone) go, and the 问问 asked of them with them', () => {
	const change = followedAfter(shown(), { type: 'gone', ids: ['m1', 'e1'] });
	assert.deepEqual(change?.items?.map((item) => item.id), ['u1']);
	assert.deepEqual(change?.asides?.map((entry) => entry.id), ['a2']);
});

test('an item new goes at the end, or after the one named; one known is put in its place', () => {
	const now = shown();
	assert.deepEqual(followedAfter(now, { type: 'item', item: answered('m2', '再见') })?.items?.map((item) => item.id), ['u1', 'm1', 'e1', 'm2']);
	assert.deepEqual(followedAfter(now, { type: 'item', item: { kind: 'changes', id: 'c', from: 'a', to: 'b', files: [] }, after: 'm1' })?.items?.map((item) => item.id), ['u1', 'm1', 'c', 'e1']);
	const changed = followedAfter(now, { type: 'item', item: answered('m1', '你好呀') })?.items;
	assert.equal(changed?.length, 3);
	assert.deepEqual(changed?.[1], answered('m1', '你好呀'));
});

test('all of it at once; a 问问 kept again in its place; the state of the conversation', () => {
	const now = shown();
	const all = followedAfter(now, { type: 'all', session: conversation('running'), items: [said('u9', '重来')] });
	assert.deepEqual(all, { conversation: conversation('running'), items: [said('u9', '重来')], asides: [] });
	const again = { ...aside('a1', 'm1'), turns: [] };
	assert.deepEqual(followedAfter(now, { type: 'aside', aside: again })?.asides, [again, aside('a2', 'x')]);
	assert.equal(followedAfter(now, { type: 'aside', aside: aside('a3', 'u1') })?.asides?.length, 3);
	assert.equal(followedAfter(now, { type: 'session', session: conversation('running') })?.conversation?.state, 'running');
});

test('words streaming in and a connection lost change nothing shown here', () => {
	assert.equal(followedAfter(shown(), { type: 'append', id: 'm1', text: '！' }), null);
	assert.equal(followedAfter(shown(), { type: 'lost' }), null);
});
