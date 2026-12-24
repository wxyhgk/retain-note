import assert from 'node:assert/strict';
import test from 'node:test';

import { posix, win32 } from 'node:path';
import { changesToCheck, childSummary, followChildSteps } from './delegation-steps.mjs';

test('a shared snapshot: separate notes and workspace, normalize paths, exclude undone and duplicate files', () => {
	const session = { cwd: '/chat', checkpoints: { root: '/pages' } };
	const change = {
		files: [{ path: 'a.md' }, { path: 'b.md' }, { path: 'ai/delegations/t1/out.md' }], undone: ['b.md'],
		workspace: { files: [{ path: 'ai/delegations/t1/out.md' }, { path: 'ai/delegations/t11/o' }, { path: 'ai/delegations/t1/../wrong' }] },
	};
	const check = changesToCheck({ id: 't1' }, session, [change, change], posix);
	assert.deepEqual(check.map((file) => [file.where, file.path]), [
		['notes', 'a.md'], ['notes', 'ai/delegations/t1/out.md'], ['workspace', 'ai/delegations/t11/o'], ['workspace', 'ai/delegations/t1/../wrong'],
	]);
	assert.equal(changesToCheck({ id: 't1', readOnly: true }, session, [change], posix).length, 5);
});

test('Windows output paths use host casing, slashes and drive boundaries', () => {
	const session = { cwd: 'D:/notes/demo', checkpoints: { root: 'D:/notes' } };
	const changes = [{ files: [{ path: 'demo\\Ai\\Delegations\\T1\\out' }, { path: 'E:/other' }] }];
	assert.deepEqual(changesToCheck({ id: 't1' }, session, changes, win32), [{ where: 'notes', path: 'E:/other' }]);
});

// What each 子 AI is doing, told with its parent's events (delegation-steps.mjs).

test('a child\'s latest step, trimmed: no output, no long arguments; its steps counted, what it changed', () => {
	const long = 'x'.repeat(5000);
	const items = [
		{ kind: 'user', id: 'u', text: '任务' },
		{ kind: 'tool', id: 't1', title: 'Read input.xyz', toolKind: 'read', status: 'completed', locations: [], content: [{ type: 'content', content: { type: 'text', text: long } }] },
		{ kind: 'tool', id: 't2', title: 'xtb input.xyz', toolKind: 'execute', status: 'in_progress', locations: [], rawInput: { command: 'xtb input.xyz', content: long }, rawOutput: { output: long }, content: [{ type: 'diff', path: '/a.md', oldText: long, newText: long }] },
		{ kind: 'changes', id: 'c', from: 'a', to: 'b', files: [{ path: 'a.md', status: 'changed', added: 2, removed: 1 }] },
	];
	const summary = childSummary(items);
	assert.equal(summary.steps, 2);
	assert.equal(summary.step.id, 't2');
	assert.equal(summary.step.rawInput.command, 'xtb input.xyz');
	assert.ok(summary.step.rawInput.content.length < 500);
	assert.equal(summary.step.rawOutput, undefined);
	assert.deepEqual(summary.step.content, [{ type: 'diff', path: '/a.md', oldText: '…', newText: '…' }]);
	assert.deepEqual(summary.changes.map((change) => change.files.length), [1]);
	assert.ok(JSON.stringify(summary).length < 2000);
});

test('followed once each, told again only when it changed; stopped with the stream', async () => {
	const listeners = new Set();
	const child = { items: [{ kind: 'message', id: 'm', text: '在写' }], subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); } };
	const conversations = { found: 0, async find(id) { this.found += 1; assert.equal(id, 'chat-child'); return child; } };
	const sent = [];
	const steps = followChildSteps(conversations, (event) => sent.push(event), { wait: 5 });
	const task = { id: 'task-1', childConversationId: 'chat-child', createdAt: '2026-12-01' };
	steps.see({ id: 'task-0', childConversationId: null });
	steps.see(task);
	steps.see(task);
	await new Promise((resolve) => setTimeout(resolve, 10));
	assert.equal(conversations.found, 1);
	assert.deepEqual(sent.map((event) => [event.type, event.id, event.step.kind]), [['delegation-step', 'task-1', 'message']]);
	// The same again: not told; a step: told once.
	for (const listener of listeners) listener({ type: 'append' });
	await new Promise((resolve) => setTimeout(resolve, 15));
	assert.equal(sent.length, 1);
	child.items.push({ kind: 'tool', id: 't', title: 'ls', toolKind: 'execute', status: 'in_progress', locations: [], content: [] });
	for (const listener of listeners) listener({ type: 'item' });
	for (const listener of listeners) listener({ type: 'item' });
	await new Promise((resolve) => setTimeout(resolve, 15));
	assert.equal(sent.length, 2);
	assert.equal(sent[1].step.id, 't');
	steps.stop();
	assert.equal(listeners.size, 0);
});

test('a child\'s own 子 AI waiting for the author: counted on its row', async () => {
	const child = { items: [], subscribe() { return () => {}; } };
	const sent = [];
	const listTasks = async (id) => (id === 'chat-child' ? [{ id: 'g1', parentConversationId: 'chat-child', status: 'queued', approval: 'waiting' }] : []);
	const steps = followChildSteps({ find: async () => child }, (event) => sent.push(event), { wait: 1, listTasks });
	steps.see({ id: 'task-1', childConversationId: 'chat-child', createdAt: '1' });
	await new Promise((resolve) => setTimeout(resolve, 10));
	assert.equal(sent.at(-1).waiting, 1);
	steps.grandchild({ id: 'g1', parentConversationId: 'chat-child', status: 'running', approval: 'approved' });
	assert.equal(sent.at(-1).waiting, 0);
	steps.grandchild({ id: 'g2', parentConversationId: 'elsewhere', status: 'blocked' });
	assert.equal(sent.length, 2);
	steps.stop();
});
