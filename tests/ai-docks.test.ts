import assert from 'node:assert/strict';
import test from 'node:test';

import { fileDiff, lineCounts } from '../src/retainnote/ai/panel/tool-output.ts';
import { currentStep, planPill } from '../src/retainnote/ai/panel/plan-pill.ts';
import { readGroups, readNames } from '../src/retainnote/ai/panel/read-groups.ts';

const lines = (n: number, prefix = 'l') => Array.from({ length: n }, (_, at) => `${prefix}${at + 1}`);

test('a change in hunks: one line around each, the lines between left out and counted, old and new numbers', () => {
	const before = lines(20).join('\n');
	const after = lines(20).map((line) => (line === 'l5' ? 'L5' : line === 'l15' ? 'L15' : line)).join('\n');
	const change = fileDiff(before, after);
	assert.equal(change.added, 2);
	assert.equal(change.removed, 2);
	assert.equal(change.hunks.length, 2);
	const [first, second] = change.hunks;
	assert.equal(first!.skipped, 3);
	assert.deepEqual(first!.lines.map((line) => `${line.kind[0]}${line.old}/${line.new}:${line.text}`), ['s4/4:l4', 'r5/0:l5', 'a0/5:L5', 's6/6:l6']);
	// l7…l13 between them: 7 lines left out.
	assert.equal(second!.skipped, 7);
	assert.deepEqual(second!.lines.map((line) => line.text), ['l14', 'l15', 'L15', 'l16']);
	assert.equal(change.after, 4);
	assert.equal(change.created, false);
});

test('changes close together are one hunk; taken away before put in in each stretch', () => {
	const change = fileDiff('a\nb\nc\nd\ne', 'a\nB\nc\nD\ne');
	assert.equal(change.hunks.length, 1);
	assert.deepEqual(change.hunks[0]!.lines.map((line) => `${line.kind[0]}${line.text}`), ['sa', 'rb', 'aB', 'sc', 'rd', 'aD', 'se']);
});

test('a file made, a file emptied, no change; the counts are the diff’s', () => {
	const made = fileDiff('', 'x\ny');
	assert.equal(made.created, true);
	assert.deepEqual([made.added, made.removed], [2, 0]);
	const gone = fileDiff('x\ny', '');
	assert.equal(gone.deleted, true);
	assert.deepEqual([gone.added, gone.removed], [0, 2]);
	const same = fileDiff('x', 'x');
	assert.equal(same.hunks.length, 0);
	assert.deepEqual(lineCounts('a\nb\nc', 'c\na\nb'), { added: 1, removed: 1 });
});

test('a change too big to match line by line: the middle taken away and put in, said rough', () => {
	const change = fileDiff(lines(2500, 'a').join('\n'), lines(2500, 'b').join('\n'));
	assert.equal(change.rough, true);
	assert.deepEqual([change.added, change.removed], [2500, 2500]);
});

test('the plan pill: the step going on, else the next, else the last done; shown while unfinished or done this turn', () => {
	const plan = (statuses: string[]) => ({ kind: 'plan', entries: statuses.map((status, at) => ({ content: `第 ${at + 1} 步`, status: status as 'pending' })) });
	assert.equal(currentStep(plan(['completed', 'in_progress', 'pending']).entries)?.content, '第 2 步');
	assert.equal(currentStep(plan(['completed', 'pending', 'pending']).entries)?.content, '第 2 步');
	assert.equal(currentStep(plan(['completed', 'completed']).entries)?.content, '第 2 步');
	assert.deepEqual(planPill([{ kind: 'user' }, plan(['completed', 'in_progress', 'pending'])], false), { done: 1, total: 3, current: '第 2 步', finished: false, at: 1 });
	// All done: during the turn that did it, then gone.
	const finished = [{ kind: 'user' }, plan(['completed', 'completed'])];
	assert.equal(planPill(finished, true)?.finished, true);
	assert.equal(planPill(finished, false), null);
	assert.equal(planPill([plan(['completed']), { kind: 'user' }], true), null);
	assert.equal(planPill([{ kind: 'user' }], true), null);
});

test('reads one after another grouped (two or more), each file named once', () => {
	const read = (id: string, path: string) => ({ id, toolKind: 'read', title: `Read ${path}`, locations: [{ path }] });
	const steps = [read('1', '/w/a.ts'), read('2', '/w/b.ts'), read('3', '/w/a.ts'), { id: '4', toolKind: 'execute', title: 'ls' }, read('5', '/w/c.ts')];
	const groups = readGroups(steps);
	assert.equal(groups.length, 3);
	assert.ok('reads' in groups[0]! && groups[0].reads.length === 3);
	assert.ok('step' in groups[1]! && groups[1].step.id === '4');
	assert.ok('step' in groups[2]! && groups[2].step.id === '5');
	assert.deepEqual(readNames(steps.slice(0, 3)), ['a.ts', 'b.ts']);
	// No location: its title's last word.
	assert.deepEqual(readNames([{ id: 'x', toolKind: 'read', title: 'Read src/panel/x.tsx' }]), ['x.tsx']);
});
