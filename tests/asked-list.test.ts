import assert from 'node:assert/strict';
import test from 'node:test';

import type { AsideRecord, ConversationItem } from '../packages/agent-protocol/conversation.ts';
import { askedLists, firstLine } from '../src/retainnote/ai/panel/asked-list.ts';

const schema = { type: 'object', properties: { basis: { type: 'string', title: '基组' } } } as never;

test('what was asked, three ways: what the author said (插话 marked), the 问问 beside it, what the AI asked and the answer', () => {
	const items: ConversationItem[] = [
		{ kind: 'user', id: 'u1', text: '算一下水的偶极矩\n用 B3LYP' } as ConversationItem,
		{ kind: 'question', id: 'q1', toolCallId: null, message: '用哪个基组？', schema, answer: { action: 'accept', content: { basis: 'def2-TZVP' } } },
		{ kind: 'message', id: 'm1', text: '偶极矩是 1.85 D。' } as ConversationItem,
		{ kind: 'user', id: 'u2', text: '换成 MP2', steer: true } as ConversationItem,
		{ kind: 'question', id: 'q2', toolCallId: null, message: '要不要加溶剂？', schema, answer: { action: 'decline' } },
		{ kind: 'question', id: 'q3', toolCallId: null, message: '继续吗？', schema, answer: null },
	];
	const rows = items.map((item) => ({ item }));
	const asides: AsideRecord[] = [
		{ id: 'a1', item: 'm1', selected: '1.85  D', created: '', turns: [{ question: '这个值和实验比怎么样？', answer: '…' }, { question: '误差来源？', answer: '…' }] },
		{ id: 'a2', item: 'gone', selected: 'x', created: '', turns: [] },
		{ id: 'a3', item: 'm1', selected: '', created: '', turns: [{ question: '看看这个回答有没有问题', answer: '…' }], kind: 'opinion', by: { agentId: 'pi', agent: 'pi', value: 'anthropic/claude-haiku-5-5', model: 'Haiku 5.5' }, told: 0 },
	];
	const lists = askedLists(rows, asides);
	assert.deepEqual(
		lists.said.map(({ id, index, detail }) => ({ id, index, detail })),
		[
			{ id: 'u1', index: 0, detail: '' },
			{ id: 'u2', index: 3, detail: '插话' },
		],
	);
	assert.deepEqual(
		lists.questions.map(({ text, detail, index }) => ({ text, detail, index })),
		[
			{ text: '用哪个基组？', detail: '你答：def2-TZVP', index: 1 },
			{ text: '要不要加溶剂？', detail: '跳过了', index: 4 },
			{ text: '继续吗？', detail: '还没回答', index: 5 },
		],
	);
	// A 问问 with nothing asked in it is not listed; one is gone to by the answer it was asked of; another AI's look, by who looked.
	assert.deepEqual(
		lists.asides.map(({ text, index, detail }) => ({ text, index, detail })),
		[
			{ text: '这个值和实验比怎么样？', index: 2, detail: '问的是「1.85 D」 · 问了 2 次' },
			{ text: '看看这个回答有没有问题', index: 2, detail: '请 pi · Haiku 5.5 看的整条回答' },
		],
	);
});

test('a row shows the first line of what was asked, cut when long', () => {
	assert.equal(firstLine('算一下\n第二行'), '算一下');
	assert.equal(firstLine('长'.repeat(90)), `${'长'.repeat(80)}…`);
});
