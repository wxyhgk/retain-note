import assert from 'node:assert/strict';
import test from 'node:test';
import { history, redo, undo } from '@codemirror/commands';
import { EditorState, type Transaction } from '@codemirror/state';
import { fileLineBreaks, fileText, sameFileText } from '../src/retainnote/files/file-line-breaks.ts';

function edit(doc: string) {
	const state = EditorState.create({ doc, extensions: [fileLineBreaks(doc), history({ newGroupDelay: 0 })] });
	const editor = { state, dispatch(tr: Transaction) { editor.state = tr.state; } };
	return {
		change(from: number, to: number, insert: string) {
			editor.dispatch(editor.state.update({ changes: { from, to, insert }, userEvent: insert ? 'input.type' : 'delete.backward' }));
		},
		text: () => fileText(editor.state),
		clean: () => sameFileText(editor.state, state),
		undo: () => undo(editor),
		redo: () => redo(editor),
	};
}

test('the untouched endings and trailing blanks persist after edits, undo, redo and paste', () => {
	for (const text of ['a\r\nb\nc\r\n', 'a\r\nb\rc', 'a\r\nb\r\nc\r\n\r\n', 'a\nb\rc\n', 'a', '']) {
		const file = edit(text);
		assert.equal(file.text(), text);
		file.change(0, 0, 'x');
		assert.equal(file.text(), 'x' + text);
		file.undo();
		assert.ok(file.clean());
		file.redo();
		assert.equal(file.text(), 'x' + text);
	}
	const file = edit('a\r\nb\nc\r\n');
	file.change(0, 4, 'x\ny\nz\r');
	assert.equal(file.text(), 'x\r\ny\r\nz\r\nc\r\n');
	file.undo();
	assert.ok(file.clean());
	file.redo();
	assert.equal(file.text(), 'x\r\ny\r\nz\r\nc\r\n');
});

test('Enter at EOL then Backspace restores the minority break, and a new blank cannot collapse', () => {
	const file = edit('a\rb\nc\n');
	file.change(1, 1, '\n');
	assert.equal(file.text(), 'a\r\r\nb\nc\n');
	file.change(1, 2, '');
	assert.ok(file.clean());
	file.undo();
	assert.equal(file.text(), 'a\r\r\nb\nc\n');
	file.undo();
	assert.ok(file.clean());
	file.redo();
	file.redo();
	assert.ok(file.clean());
	const tie = edit('a\rb\nc');
	tie.change(5, 5, '\n');
	assert.equal(tie.text(), 'a\rb\nc\r');
});
