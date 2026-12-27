import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closeTool, emptyTools, openTool, readTools, saveTools, toggleTools, toolWidth, type ToolTab } from '../src/retainnote/wiring/workbench-tools-state.ts';
import { changedIn } from '../src/retainnote/wiring/changed-files.ts';
import { backFileView, closeFileView, fileView, openFileView } from '../src/retainnote/ai/panel/file-view-state.ts';

const note = (slug: string): ToolTab => ({ kind: 'note', slug });
const file = (conversation: string): ToolTab => ({
	kind: 'file', place: { top: 80, mode: 'file' },
	stack: [{ conversation, askedIn: 'main', path: 'a.ts', cwd: 'workspace', diff: { before: 'sensitive', after: 'updated' } }],
});

test('tab identity, closing a neighbour, then the last tab', () => {
	let state = openTool(emptyTools(480), note('a'));
	state = openTool(openTool(state, note('b')), note('a'));
	assert.equal(state.tabs.length, 2);
	assert.equal(state.selected, 0);
	state = openTool(openTool(state, file('child')), file('peer'));
	assert.equal(state.tabs.length, 4);
	state = closeTool(state, 1);
	assert.equal(state.selected, 2);
	state = closeTool(state, 2);
	assert.equal(state.selected, 1);
	assert.deepEqual(closeTool(closeTool({ ...state, maximized: true }, 0), 0), emptyTools(480));
});

test('saved tool tabs reopen only for the owning chat, without embedded contents or cwd', () => {
	const state = openTool(openTool(emptyTools(420), note('article')), file('child'));
	const saved = JSON.stringify(saveTools({ ...state, folded: true }));
	assert.doesNotMatch(saved, /sensitive|updated|workspace/);
	const restored = readTools(JSON.parse(saved), 'main');
	assert.equal(restored.selected, 1);
	assert.equal(restored.width, 420);
	assert.equal(restored.folded, true);
	assert.deepEqual(restored.tabs[1], { kind: 'file', place: { top: 80, mode: 'file' }, stack: [{ conversation: 'child', askedIn: 'main', path: 'a.ts', cwd: '' }] });
	assert.deepEqual(readTools(JSON.parse(saved), 'another'), emptyTools());
	for (const tabs of [[null], [{ kind: 'file', stack: [] }], [{ kind: 'note' }], false]) {
		assert.deepEqual(readTools({ tabs, selected: 100 }, 'main'), emptyTools());
	}
});

test('size clamps to the remaining chat, narrow screens get one panel', () => {
	assert.equal(toolWidth(1000, null), 500);
	assert.equal(toolWidth(1000, 100), 320);
	assert.equal(toolWidth(1000, 900), 640);
	assert.equal(toolWidth(390, 640), 390);
});

test('folders use the same back stack in the workbench and in the usual file viewer', () => {
	const folder = { path: 'dir/', conversation: 'main', cwd: '' };
	const child = { ...folder, path: 'dir/a.txt' };
	let closed = 0;
	for (const docked of [true, false]) {
		fileView.set({ dock: docked ? {
			target: {} as HTMLElement,
			open: stack => fileView.set({ stack }),
			close() { closed++; fileView.set({ stack: [] }); },
		} : undefined });
		openFileView(folder);
		openFileView(child, { push: true });
		assert.deepEqual(fileView.get().stack, [folder, child]);
		backFileView();
		assert.deepEqual(fileView.get().stack, [folder]);
		closeFileView();
		assert.deepEqual(fileView.get().stack, []);
	}
	assert.equal(closed, 1);
});

test('one button: what can be opened, shut, the tabs as they were', () => {
	const opened = toggleTools(emptyTools(480));
	assert.equal(opened.start, true);
	assert.deepEqual(toggleTools(opened), emptyTools(480));
	const tab = openTool(opened, note('a'));
	assert.equal(tab.start, false);
	const shut = toggleTools({ ...tab, start: true });
	assert.deepEqual([shut.folded, shut.start, shut.tabs.length], [true, false, 1]);
	assert.deepEqual(toggleTools(shut), tab);
	assert.equal(saveTools({ ...tab, start: true }).start, false);
});

test('a conversation’s changes: each file once, by its last turn, those put back left out', () => {
	const change = (id: string, paths: string[], undone: string[] = [], workspace: string[] = []) => ({ kind: 'changes', id, from: '', to: '', undone, files: paths.map(path => ({ path, status: 'changed', copied: true })), workspace: { from: '', to: '', files: workspace.map(path => ({ path, status: 'added', copied: false })) } }) as never;
	const found = changedIn([change('one', ['a', 'b', 'c']), change('two', ['a', 'b'], ['b'], ['a'])]);
	assert.deepEqual(found.map(each => `${each.item}:${each.where}:${each.file.path}`), ['two:workspace:a', 'two:notes:a', 'one:notes:c', 'one:notes:b']);
});
