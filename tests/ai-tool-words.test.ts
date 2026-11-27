import assert from 'node:assert/strict';
import test from 'node:test';

import { commandOf, exitedOnly, exitOf, exitWords, tookOf } from '../src/retainnote/ai/panel/tool-words.ts';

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

test('a command’s exit as its agent said it: Codex beside the call, pi on the last line of what it printed', () => {
	const said = (text: string) => [{ type: 'content', content: { type: 'text', text } }];
	assert.equal(exitOf(tool({ exitCode: 2 })), 2);
	assert.equal(exitOf(tool({ exitCode: null, rawOutput: { exit_code: 1 } })), 1);
	assert.equal(exitOf(tool({ exitCode: null, status: 'failed', content: said('0\n\nCommand exited with code 1') })), 1);
	assert.equal(exitOf(tool({ exitCode: null, status: 'failed', content: said('Command timed out after 120 seconds') })), null);
	assert.equal(exitOf(tool({ exitCode: null, content: said('echo "Command exited with code 3" was printed\nmore') })), null);
});

test('failed only in exiting other than 0: not a failed call; could not run (126, 127), killed (past 128), or no exit said are', () => {
	const failed = (fields: Record<string, unknown>) => tool({ status: 'failed', exitCode: null, ...fields });
	assert.equal(exitedOnly(failed({ exitCode: 1 })), true);
	assert.equal(exitedOnly(failed({ rawOutput: { exit_code: 1 }, toolKind: 'search' })), true);
	assert.equal(exitedOnly(failed({ exitCode: 127 })), false);
	assert.equal(exitedOnly(failed({ exitCode: 137 })), false);
	assert.equal(exitedOnly(failed({})), false);
	assert.equal(exitedOnly(tool({ exitCode: 1 })), false);
	assert.equal(exitWords(tool({ toolKind: 'search' }), 1), '没找到');
	assert.equal(exitWords(tool({}), 1), '退出码 1');
});
