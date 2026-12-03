import assert from 'node:assert/strict';
import test from 'node:test';

import type { ConversationItem, TurnRecord } from '@blog/agent-protocol/conversation.ts';
import { laidOut, rowKey, rowOfItem, turnOf, turnsEnded } from '../src/retainnote/ai/panel/turn-layout.ts';
import { cacheHitPercent, costText, durationText, perSecond, shortTokens, turnWorked, wholeTokens } from '../src/retainnote/ai/panel/turn-words.ts';
import { addTurnUsage } from '../packages/agents/usage-meter.mjs';

const done = (fields: Partial<TurnRecord> = {}): TurnRecord => ({ startedAt: 0, endedAt: 63_400, ended: 'done', agent: { id: 'claude', name: 'Claude' }, model: { value: 'small', name: 'Small' }, ...fields });
const user = (id: string, turn?: TurnRecord, steer = false): ConversationItem => ({ kind: 'user', id, text: id, ...(turn ? { turn } : {}), ...(steer ? { steer } : {}) });
const said = (id: string): ConversationItem => ({ kind: 'message', id, text: id });
const thought = (id: string): ConversationItem => ({ kind: 'thought', id, text: id });
const read = (id: string): ConversationItem => ({ kind: 'tool', id, title: id, toolKind: 'read', status: 'completed', content: [], locations: [], rawInput: null, output: '', exitCode: null });
const artifact = (id: string): ConversationItem => ({ kind: 'attachment', id, name: id, size: 12 });
const run = (id: string, status: Extract<ConversationItem, { kind: 'tool' }>['status'] = 'completed'): ConversationItem => ({ kind: 'tool', id, title: id, toolKind: 'execute', status, content: [], locations: [], rawInput: { command: id }, output: '', exitCode: null });
const notice = (id: string): ConversationItem => ({ kind: 'notice', id, severity: 'info', title: 'RetainNote 重启了，接着做', description: '' });
/** Each reply's items, whether its turn goes on, whether it is the stretch being written. */
const stretches = (rows: ReturnType<typeof laidOut>) => rows.flatMap((row) => ('reply' in row ? [`${row.reply.items.map((item) => item.id).join(',')}:${row.reply.live ? 'live' : 'over'}:${row.reply.tail ? 'tail' : 'before'}`] : []));
/** reply:<head>:<open|folded|fixed|-><items> */
const shape = (rows: ReturnType<typeof laidOut>) =>
	rows.map((row) => ('reply' in row ? `reply:${row.reply.head ? `${row.reply.head.id}:${row.reply.head.foldable ? (row.reply.head.open ? 'open' : 'folded') : 'fixed'}` : '-'}[${row.reply.items.map((item) => item.id).join(',')}]` : 'item' in row ? row.item.id : 'also' in row ? `also:${row.also.part}:${row.also.id}` : `switched:${row.switched.agent}/${row.switched.model}`));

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

test('foldable when stopped on a step too, and when something was said in between (the author’s calls); a turn of before turns were kept, its capsule with no record; the leave asked after the last step on its timeline', () => {
	const stopped = [user('u1', done({ ended: 'stopped' })), read('r1'), user('u2', done()), read('r2'), user('s', undefined, true), read('r3'), said('m')];
	// Folded, what was said in between stays, under the capsule; the timeline it split, all in the capsule.
	assert.deepEqual(shape(laidOut(stopped, () => false)), ['u1', 'reply:u1:folded[r1]', 'u2', 'reply:u2:folded[r2,r3]', 's', 'm']);
	// Open, the stretch after it is of the same turn: its capsule, to fold the whole turn from its foot.
	const open = laidOut(stopped, () => true);
	assert.deepEqual(shape(open), ['u1', 'reply:u1:open[r1]', 'u2', 'reply:u2:open[r2]', 's', 'reply:-[r3]', 'm']);
	const after = open.find((row) => 'reply' in row && row.reply.items[0]?.id === 'r3');
	assert.equal(after && 'reply' in after ? after.reply.of?.id : null, 'u2');
	assert.equal(after && 'reply' in after ? after.reply.tail : null, true);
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

test('同时问几个 AI: tabs over the turn’s answer, the main AI’s first; another’s chosen, the main answer not drawn; the server’s line that they are over not drawn', () => {
	const over = { kind: 'notice', id: 'delegations-u1', severity: 'info', title: '1 个子 AI 都做完了', description: '', delegations: { turn: 'u1', ids: ['d'] } } as ConversationItem;
	const items = [user('u1', done()), read('r1'), said('m1'), over, user('u2', done()), said('m2')];
	const also = new Set(['u1']);
	assert.deepEqual(shape(laidOut(items, undefined, { also })), ['u1', 'reply:u1:folded[r1]', 'also:tabs:u1', 'm1', 'also:foot:u1', 'u2', 'm2']);
	assert.deepEqual(shape(laidOut(items, undefined, { also, tabOf: () => 'd' })), ['u1', 'reply:u1:folded[r1]', 'also:tabs:u1', 'u2', 'm2']);
	// No steps: the tabs right after what was asked.
	assert.deepEqual(shape(laidOut(items, undefined, { also: new Set(['u2']) })), ['u1', 'reply:u1:folded[r1]', 'm1', 'delegations-u1', 'u2', 'also:tabs:u2', 'm2', 'also:foot:u2']);
	// Going on: the tabs after its steps, no foot yet.
	const going = [user('u1', { startedAt: 0 }), read('r1'), said('m1')];
	assert.deepEqual(shape(laidOut(going, undefined, { also })), ['u1', 'reply:u1:open[r1,m1]', 'also:tabs:u1']);
});

test('a turn whose AI gave tasks out has a timeline for their steps even with nothing else on it; 看结果 finds it, folded', () => {
	const items = [user('u1', done()), said('m1'), user('u2', done()), said('m2')];
	const rows = laidOut(items, undefined, { also: new Set(), delegated: new Set(['u1']) });
	assert.deepEqual(shape(rows), ['u1', 'reply:u1:folded[]', 'm1', 'u2', 'm2']);
	assert.deepEqual(rowOfItem(rows, 'team:u1@123'), { index: 1, folded: 'u1' });
});

test('a turn going on, something said in between, RetainNote restarted and gone on with: only its last stretch is being written; the capsule counts the whole turn', () => {
	// As 2026-12-03: steps, a thought; the author's interjection; the notice it was gone on with; a thought, words, commands.
	const items = [user('u1', { startedAt: 0 }), run('c1'), run('c2', 'interrupted'), thought('t1'), user('s', undefined, true), notice('n'), thought('t2'), said('m'), run('c3'), run('c4'), run('c5', 'in_progress')];
	const rows = laidOut(items);
	assert.deepEqual(shape(rows), ['u1', 'reply:u1:open[c1,c2,t1]', 's', 'reply:-[n,t2,m,c3,c4,c5]']);
	// The stretch above the interjection is over (nothing 正在 in it, no ring at its end); the last one is written.
	assert.deepEqual(stretches(rows), ['c1,c2,t1:live:before', 'n,t2,m,c3,c4,c5:live:tail']);
	// The capsule (over the first) counts every stretch of the turn: 5 commands, not the 2 above the interjection.
	const head = rows.flatMap((row) => ('reply' in row && row.reply.head ? [row.reply.head] : []))[0]!;
	assert.deepEqual(head.stretches.map((each) => each.map((item) => item.id)), [['c1', 'c2', 't1'], ['n', 't2', 'm', 'c3', 'c4', 'c5']]);
	// Interjected just now, nothing after it yet: the stretch above it is still the one being written.
	assert.deepEqual(stretches(laidOut([user('u1', { startedAt: 0 }), run('c1'), thought('t1'), user('s', undefined, true)])), ['c1,t1:live:tail']);
	// Done: no stretch going on.
	assert.deepEqual(stretches(laidOut([user('u1', done()), run('c1'), user('s', undefined, true), run('c2'), said('a')])), ['c1:over:before', 'c2:over:tail']);
});

test('a turn never ended (cut off by RetainNote going away, not gone on with) is not going on once another has begun', () => {
	const items = [user('u0', { startedAt: 0 }), run('c0'), said('a0'), user('u1', { startedAt: 10 }), run('c1')];
	const rows = laidOut(items);
	assert.deepEqual(stretches(rows), ['c0:over:tail', 'c1:live:tail']);
	// Its words after its last step are its answer, under its capsule (not one more step of a turn going on).
	assert.deepEqual(shape(rows), ['u0', 'reply:u0:folded[c0]', 'a0', 'u1', 'reply:u1:open[c1]']);
	assert.equal(rows.some((row) => 'reply' in row && row.reply.head?.id === 'u0' && row.reply.head.live), false);
});

test('how long a turn worked: what it worked before it was gone on with, and since (not the time it lay stopped)', () => {
	assert.equal(turnWorked({ startedAt: 1000, endedAt: 4000 }, 9999), 3000);
	assert.equal(turnWorked({ startedAt: 1000 }, 36_000), 35_000);
	// Gone on with after a restart, having worked 17 minutes before: 17 minutes and 35 seconds, not 35 seconds.
	assert.equal(turnWorked({ startedAt: 1000, worked: 17 * 60_000 }, 36_000), 17 * 60_000 + 35_000);
	assert.equal(durationText(turnWorked({ startedAt: 1000, worked: 17 * 60_000, endedAt: 36_000 }, 0)), '17分35秒');
});
