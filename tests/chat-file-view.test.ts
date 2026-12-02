import assert from 'node:assert/strict';
import test from 'node:test';

import { isOutside, looksLikePath, parseFileRef, shownPath } from '../src/retainnote/ai/panel/file-view-state.ts';

const roots = { notes: '/n', blog: '/n/blog', chats: '/n/chats', home: '/Users/me' };

test('a path as the author reads it: from where the AI works, else from the notes, else ~/…, else whole', () => {
	assert.equal(shownPath('/n/blog/a-page/run.py', '/n/blog', roots), 'a-page/run.py');
	assert.equal(shownPath('/n/.agents/memory/preferences.md', '/n/blog', roots), '.agents/memory/preferences.md');
	assert.equal(shownPath('/Users/me/.config/x.toml', '/n/blog', roots), '~/.config/x.toml');
	assert.equal(shownPath('/etc/hosts', '/n/blog', roots), '/etc/hosts');
	assert.equal(shownPath('/n/blogs/a.md', '/n/blog', null), '/n/blogs/a.md');
	assert.equal(isOutside('/n/.agents/memory/preferences.md', roots), false);
	assert.equal(isOutside('/Users/me/x.md', roots), true);
});

test('a path written with its place after it: its lines', () => {
	assert.deepEqual(parseFileRef('src/a.ts:12'), { path: 'src/a.ts', lines: { from: 12, to: 12 } });
	assert.deepEqual(parseFileRef('src/a.ts:12:3'), { path: 'src/a.ts', lines: { from: 12, to: 12 } });
	assert.deepEqual(parseFileRef('src/a.ts:10-40'), { path: 'src/a.ts', lines: { from: 10, to: 40 } });
	assert.deepEqual(parseFileRef('notes/a.md#L10-L40'), { path: 'notes/a.md', lines: { from: 10, to: 40 } });
	assert.deepEqual(parseFileRef('file:///tmp/a%20b.md'), { path: '/tmp/a b.md', lines: null });
	assert.deepEqual(parseFileRef('ai/delegations/t1/'), { path: 'ai/delegations/t1/', lines: null });
});

test('code that is a path, and code that is not', () => {
	for (const path of ['src/a.ts', 'view-demo.ts:12', 'report.md', '/tmp/out.log', '~/notes/x.md', 'ai/delegations/t1/', './run.py', 'a/b/c', 'run-1.log', 'index.js', '报告.pptx', '~/Documents/讲稿/组会_瑞士风格.pptx', 'talks/2026/slides.key']) assert.equal(looksLikePath(path), true, path);
	for (const words of ['/compact', 'npm run test', 'console.log', 'a/b', 'https://x.org/a.md', 'f(x)', '.env', '...', 'x = 1', '@types/node', '/', 'System.out', 'Node.js', 'std.err']) assert.equal(looksLikePath(words), false, words);
});
