import assert from 'node:assert/strict';
import test from 'node:test';

import type { Conversation } from '../packages/agent-protocol/conversation.ts';
import { attentionChanges, attentionContent, clipMergedTitle, MAX_MERGED_TITLES, toldElsewhere, withNotice, type AttentionNotice } from '../src/retainnote/common/attention-notices.ts';
import { dismissToast, gathering, showToast, toasts } from '../src/retainnote/common/toast.ts';

const notice = (id: string, kind: AttentionNotice['kind'] = 'done', name = `对话 ${id}`): AttentionNotice => ({ id, kind, detail: name, name });
const chat = (id: string, change: Partial<Conversation> = {}): Conversation => ({ id, title: `对话 ${id}`, state: 'idle', waiting: null, lastTurn: null, ...change }) as Conversation;

test('one notice alone is said as before: why, and what of', () => {
	assert.deepEqual(attentionContent([notice('a')]), { message: 'AI 做完了：对话 a', error: false, named: [], more: 0 });
	assert.equal(attentionContent([{ ...notice('a', 'asking'), detail: '运行 ls' }]).message, 'AI 在等你：运行 ls');
	assert.equal(attentionContent([notice('a', 'failed')]).error, true);
});

test('several make one: how many, why, the latest named first, the rest counted', () => {
	const list = ['a', 'b', 'c', 'd', 'e'].reduce<AttentionNotice[]>((all, id) => withNotice(all, notice(id)), []);
	const content = attentionContent(list);
	assert.equal(content.message, '5 个 AI 对话做完了：');
	assert.deepEqual(content.named.map((each) => each.id), ['e', 'd', 'c']);
	assert.equal(content.named.length, MAX_MERGED_TITLES);
	assert.equal(content.more, 2);
	assert.equal(attentionContent([notice('a', 'asking'), notice('b', 'asking')]).message, '2 个 AI 对话在等你：');
	assert.equal(attentionContent([notice('a', 'asking'), notice('b')]).message, '2 个 AI 对话要你看看：');
});

test("a conversation's newer notice takes the place of its older one, as the latest", () => {
	const list = withNotice(withNotice(withNotice([], notice('a', 'asking')), notice('b')), notice('a'));
	assert.deepEqual(list.map((each) => [each.id, each.kind]), [['b', 'done'], ['a', 'done']]);
});

test('names are put on one line and clipped by width, a CJK character counting two', () => {
	assert.equal(clipMergedTitle('  整理\n  文献  '), '整理 文献');
	assert.equal(clipMergedTitle('a'.repeat(40), 10), `${'a'.repeat(9)}…`);
	assert.equal(clipMergedTitle('读'.repeat(20), 10), `${'读'.repeat(4)}…`);
	assert.equal(clipMergedTitle('   '), '');
});

test('between two readings of the list: those that came to wait, or whose turn ended done or failed', () => {
	const before = [chat('a', { state: 'running' }), chat('b', { state: 'running' }), chat('c', { state: 'running' }), chat('d', { state: 'running' }), chat('e')];
	const after = [
		chat('a', { state: 'idle', lastTurn: { ended: 'done', endedAt: 10 } }),
		chat('b', { state: 'running', waiting: 'permission' }),
		chat('c', { state: 'idle', lastTurn: { ended: 'stopped', endedAt: 11 } }),
		chat('d', { state: 'failed', lastTurn: { ended: 'failed', endedAt: 12 } }),
		chat('e'),
		chat('new', { lastTurn: { ended: 'done', endedAt: 13 } }),
	];
	assert.deepEqual(attentionChanges(before, after).map((each) => [each.id, each.kind]), [['a', 'done'], ['b', 'asking'], ['d', 'failed']]);
	// Read again unchanged: nothing new.
	assert.deepEqual(attentionChanges(after, after), []);
});

test("a scheduled task's run is not called for as done or failed (the task tells of it, as 消息), nor any turn of nothing worth telling; waiting still is", () => {
	const before = ['quiet', 'found', 'failed', 'asking', 'mine'].map((id) => chat(id, { state: 'running' }));
	const after = [
		chat('quiet', { lastTurn: { ended: 'done', endedAt: 10, automated: true, quiet: true } }),
		chat('found', { lastTurn: { ended: 'done', endedAt: 11, automated: true } }),
		chat('failed', { state: 'failed', lastTurn: { ended: 'failed', endedAt: 12, automated: true } }),
		chat('asking', { state: 'running', waiting: 'question' }),
		// The author's own turn whose answer began with [quiet]: nothing to call them for either.
		chat('mine', { lastTurn: { ended: 'done', endedAt: 13, quiet: true } }),
	];
	assert.deepEqual(attentionChanges(before, after).map((each) => [each.id, each.kind]), [['asking', 'asking']]);
	assert.equal(toldElsewhere({ ended: 'done', endedAt: 1 }), false);
	assert.equal(toldElsewhere(null), false);
});

test('a toast that gathers is changed in place while it shows, its time counted again; gone, a new one', () => {
	toasts.set({ shown: null });
	showToast('AI 做完了：a', { merge: 'ai', action: { label: '去看看', run() {} } });
	const first = gathering('ai')!;
	showToast('2 个 AI 对话做完了：', { merge: 'ai', links: [{ label: 'a', run() {} }, { label: 'b', run() {} }] });
	const merged = gathering('ai')!;
	assert.equal(merged.round, first.round);
	assert.equal(merged.version, 1);
	assert.deepEqual(merged.links?.map((link) => link.label), ['a', 'b']);
	// A plain message waits behind it, as behind one with an action.
	showToast('已复制');
	assert.equal(toasts.get().shown, merged);
	dismissToast(merged.round);
	assert.equal(gathering('ai'), null);
	assert.equal(toasts.get().shown?.message, '已复制');
});
