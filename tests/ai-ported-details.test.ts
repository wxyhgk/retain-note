import assert from 'node:assert/strict';
import test from 'node:test';

import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { compositionGuard, permissionKey, questionKey, recommended } from '../src/retainnote/ai/panel/question-keys.ts';
import { fencedOutput, lineCounts, linkSegments, planChanges, stripAnsi } from '../src/retainnote/ai/panel/tool-output.ts';
import { followedAfter, planBefore, type Followed } from '../src/retainnote/ai/panel/panel-events.ts';
import { steerable } from '../src/retainnote/ai/panel/panel-state.ts';

const key = (fields: Partial<KeyboardEvent> & { key: string }) => ({ keyCode: 0, repeat: false, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, isComposing: false, ...fields });

test('a question’s keys: 1–9 pick, ↑↓ move among the choices, Enter takes one, ⌘↩ answers, Esc skips; nothing while composing', () => {
	const option = { zone: 'option' as const, count: 3 };
	assert.deepEqual(questionKey(key({ key: '2' }), option), { type: 'number', index: 1 });
	assert.deepEqual(questionKey(key({ key: '4' }), option), { type: 'none' });
	assert.deepEqual(questionKey(key({ key: '1', repeat: true }), option), { type: 'none' });
	assert.deepEqual(questionKey(key({ key: 'ArrowDown' }), option), { type: 'move', step: 1 });
	assert.deepEqual(questionKey(key({ key: 'ArrowUp' }), option), { type: 'move', step: -1 });
	assert.deepEqual(questionKey(key({ key: 'End' }), option), { type: 'edge', to: 'last' });
	assert.deepEqual(questionKey(key({ key: 'Enter' }), option), { type: 'commit' });
	assert.deepEqual(questionKey(key({ key: 'Enter', metaKey: true }), option), { type: 'submit' });
	assert.deepEqual(questionKey(key({ key: 'Escape' }), option), { type: 'dismiss' });
	// Words of one's own being typed: only Esc and ⌘↩.
	assert.deepEqual(questionKey(key({ key: '1' }), { zone: 'input', count: 3 }), { type: 'none' });
	assert.deepEqual(questionKey(key({ key: 'Enter' }), { zone: 'input', count: 3 }), { type: 'none' });
	assert.deepEqual(questionKey(key({ key: 'Enter', ctrlKey: true }), { zone: 'input', count: 3 }), { type: 'submit' });
	// Elsewhere in the card: numbers, not arrows.
	assert.deepEqual(questionKey(key({ key: 'ArrowDown' }), { zone: 'other', count: 3 }), { type: 'none' });
	assert.deepEqual(questionKey(key({ key: '1' }), { zone: 'other', count: 3 }), { type: 'number', index: 0 });
	// An input method composing (Safari says it as 229): its Enter and Esc are its own.
	assert.deepEqual(questionKey(key({ key: 'Enter', isComposing: true }), option), { type: 'none' });
	assert.deepEqual(questionKey(key({ key: 'Escape', keyCode: 229 }), option), { type: 'none' });
});

test('a leave asked: Enter allows, Esc refuses; not on a button’s Enter, nor with a modifier, held, or composing', () => {
	const plain = { target: null };
	assert.equal(permissionKey({ ...key({ key: 'Enter' }), ...plain }), 'allow');
	assert.equal(permissionKey({ ...key({ key: 'Escape' }), ...plain }), 'reject');
	assert.equal(permissionKey({ ...key({ key: 'Enter', metaKey: true }), ...plain }), null);
	assert.equal(permissionKey({ ...key({ key: 'Enter', repeat: true }), ...plain }), null);
	assert.equal(permissionKey({ ...key({ key: 'Enter', keyCode: 229 }), ...plain }), null);
	assert.equal(permissionKey({ ...key({ key: 'a' }), ...plain }), null);
});

test('the composition guard takes Safari’s Enter that comes after compositionend, once, till its keyup', () => {
	const guard = compositionGuard();
	assert.equal(guard.guards({ isComposing: false, keyCode: 13 }), false);
	guard.start();
	assert.equal(guard.guards({ isComposing: false, keyCode: 13 }), true);
	guard.end();
	// The late Enter: taken as the composition’s.
	assert.equal(guard.guards({ isComposing: false, keyCode: 13 }), true);
	assert.equal(guard.guards({ isComposing: false, keyCode: 13 }), false);
	guard.start();
	guard.end();
	guard.release();
	assert.equal(guard.guards({ isComposing: false, keyCode: 13 }), false);
});

test('a choice written with (推荐) / (Recommended): shown with a tag, its words without it', () => {
	assert.deepEqual(recommended('def2-TZVP (推荐)'), { label: 'def2-TZVP', recommended: true });
	assert.deepEqual(recommended('B3LYP（推荐）'), { label: 'B3LYP', recommended: true });
	assert.deepEqual(recommended('Use cache (Recommended)'), { label: 'Use cache', recommended: true });
	assert.deepEqual(recommended('def2-SVP'), { label: 'def2-SVP', recommended: false });
});

test('what a command printed: colour codes taken out, its addresses found, a ```console block opened', () => {
	const esc = String.fromCharCode(27);
	assert.equal(stripAnsi(`${esc}[31merror${esc}[0m: ${esc}[1mno${esc}[22m`), 'error: no');
	assert.equal(stripAnsi(`${esc}]8;;https://a.b${String.fromCharCode(7)}link${esc}]8;;${String.fromCharCode(7)}`), 'link');
	assert.deepEqual(linkSegments('see https://example.org/x, then go'), [{ text: 'see ' }, { text: 'https://example.org/x', href: 'https://example.org/x' }, { text: ', then go' }]);
	assert.deepEqual(linkSegments('no links'), [{ text: 'no links' }]);
	assert.equal(fencedOutput('```console\nhi\nthere\n```'), 'hi\nthere');
	assert.equal(fencedOutput('words\n```\nhi\n```'), null);
});

test('an edit’s +N −M: lines added and taken away, those in common (anywhere) not counted', () => {
	assert.deepEqual(lineCounts('旧的一行', '新的一行'), { added: 1, removed: 1 });
	assert.deepEqual(lineCounts('', 'a\nb'), { added: 2, removed: 0 });
	assert.deepEqual(lineCounts('a\nb\nc\nd', 'a\nx\nc\nd\ne'), { added: 2, removed: 1 });
	assert.deepEqual(lineCounts('a\nb\nc', 'c\na\nb'), { added: 1, removed: 1 });
	assert.deepEqual(lineCounts('same', 'same'), { added: 0, removed: 0 });
});

test('what a plan’s update changed: added, a state changed (from what), moved, taken out after the rest', () => {
	const before = [
		{ content: '读文献', status: 'completed' as const },
		{ content: '算能量', status: 'in_progress' as const },
		{ content: '画图', status: 'pending' as const },
		{ content: '写结论', status: 'pending' as const },
	];
	const now = [
		{ content: '读文献', status: 'completed' as const },
		{ content: '画图', status: 'pending' as const },
		{ content: '算能量', status: 'completed' as const },
		{ content: '查收敛', status: 'pending' as const },
	];
	const changed = planChanges(before, now);
	assert.deepEqual(changed.entries.map(({ entry, change }) => [entry.content, change]), [
		['读文献', null],
		['画图', { kind: 'moved' }],
		['算能量', { kind: 'updated', was: 'in_progress' }],
		['查收敛', { kind: 'added' }],
		['写结论', { kind: 'removed' }],
	]);
	assert.deepEqual([changed.added, changed.updated, changed.removed], [1, 2, 1]);
});

test('the plan as it was before its update is known by the item the update made; an update changing nothing keeps it', () => {
	const plan = (statuses: string[]): ConversationItem => ({ kind: 'plan', id: 'plan', entries: statuses.map((status, at) => ({ content: `第 ${at} 步`, priority: 'medium', status: status as 'pending' }) ) });
	const first = plan(['in_progress', 'pending']);
	let followed: Followed = { conversation: null, items: [first], asides: [] };
	const second = plan(['completed', 'in_progress']);
	followed = { ...followed, ...followedAfter(followed, { type: 'item', item: second } as never)! };
	assert.deepEqual(planBefore.get(second), (first as Extract<ConversationItem, { kind: 'plan' }>).entries);
	const again = plan(['completed', 'in_progress']);
	followedAfter(followed, { type: 'item', item: again } as never);
	assert.deepEqual(planBefore.get(again), (first as Extract<ConversationItem, { kind: 'plan' }>).entries);
});

test('what was queued can be said in between (插话) when it is only words', () => {
	const said = { pictures: [], files: [], quotes: [], pastes: [], mentions: [] };
	assert.equal(steerable(said), true);
	assert.equal(steerable({ ...said, pastes: ['长的一段'] }), false);
	assert.equal(steerable({ ...said, mentions: [{ slug: 'a', title: 'A' }] as never }), false);
	// Queued with something selected in the article: said with it once it is done, never in between without it.
	assert.equal(steerable({ ...said, selecting: true }), false);
});
