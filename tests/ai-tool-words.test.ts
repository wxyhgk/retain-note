import assert from 'node:assert/strict';
import test from 'node:test';

import { commandOf, tookOf } from '../src/studio/ai/panel/tool-words.ts';

const tool = (fields: Record<string, unknown>) => ({ kind: 'tool', id: 't', title: '', toolKind: 'execute', status: 'completed', content: [], locations: [], rawInput: null, output: '', exitCode: 0, ...fields }) as never;

test('a command shown as what was run: its folder’s cd left out; another tool none', () => {
	assert.equal(commandOf(tool({ rawInput: { command: 'cd /Users/me/blog/run && xtb water.xyz --opt' } })), 'xtb water.xyz --opt');
	assert.equal(commandOf(tool({ rawInput: { command: 'cd "/a b" && python opt.py' } })), 'python opt.py');
	assert.equal(commandOf(tool({ rawInput: { command: ['python', 'opt.py'] } })), 'python opt.py');
	assert.equal(commandOf(tool({ rawInput: { command: 'ls && cd x' } })), 'ls && cd x');
	assert.equal(commandOf(tool({ toolKind: 'read', rawInput: { command: 'cat a' } })), null);
});

test('how long a command took: said when 2 seconds or more, and once it is over', () => {
	assert.equal(tookOf(tool({ startedAt: 1000, endedAt: 1500 })), null);
	assert.equal(tookOf(tool({ startedAt: 1000, endedAt: 43_000 })), 42_000);
	assert.equal(tookOf(tool({ startedAt: 1000 })), null);
	assert.equal(tookOf(tool({ toolKind: 'edit', startedAt: 1000, endedAt: 43_000 })), null);
});
