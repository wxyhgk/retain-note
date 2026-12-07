import assert from 'node:assert/strict';
import test from 'node:test';

import { ConversationEvents, KEPT_EVENTS } from '../conversation-events.ts';

const session = /** @type {any} */ ({ id: 'c1', title: 'test', state: 'idle' });

/** What a follower is told: each event with its cursor. */
function follower(events, since) {
	const told = [];
	events.subscribe((event, cursor) => told.push({ event: structuredClone(event), cursor }), session, [], [], { since });
	return told;
}

test('a follower is told all of it first, then each change, each with its cursor', () => {
	const events = new ConversationEvents(() => {});
	const told = follower(events);
	events.transcript({ type: 'item', item: { kind: 'message', id: 'm1', text: 'a' } });
	events.transcript({ type: 'append', id: 'm1', text: 'b' });
	assert.deepEqual(told.map(({ event }) => event.type), ['all', 'item', 'append']);
	assert.equal(told[0].cursor, `${events.epoch}.0`);
	assert.equal(told[2].cursor, `${events.epoch}.2`);
	assert.equal(events.cursor, `${events.epoch}.2`);
});

test('back after losing its connection: only what it missed, as it was sent, then resumed', () => {
	const events = new ConversationEvents(() => {});
	const item = { kind: 'message', id: 'm1', text: 'a' };
	events.transcript({ type: 'item', item });
	const had = events.cursor;
	events.transcript({ type: 'append', id: 'm1', text: 'b' });
	// The transcript changes an item in place as words stream in: what is sent again is what was sent then.
	const later = { kind: 'message', id: 'm2', text: 'c' };
	events.transcript({ type: 'item', item: later });
	later.text = 'changed afterwards';
	events.gone(['m1']);
	const told = follower(events, had);
	assert.deepEqual(told.map(({ event }) => event.type), ['append', 'item', 'gone', 'resumed']);
	assert.equal(told[1].event.item.text, 'c');
	assert.deepEqual(told.map(({ cursor }) => cursor), [`${events.epoch}.2`, `${events.epoch}.3`, `${events.epoch}.4`, `${events.epoch}.4`]);
	assert.deepEqual(told.at(-1).event.session, session);
});

test('back having missed nothing: only resumed', () => {
	const events = new ConversationEvents(() => {});
	events.session(session);
	const told = follower(events, events.cursor);
	assert.deepEqual(told.map(({ event }) => event.type), ['resumed']);
});

test('all of it again when what it had cannot be gone on from', () => {
	const events = new ConversationEvents(() => {});
	events.session(session);
	// Of another epoch (the session read again, the server started again), from the future, or not a cursor.
	for (const since of ['0badbeef.1', `${events.epoch}.9`, 'nonsense', `${events.epoch}.-1`]) {
		assert.deepEqual(follower(events, since).map(({ event }) => event.type), ['all'], since);
	}
	// Older than what is kept.
	const had = events.cursor;
	for (let index = 0; index <= KEPT_EVENTS; index += 1) events.transcript({ type: 'append', id: 'm1', text: 'x' });
	assert.deepEqual(follower(events, had).map(({ event }) => event.type), ['all']);
	// One just inside what is kept still goes on.
	const recent = `${events.epoch}.${Number(events.cursor.split('.')[1]) - 3}`;
	assert.deepEqual(follower(events, recent).map(({ event }) => event.type), ['append', 'append', 'append', 'resumed']);
});

test('an event too large to keep: none before it can be gone on from, those after it can', () => {
	const events = new ConversationEvents(() => {});
	const had = events.cursor;
	events.transcript({ type: 'item', item: { kind: 'message', id: 'big', text: 'x'.repeat(1024 * 1024 + 1) } });
	const after = events.cursor;
	events.transcript({ type: 'append', id: 'big', text: 'y' });
	assert.deepEqual(follower(events, had).map(({ event }) => event.type), ['all']);
	assert.deepEqual(follower(events, after).map(({ event }) => event.type), ['append', 'resumed']);
});
