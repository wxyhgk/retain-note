import assert from 'node:assert/strict';
import test from 'node:test';

import type { ConversationItem } from '../packages/agent-protocol/conversation.ts';
import { stepGroups } from '../src/retainnote/ai/panel/step-groups.ts';

const thought = (id: string) => ({ kind: 'thought', id, text: '想一想' }) as ConversationItem;
const tool = (id: string) => ({ kind: 'tool', id, title: id, toolKind: 'read', status: 'completed', content: [], locations: [] }) as unknown as ConversationItem;
const plan = (id: string) => ({ kind: 'plan', id, entries: [] }) as unknown as ConversationItem;

test('a stretch’s steps: two tool calls or more in a row together (a run, a height of its own), one alone and the rest each as it is', () => {
	const shape = (run: ConversationItem[]) => stepGroups(run).map((group) => ('tools' in group ? group.tools.map((item) => item.id) : group.item.id));
	assert.deepEqual(shape([thought('t1'), tool('a'), tool('b'), tool('c'), thought('t2'), tool('d'), plan('p'), tool('e'), tool('f')]), ['t1', ['a', 'b', 'c'], 't2', 'd', 'p', ['e', 'f']]);
	assert.deepEqual(shape([tool('a')]), ['a']);
	assert.deepEqual(shape([tool('a'), tool('b')]), [['a', 'b']]);
	assert.deepEqual(shape([]), []);
});
