import assert from 'node:assert/strict';
import test from 'node:test';

import type { ConversationItem } from '../packages/agent-protocol/conversation.ts';
import { createQueueUndo, putBack, QUEUE_UNDO_MS, takeOut, undoKey } from '../src/retainnote/ai/panel/queue-undo.ts';
import { draggedHeight, fixedHeight, steppedHeight } from '../src/retainnote/ai/panel/composer-size.ts';
import { clampWidth, draggedWidth, MIN_WIDTH, steppedWidth } from '../src/retainnote/ai/panel/column-width.ts';
import { fullTime, messageTimes, timeWords } from '../src/retainnote/ai/panel/message-time.ts';
import { planDiff, planHistory, planOptionWords } from '../src/retainnote/ai/panel/plan-diff.ts';

// The AI panel's bits after Kettu (AGPL-3.0, the author allowed; THIRD_PARTY_NOTICES.md): a queued word taken out and
// put back, the input's height and the column's width dragged, when something was said, a plan's changes.

const q = (...ids: string[]) => ids.map((id) => ({ id }));
const ids = (list: Array<{ id: string }>) => list.map((entry) => entry.id).join(',');

test('a queued word taken out goes back where it was, after those before it still there', () => {
	const out = takeOut(q('a', 'b', 'c'), 'b')!;
	assert.equal(ids(out.rest), 'a,c');
	assert.deepEqual(out.taken.before, ['a']);
	assert.equal(ids(putBack(out.rest, out.taken)), 'a,b,c');
	// The one before it said meanwhile: first again.
	assert.equal(ids(putBack(q('c'), out.taken)), 'b,c');
	// Queued since: after it, as it was said before them.
	assert.equal(ids(putBack(q('a', 'c', 'd'), out.taken)), 'a,b,c,d');
	assert.equal(ids(putBack(q('a'), out.taken)), 'a,b');
	assert.equal(ids(putBack(q(), out.taken)), 'b');
	// Back already: not twice.
	assert.equal(ids(putBack(q('a', 'b'), out.taken)), 'a,b');
	assert.equal(takeOut(q('a'), 'x'), null);
});

test('one held at a time: undone, put back; let go after the window, or when another is taken out', () => {
	const timers: Array<{ run: () => void; ms: number; cleared: boolean }> = [];
	const fake = { set: (run: () => void, ms: number) => timers.push({ run, ms, cleared: false }) - 1, clear: (at: unknown) => void (timers[at as number]!.cleared = true) };
	const restored: string[] = [];
	const settled: string[] = [];
	const undo = createQueueUndo<{ id: string }>({ restore: (taken) => restored.push(taken.said.id), settle: (said) => settled.push(said.id), timers: fake });
	undo.hold({ said: { id: 'a' }, before: [] });
	assert.equal(timers[0]!.ms, QUEUE_UNDO_MS);
	assert.equal(undo.held(), 'a');
	// Another taken out: the first let go.
	undo.hold({ said: { id: 'b' }, before: [] });
	assert.deepEqual(settled, ['a']);
	assert.equal(timers[0]!.cleared, true);
	assert.equal(undo.undo(), true);
	assert.deepEqual(restored, ['b']);
	assert.equal(undo.undo(), false, 'nothing held any more');
	// Not undone in time: let go.
	undo.hold({ said: { id: 'c' }, before: [] });
	timers.at(-1)!.run();
	assert.deepEqual(settled, ['a', 'c']);
	assert.equal(undo.undo(), false);
});

test('⌘Z undoes a word taken out only outside what is typed in', () => {
	const key = (over: Partial<Parameters<typeof undoKey>[0]> = {}) => ({ key: 'z', metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, repeat: false, isComposing: false, defaultPrevented: false, target: null, ...over });
	assert.equal(undoKey(key()), true);
	assert.equal(undoKey(key({ metaKey: false, ctrlKey: true })), true);
	assert.equal(undoKey(key({ shiftKey: true })), false, '⇧⌘Z is redo');
	assert.equal(undoKey(key({ metaKey: false })), false);
	assert.equal(undoKey(key({ target: { closest: () => ({}) } as unknown as EventTarget })), false, 'in a field: its own undo');
	assert.equal(undoKey(key({ target: { isContentEditable: true } as unknown as EventTarget })), false);
});

test("the input's height: automatic at or under its resting height, no more than the most; a press is not a drag", () => {
	const bounds = { least: 56, most: 500 };
	assert.equal(fixedHeight(56, bounds), null);
	assert.equal(fixedHeight(40, bounds), null);
	assert.equal(fixedHeight(200.4, bounds), 200);
	assert.equal(fixedHeight(900, bounds), 500);
	assert.equal(draggedHeight({ ...bounds, height: 100 }, 2), undefined);
	assert.equal(draggedHeight({ ...bounds, height: 100 }, 50), 150);
	assert.equal(draggedHeight({ ...bounds, height: 100 }, -60), null);
	assert.equal(steppedHeight({ ...bounds, height: 100 }, 'ArrowUp'), 124);
	assert.equal(steppedHeight({ ...bounds, height: 200 }, 'ArrowDown', true), 104);
	assert.equal(steppedHeight({ ...bounds, height: 200 }, 'Home'), null);
	assert.equal(steppedHeight({ ...bounds, height: 200 }, 'a'), undefined);
});

test("the column's width: both edges move as one is dragged, within the room, no less than the least", () => {
	assert.equal(draggedWidth(820, 1400, 'right', 50), 920);
	assert.equal(draggedWidth(820, 1400, 'left', 50), 720);
	assert.equal(draggedWidth(820, 1400, 'left', -400), 1400);
	assert.equal(draggedWidth(820, 1400, 'right', -400), MIN_WIDTH);
	assert.equal(clampWidth(800, 300), 300, 'a narrow window: all of it');
	assert.equal(steppedWidth(820, 1400, 'right', 'ArrowRight'), 868);
	assert.equal(steppedWidth(820, 1400, 'left', 'ArrowRight'), 772);
	assert.equal(steppedWidth(820, 1400, 'left', 'ArrowLeft', true), 1012);
	assert.equal(steppedWidth(820, 1400, 'left', 'Home'), null);
	assert.equal(steppedWidth(820, 1400, 'left', 'ArrowUp'), undefined);
});

test('when something was said: the turn it began, the turn its answer ended; words for it', () => {
	const items = [
		{ kind: 'user', id: 'u1', text: 'a', turn: { startedAt: 1000, endedAt: 5000 } },
		{ kind: 'message', id: 'm1', text: '先说' },
		{ kind: 'user', id: 's1', text: '插话', steer: true },
		{ kind: 'message', id: 'm2', text: '答' },
		{ kind: 'user', id: 'u2', text: 'b', turn: { startedAt: 9000 } },
		{ kind: 'message', id: 'm3', text: '还在写' },
	] as ConversationItem[];
	const times = messageTimes(items);
	assert.equal(times.get('u1'), 1000);
	assert.equal(times.get('m2'), 5000, 'the answer that ends a turn: its end');
	assert.equal(times.get('m1'), 1000, 'one before it in the turn: its beginning');
	assert.equal(times.get('s1'), 1000, 'a word in between: the turn it was said in');
	assert.equal(times.get('u2'), 9000);
	assert.equal(times.has('m3'), false, 'still coming: none yet');

	const now = new Date(2026, 9, 3, 15, 0, 0).getTime();
	assert.equal(timeWords(now - 20_000, now), '刚刚');
	assert.equal(timeWords(now - 12 * 60_000, now), '12 分钟前');
	assert.equal(timeWords(new Date(2026, 9, 3, 9, 5).getTime(), now), '09:05');
	assert.equal(timeWords(new Date(2026, 8, 30, 14, 5).getTime(), now), '9月30日 14:05');
	assert.equal(timeWords(new Date(2025, 9, 3, 14, 5).getTime(), now), '2025年10月3日 14:05');
	assert.equal(fullTime(new Date(2026, 9, 3, 14, 5, 9).getTime()), '2026年10月3日 14:05:09');
});

test("a plan's changes: removed and added lines in order, the same ones counted; marks left out", () => {
	assert.deepEqual(planDiff('# 计划\n\n1. 读代码\n2. 改 **A**\n3. 测试', '# 计划\n1. 读代码\n2. 改 B\n3. 测试\n4. 写文档'), [
		{ kind: 'same', count: 2 },
		{ kind: 'removed', text: '2. 改 A' },
		{ kind: 'added', text: '2. 改 B' },
		{ kind: 'same', count: 1 },
		{ kind: 'added', text: '4. 写文档' },
	]);
	assert.deepEqual(planDiff('a\nb', 'a\nb'), [{ kind: 'same', count: 2 }]);
});

test("a plan's place in the conversation: its version, the one before; the ways on in RetainNote's words", () => {
	const tool = (id: string, plan?: string) => ({ kind: 'tool', id, title: 'ExitPlanMode', toolKind: 'switch_mode', status: 'pending', content: [], locations: [], rawInput: plan === undefined ? { command: 'ls' } : { plan }, output: '', exitCode: null }) as ConversationItem;
	const items = [tool('t1', '第一版'), tool('x'), tool('t2', '第二版'), tool('t3', '第三版')];
	assert.deepEqual(planHistory(items, 't1'), { plan: '第一版', version: 1, previous: null });
	assert.deepEqual(planHistory(items, 't3'), { plan: '第三版', version: 3, previous: '第二版' });
	assert.equal(planHistory(items, 'x'), null);
	assert.equal(planHistory(items, null), null);
	const words = (name: string, kind: 'allow_once' | 'allow_always' | 'reject_once' = 'allow_always') => planOptionWords({ optionId: 'o', name, kind }).label;
	assert.equal(words('Yes, clear context (42% used) and use auto mode'), '清空上下文后开始做（自动模式）');
	assert.equal(words('Yes, and use auto mode'), '开始做（自动模式）');
	assert.equal(words('Yes, auto-accept edits'), '开始做（自动接受修改）');
	assert.equal(words('Yes, manually approve edits', 'allow_once'), '开始做（修改逐个确认）');
	assert.equal(words('No, keep planning', 'reject_once'), '继续计划');
	assert.equal(words('Implement it', 'allow_once'), 'Implement it', "another agent's, as it says it");
	assert.equal(planOptionWords({ optionId: 'o', name: 'Yes, and bypass permissions', kind: 'allow_always' }).hint, 'Yes, and bypass permissions');
});
