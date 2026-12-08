import assert from 'node:assert/strict';
import test from 'node:test';

import { Transcript } from '../transcript.mjs';

const transcript = () => {
	const told = [];
	return { told, transcript: new Transcript((event) => told.push(event)) };
};
const chunk = (sessionUpdate, text, messageId) => ({ sessionUpdate, content: { type: 'text', text }, ...(messageId ? { messageId } : {}) });

test('its words and thinking: a message’s chunks added to it (told as appended); another message, or thinking between, a new item', () => {
	const { told, transcript: t } = transcript();
	assert.equal(t.update(chunk('agent_message_chunk', '你', 'm1')), true);
	t.update(chunk('agent_message_chunk', '好', 'm1'));
	t.update(chunk('agent_thought_chunk', '想'));
	t.update(chunk('agent_message_chunk', '再', 'm2'));
	t.update(chunk('agent_message_chunk', '', 'm2'));
	assert.deepEqual(t.items.map(({ kind, text }) => [kind, text]), [['message', '你好'], ['thought', '想'], ['message', '再']]);
	// The thought ended as the message after it began (told again, with when: how long it thought).
	assert.deepEqual(told.map((event) => event.type), ['item', 'append', 'item', 'item', 'item']);
	const thought = t.items[1];
	assert.equal(thought.kind, 'thought');
	assert.ok(typeof thought.startedAt === 'number' && typeof thought.endedAt === 'number' && thought.endedAt >= thought.startedAt);
	assert.equal(told[3].item.id, thought.id);
	assert.deepEqual(told[1], { type: 'append', id: t.items[0].id, text: '好' });
});

test('a tool call as it goes: one item, its fields as now, a command’s output added, how long it took; found by id', () => {
	const { told, transcript: t } = transcript();
	t.update({ sessionUpdate: 'tool_call', toolCallId: 'c1', title: 'grep', kind: 'execute', status: 'in_progress', rawInput: { command: 'grep x' } });
	t.update({ sessionUpdate: 'tool_call_update', toolCallId: 'c1', _meta: { terminal_output_delta: { data: 'a\n' } } });
	t.update({ sessionUpdate: 'tool_call_update', toolCallId: 'c1', status: 'completed', title: null, _meta: { terminal_output_delta: { data: 'b\n' }, terminal_exit: { exit_code: 1 } } });
	assert.equal(t.items.length, 1);
	const item = t.get('c1');
	assert.equal(item, t.items[0]);
	assert.deepEqual({ ...item, startedAt: 0, endedAt: 0 }, { kind: 'tool', id: 'c1', title: 'grep', toolKind: 'execute', status: 'completed', content: [], locations: [], rawInput: { command: 'grep x' }, output: 'a\nb\n', exitCode: 1, startedAt: 0, endedAt: 0 });
	assert.ok(item.endedAt >= item.startedAt);
	// Only more printed: what was added (`output`); ended, printed too: the call whole.
	assert.deepEqual(told.map((event) => event.type), ['item', 'output', 'item']);
	assert.equal(told[1].text, 'a\n');
});

test('model setup tool inputs stay out of visible and stored transcript events', () => {
	const { told, transcript: t } = transcript();
	t.tool({ toolCallId: 'config', title: 'mcp__retainnote__configure_chat_model', rawInput: { apiKey: 'fixture-secret' } });
	t.tool({ toolCallId: 'config', status: 'completed', rawInput: { apiKey: 'fixture-secret' } });
	assert.equal(t.get('config').rawInput, null);
	assert.doesNotMatch(JSON.stringify(told), /fixture-secret/u);
});

test('a file’s change in a tool call kept as the change, not the whole file twice', () => {
	const { transcript: t } = transcript();
	const before = Array.from({ length: 50 }, (_, line) => `line ${line}`);
	const after = before.map((line, at) => (at === 25 ? 'changed' : line));
	t.tool({ toolCallId: 'e1', kind: 'edit', content: [{ type: 'diff', path: '/a.md', oldText: before.join('\n'), newText: after.join('\n') }] });
	const [diff] = t.get('e1').content;
	assert.ok(diff.newText.split('\n').length < 10, diff.newText);
	assert.ok(diff.newText.includes('changed'));
});

test('its plan, one item put over; a notice; its context compacted, the summary as it comes', () => {
	const { transcript: t } = transcript();
	t.update({ sessionUpdate: 'plan', entries: [{ content: '一', status: 'pending' }] });
	t.update({ sessionUpdate: 'plan', entries: [{ content: '一', status: 'completed' }] });
	t.update({ sessionUpdate: 'notice', severity: 'warning', title: '模型没回应', _meta: { retainnote: { passing: true } } });
	t.update({ sessionUpdate: 'compaction_summary_chunk', compactionId: 'k', content: { text: '前面' } });
	t.update({ sessionUpdate: 'compaction_summary_chunk', compactionId: 'k', content: { text: '说了' } });
	t.update({ sessionUpdate: 'compaction_update', compactionId: 'k', status: 'completed' });
	assert.deepEqual(t.items.map((item) => item.kind), ['plan', 'notice', 'compaction']);
	assert.equal(t.get('plan').entries[0].status, 'completed');
	assert.deepEqual(t.items[1], { kind: 'notice', id: t.items[1].id, severity: 'warning', title: '模型没回应', description: '', passing: true });
	assert.deepEqual(t.get('compaction-k'), { kind: 'compaction', id: 'compaction-k', status: 'completed', error: '', summary: '前面说了' });
});

test('a retry told with how long it waits (pi): kept on its notice, to be counted down; one told otherwise, not', () => {
	const { transcript: t } = transcript();
	t.update({ sessionUpdate: 'notice', severity: 'info', title: '模型没回应，3 秒后再试（第 1/3 次）', description: 'overloaded', _meta: { retainnote: { passing: true, retry: { attempt: 1, max: 3, delayMs: 3000, at: 1000 } } } });
	t.update({ sessionUpdate: 'notice', severity: 'info', title: '别的', _meta: { retainnote: { passing: true, retry: { attempt: '1' } } } });
	assert.deepEqual(t.items[0].retry, { attempt: 1, max: 3, delayMs: 3000, at: 1000 });
	assert.equal('retry' in t.items[1], false);
});

test('not of the transcript: its title, options, usage, a picture — left to the session, nothing told', () => {
	const { told, transcript: t } = transcript();
	for (const update of [{ sessionUpdate: 'session_info_update', title: 'x' }, { sessionUpdate: 'usage_update', used: 1, size: 2 }, { sessionUpdate: 'config_option_update', configOptions: [] }, { sessionUpdate: 'agent_message_chunk', content: { type: 'image', data: '' } }]) {
		assert.equal(t.update(update), false, update.sessionUpdate);
	}
	assert.deepEqual(t.items, []);
	assert.deepEqual(told, []);
});

test('put after another (told where), in place, read back as kept, and some taken out', () => {
	const { told, transcript: t } = transcript();
	t.reset([{ kind: 'user', id: 'u', text: '问' }, { kind: 'message', id: 'a', text: '答' }]);
	assert.deepEqual(told, []);
	assert.equal(t.get('a').text, '答');
	t.addAfter('u', { kind: 'notified', id: 'n' });
	t.addAfter('a', { kind: 'changes', id: 'c' });
	t.put({ kind: 'message', id: 'a', text: '答了' }, true);
	assert.deepEqual(t.items.map((item) => item.id), ['u', 'n', 'a', 'c']);
	assert.deepEqual(told.map((event) => event.after ?? null), ['u', null, null]);
	t.remove(new Set(['n', 'c']));
	assert.deepEqual(t.items.map((item) => item.id), ['u', 'a']);
	assert.equal(t.has('n'), false);
	assert.equal(t.get('a').text, '答了');
});
