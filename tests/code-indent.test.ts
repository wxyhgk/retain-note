import assert from 'node:assert/strict';
import test from 'node:test';

import { indentOfCode } from '../src/retainnote/editor/code-indent.ts';

test('a code block indents by what its code uses: tabs, four or two spaces; else four for Python, CodeMirror’s own for the rest', () => {
	assert.equal(indentOfCode('def f():\n    return 1\n'), '    ');
	assert.equal(indentOfCode('if a:\n    if b:\n        c\n'), '    ');
	assert.equal(indentOfCode('function f() {\n  return 1;\n}'), '  ');
	assert.equal(indentOfCode('a:\n  b:\n    c'), '  ');
	assert.equal(indentOfCode('func f() {\n\treturn\n}'), '\t');
	assert.equal(indentOfCode(' odd\n   indents'), null);
	assert.equal(indentOfCode('print(1)', 'python'), '    ');
	assert.equal(indentOfCode('print(1)', 'Python'), '    ');
	assert.equal(indentOfCode('let a = 1', 'javascript'), null);
	assert.equal(indentOfCode(''), null);
});
