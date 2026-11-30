import assert from 'node:assert/strict';
import test from 'node:test';

import type { ConversationItem, TurnRecord } from '@blog/agent-protocol/conversation.ts';
import { laidOut, rowKey, turnOf, turnsEnded } from '../src/retainnote/ai/panel/turn-layout.ts';
import { cacheHitPercent, costText, durationText, perSecond, shortTokens, wholeTokens } from '../src/retainnote/ai/panel/turn-words.ts';
import { addTurnUsage } from '../packages/agents/usage-meter.mjs';

const done = (fields: Partial<TurnRecord> = {}): TurnRecord => ({ startedAt: 0, endedAt: 63_400, ended: 'done', agent: { id: 'claude', name: 'Claude' }, model: { value: 'small', name: 'Small' }, ...fields });
const user = (id: string, turn?: TurnRecord, steer = false): ConversationItem => ({ kind: 'user', id, text: id, ...(turn ? { turn } : {}), ...(steer ? { steer } : {}) });
const said = (id: string): ConversationItem => ({ kind: 'message', id, text: id });
const thought = (id: string): ConversationItem => ({ kind: 'thought', id, text: id });
const read = (id: string): ConversationItem => ({ kind: 'tool', id, title: id, toolKind: 'read', status: 'completed', content: [], locations: [], rawInput: null, output: '', exitCode: null });
const artifact = (id: string): ConversationItem => ({ kind: 'attachment', id, name: id, size: 12 });
const shape = (rows: ReturnType<typeof laidOut>) => rows.map((row) => ('work' in row ? `work:${row.work.map((item) => item.id).join(',')}` : 'item' in row ? row.item.id : 'head' in row ? `head:${row.head.id}:${row.head.foldable ? (row.head.open ? 'open' : 'folded') : 'fixed'}` : `switched:${row.switched.agent}/${row.switched.model}`));

test('a finished turn with work: a row over it, folding it to its answer (its work, and what it said between the steps, folded with it); done ones folded till opened; the author’s choice kept', () => {
	const items = [user('u1', done()), thought('t1'), said('m1'), read('r1'), said('m2'), user('u2', done()), read('r2'), said('m3')];
	assert.deepEqual(shape(laidOut(items)), ['u1', 'head:u1:folded', 'm2', 'u2', 'head:u2:folded', 'm3']);
	assert.deepEqual(shape(laidOut(items, (id) => id === 'u1')), ['u1', 'head:u1:open', 'work:t1', 'm1', 'work:r1', 'm2', 'u2', 'head:u2:folded', 'm3']);
	assert.equal(rowKey(laidOut(items)[1]!), 'head:u1');
});

test('a turn’s row counts its steps and those that failed (not a command that only exited 1, nor one the author would not allow)', () => {
	const failed = (id: string, extra: Partial<Extract<ConversationItem, { kind: 'tool' }>> = {}): ConversationItem => ({ ...(read(id) as Extract<ConversationItem, { kind: 'tool' }>), toolKind: 'execute', status: 'failed', ...extra });
	const exited = failed('x', { exitCode: 1 });
	const refused = failed('no');
	const asked: ConversationItem = { kind: 'permission', id: 'p', title: 'rm', toolCallId: 'no', options: [{ optionId: 'n', name: 'No', kind: 'reject_once' }], chosen: 'n' };
	const rows = laidOut([user('u1', done()), read('r1'), failed('f'), exited, refused, asked, said('m')]);
	const head = rows.find((row) => 'head' in row);
	assert.ok(head && 'head' in head);
	assert.equal(head.head.steps, 4);
	assert.equal(head.head.failed, 1);
	// Folded: the leave it asked, answered, folded with its steps.
	assert.deepEqual(shape(rows), ['u1', 'head:u1:folded', 'm']);
});

test('generated files sit under the final answer and stay visible without an answer', () => {
	const files = [artifact('report.pdf'), artifact('data.csv')];
	const work = [said('progress'), files[0]!, user('steer', undefined, true), files[1]!, said('answer')];
	const active = [user('u', { startedAt: 0 }), ...work];
	assert.deepEqual(shape(laidOut(active)), ['u', 'progress', 'report.pdf', 'steer', 'data.csv', 'answer']);
	const finished = [user('u', done()), ...work, user('next', done({ ended: 'stopped' })), artifact('partial.csv')];
	const rows = laidOut(finished);
	assert.deepEqual(shape(rows), ['u', 'progress', 'steer', 'answer', 'next', 'partial.csv']);
	const answer = rows.find((row) => 'item' in row && row.item.id === 'answer');
	assert.ok(answer && 'item' in answer);
	assert.deepEqual(answer.attachments, files);
});

test('turns stopped or failed open till folded; not folded: going on, something said in between after its work began; none over a turn with no work, nor one not kept (its stretches each a line of its own)', () => {
	const going = [user('u1', { startedAt: 0 }), read('r1')];
	assert.deepEqual(shape(laidOut(going, () => false)), ['u1', 'work:r1']);
	const stopped = [user('u1', done({ ended: 'stopped' })), read('r1'), user('u2', done({ ended: 'failed' })), read('r2'), user('u3', done()), read('r3'), user('s', undefined, true), read('r4'), said('m')];
	assert.deepEqual(shape(laidOut(stopped)), ['u1', 'head:u1:open', 'work:r1', 'u2', 'head:u2:open', 'work:r2', 'u3', 'head:u3:fixed', 'work:r3', 's', 'work:r4', 'm']);
	assert.deepEqual(shape(laidOut(stopped, () => false)), ['u1', 'head:u1:folded', 'u2', 'head:u2:folded', 'u3', 'head:u3:fixed', 'work:r3', 's', 'work:r4', 'm']);
	// Said in between before its work began: folded as any.
	assert.deepEqual(shape(laidOut([user('u1', done()), user('s', undefined, true), read('r1'), said('m')], () => false)), ['u1', 'head:u1:folded', 's', 'm']);
	const plain = [user('u1', done()), said('m1'), user('u2'), read('r1'), said('m2')];
	const rows = laidOut(plain, () => false);
	assert.deepEqual(shape(rows), ['u1', 'm1', 'u2', 'work:r1', 'm2']);
	// A turn not kept: its stretch a line of its own (loose); a turn kept, its steps as they are.
	assert.equal(rows.some((row) => 'work' in row && row.loose), true);
	assert.equal(laidOut(going).some((row) => 'work' in row && row.loose), false);
});

test('a line where the AI or its model changed from the turn before; none for the first, nor beside a turn not kept', () => {
	const items = [user('u1', done()), said('m1'), user('u2', done({ model: { value: 'large', name: 'Large' } })), said('m2'), user('u3'), said('m3'), user('u4', done({ agent: { id: 'pi', name: 'pi' }, model: { value: 'deepseek/flash', name: 'deepseek/flash' } })), said('m4')];
	assert.deepEqual(shape(laidOut(items)), ['u1', 'm1', 'switched:Claude/Large', 'u2', 'm2', 'u3', 'm3', 'switched:pi/deepseek/flash', 'u4', 'm4']);
	assert.equal(rowKey(laidOut(items)[2]!), 'switched:u2');
});

test('the answer that ends each finished turn, with whether it did more than answer; the turn an item is of', () => {
	const t1 = done();
	const items = [said('m0'), user('u1', t1), read('r1'), said('m1'), said('m2'), user('u2', done()), said('m3'), user('u3', { startedAt: 5 }), said('m4')];
	const ended = turnsEnded(items);
	assert.deepEqual([...ended.keys()], ['m2', 'm3']);
	assert.equal(ended.get('m2')!.turn, t1);
	assert.equal(ended.get('m2')!.worked, true);
	assert.equal(ended.get('m3')!.worked, false);
	assert.equal(turnOf(items, 'r1'), 'u1');
	assert.equal(turnOf(items, 'm0'), null);
});

test('times and tokens as written: no leading zeros; short and whole tokens; the cache hit never rounded to 100; costs', () => {
	assert.equal(durationText(400), '0秒');
	assert.equal(durationText(63_400), '1分3秒');
	assert.equal(durationText(2 * 3600_000 + 5000), '2小时0分5秒');
	assert.deepEqual([517, 12_345, 517_000, 1_234_567].map(shortTokens), ['517', '12.3K', '517K', '1.2M']);
	assert.equal(wholeTokens(1_234_567), '1,234,567');
	assert.equal(perSecond(31.24), '31');
	assert.equal(perSecond(3.14), '3.1');
	assert.equal(cacheHitPercent(11_200, 12_000), '93.3');
	assert.equal(cacheHitPercent(99_999, 100_000), '99.999');
	assert.equal(cacheHitPercent(100, 100), '100');
	assert.equal(cacheHitPercent(0, 0), null);
	assert.equal(costText({ amount: 0.0123, currency: 'USD' }), '$0.012');
	assert.equal(costText({ amount: 0.0042, currency: 'USD' }), '$0.0042');
	assert.equal(costText({ amount: 1.5, currency: 'CNY' }), '¥1.50');
});

test('what a turn used, kept with it: its tokens and model; its cost said with them or apart; added to when it is gone on with; nothing made up', () => {
	assert.equal(addTurnUsage(undefined, null, { cost: 0, currency: '' }), null);
	const first = addTurnUsage(undefined, { model: 'claude-x', input: 800, output: 420, cacheRead: 11_200, cacheWrite: 0 }, { cost: 0.0123, currency: 'USD' });
	assert.deepEqual(first, { input: 800, output: 420, cacheRead: 11_200, cacheWrite: 0, model: 'claude-x', cost: { amount: 0.0123, currency: 'USD' }, tokens: true });
	// Only its cost said: no tokens made up.
	assert.deepEqual(addTurnUsage(undefined, null, { cost: 0.5, currency: 'USD' }), { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: { amount: 0.5, currency: 'USD' } });
	// Gone on with: added to.
	const again = addTurnUsage(first, { input: 100, output: 50, cacheRead: 0, cacheWrite: 10, cost: 0.01, currency: 'USD' });
	assert.deepEqual(again, { input: 900, output: 470, cacheRead: 11_200, cacheWrite: 10, model: 'claude-x', cost: { amount: 0.0223, currency: 'USD' }, tokens: true });
});
