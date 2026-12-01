import assert from 'node:assert/strict';
import test from 'node:test';

import type { ConversationItem, TurnRecord } from '@blog/agent-protocol/conversation.ts';
import { laidOut, rowKey, rowOfItem, turnOf, turnsEnded } from '../src/retainnote/ai/panel/turn-layout.ts';
import { cacheHitPercent, costText, durationText, perSecond, shortTokens, wholeTokens } from '../src/retainnote/ai/panel/turn-words.ts';
import { addTurnUsage } from '../packages/agents/usage-meter.mjs';

const done = (fields: Partial<TurnRecord> = {}): TurnRecord => ({ startedAt: 0, endedAt: 63_400, ended: 'done', agent: { id: 'claude', name: 'Claude' }, model: { value: 'small', name: 'Small' }, ...fields });
const user = (id: string, turn?: TurnRecord, steer = false): ConversationItem => ({ kind: 'user', id, text: id, ...(turn ? { turn } : {}), ...(steer ? { steer } : {}) });
const said = (id: string): ConversationItem => ({ kind: 'message', id, text: id });
const thought = (id: string): ConversationItem => ({ kind: 'thought', id, text: id });
const read = (id: string): ConversationItem => ({ kind: 'tool', id, title: id, toolKind: 'read', status: 'completed', content: [], locations: [], rawInput: null, output: '', exitCode: null });
const artifact = (id: string): ConversationItem => ({ kind: 'attachment', id, name: id, size: 12 });
/** reply:<head>:<open|folded|fixed|-><items> */
const shape = (rows: ReturnType<typeof laidOut>) =>
	rows.map((row) => ('reply' in row ? `reply:${row.reply.head ? `${row.reply.head.id}:${row.reply.head.foldable ? (row.reply.head.open ? 'open' : 'folded') : 'fixed'}` : '-'}[${row.reply.items.map((item) => item.id).join(',')}]` : 'item' in row ? row.item.id : 'team' in row ? `team:${row.team.id}` : `switched:${row.switched.agent}/${row.switched.model}`));

test('a turn with work: one reply, its steps and the words between them on its timeline, its answer after; the latest open, those before folded (codeg’s rounds); the author’s choice kept', () => {
	const items = [user('u1', done()), thought('t1'), said('m1'), read('r1'), said('m2'), user('u2', done()), read('r2'), said('m3')];
	assert.deepEqual(shape(laidOut(items)), ['u1', 'reply:u1:folded[t1,m1,r1]', 'm2', 'u2', 'reply:u2:open[r2]', 'm3']);
	assert.deepEqual(shape(laidOut(items, (id) => id === 'u1')), ['u1', 'reply:u1:open[t1,m1,r1]', 'm2', 'u2', 'reply:u2:folded[r2]', 'm3']);
	assert.equal(rowKey(laidOut(items)[1]!), 'reply:u1');
	// Folded: found in its reply, which says so.
	assert.deepEqual(rowOfItem(laidOut(items), 'm1'), { index: 1, folded: 'u1' });
	assert.deepEqual(rowOfItem(laidOut(items), 'r2'), { index: 4, folded: null });
});

test('a turn going on: all of it on its timeline (its last words may be one more step), open, foldable; before its first step, its words as they are', () => {
	const going = [user('u1', { startedAt: 0 }), said('m0'), read('r1'), said('m1')];
	assert.deepEqual(shape(laidOut(going)), ['u1', 'reply:u1:open[m0,r1,m1]']);
	assert.equal(laidOut(going).some((row) => 'reply' in row && row.reply.head?.live && row.reply.head.foldable), true);
	assert.deepEqual(shape(laidOut([user('u1', { startedAt: 0 }), said('m0')])), ['u1', 'm0']);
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

test('foldable when stopped on a step too (the author’s call), not when something was said in between; a turn of before turns were kept, its capsule with no record; the leave asked after the last step on its timeline', () => {
	const stopped = [user('u1', done({ ended: 'stopped' })), read('r1'), user('u2', done()), read('r2'), user('s', undefined, true), read('r3'), said('m')];
	assert.deepEqual(shape(laidOut(stopped, () => false)), ['u1', 'reply:u1:folded[r1]', 'u2', 'reply:u2:fixed[r2]', 's', 'reply:-[r3]', 'm']);
	const plain = [user('u1', done()), said('m1'), user('u2'), read('r1'), said('m2')];
	const rows = laidOut(plain);
	assert.deepEqual(shape(rows), ['u1', 'm1', 'u2', 'reply:u2:open[r1]', 'm2']);
	assert.equal(rows.some((row) => 'reply' in row && row.reply.head?.turn === null), true);
	const asked: ConversationItem = { kind: 'permission', id: 'p', title: 'rm', toolCallId: 'r1', options: [{ optionId: 'n', name: 'No', kind: 'reject_once' }], chosen: 'n' };
	assert.deepEqual(shape(laidOut([user('u1', done()), read('r1'), asked, said('m')])), ['u1', 'reply:u1:open[r1,p]', 'm']);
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

test('the 子 AI a turn gave work to: their card at the end of that turn, after its answer, before the next turn', () => {
	const items = [user('u1', done()), read('r1'), said('m1'), user('u2', done()), said('m2')];
	assert.deepEqual(shape(laidOut(items, undefined, new Set(['u1']))), ['u1', 'reply:u1:folded[r1]', 'm1', 'team:u1', 'u2', 'm2']);
	assert.deepEqual(shape(laidOut(items, undefined, new Set(['u2']))), ['u1', 'reply:u1:folded[r1]', 'm1', 'u2', 'm2', 'team:u2']);
});
