import assert from 'node:assert/strict';
import test from 'node:test';

import { plainTell, withContext } from '../telling.mjs';

test('plainly: the page open but not given told by its file; given, the file given alone; none, nothing', () => {
	const open = { slug: 'method', title: '方法', path: 'method/index.md' };
	assert.equal(withContext('看看当前的', { open }), '看看当前的\n\n<context>\n作者正开着的页面：method/index.md（没附上正文；作者说「当前」「这篇」「这个」时多半指它，需要时去读）\n</context>');
	// Standing: in a system prompt (pi), not with each thing said.
	assert.equal(plainTell.context({ open }, 'message'), '');
	assert.match(plainTell.context({ open }, 'standing'), /作者正开着的页面/u);
	assert.equal(withContext('看看', { article: { ...open, brief: null }, open }), '看看\n\n<context>\n打开的文件：method/index.md\n</context>');
	assert.match(withContext('对比', { article: { title: '结果', path: 'result/index.md' }, open }), /打开的文件：result\/index\.md\n作者正开着的页面：method\/index\.md/u);
	assert.equal(withContext('你好', {}), '你好');
});
