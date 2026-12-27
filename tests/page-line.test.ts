import assert from 'node:assert/strict';
import test from 'node:test';

import { hasPageLine } from '../src/retainnote/editor/page-line.ts';

test('a page block in a page’s text, whichever address its link has and wherever it is; not a link in a sentence', () => {
	for (const line of ['[丙](/blog/c/)', '[丙](/wiki/c/)', '[丙](/blog/c/#节)', '[丙](/blog/c)', '- [丙](/blog/c/)', '> - [ ] [a \\] b](/blog/c/)\r', "[丙](/blog/c/ '名')", '[丙][ref]\n\n[ref]: /blog/c/', '[丙]\n\n[丙]: /wiki/c/'])
		assert.equal(hasPageLine(`前。\n\n${line}\n\n后。\n`, 'c'), true, line);
	for (const line of ['见 [丙](/blog/c/)。', '[丁](/blog/cc/)', '[外](https://example.com/blog/c/x)', '```\n[丙](/blog/c/)\n```'])
		assert.equal(hasPageLine(`${line}\n`, 'c'), false, line);
});
