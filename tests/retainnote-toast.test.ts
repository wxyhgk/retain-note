import assert from 'node:assert/strict';
import test from 'node:test';

import { dismissToast, showToast, toasts } from '../src/retainnote/common/toast.ts';

test('ordinary notifications wait behind a toast with an action', () => {
	toasts.set({ shown: null });
	showToast('已移动页面', { action: { label: '撤销', run() {} } });
	const actionable = toasts.get().shown!;

	showToast('已复制路径');
	assert.equal(toasts.get().shown, actionable);

	dismissToast(actionable.round);
	assert.equal(toasts.get().shown?.message, '已复制路径');
});

test('a toast with an action put aside by another with an action comes back after it', () => {
	toasts.set({ shown: null });
	showToast('整理好了：《HF 推导笔记》', { action: { label: '打开', run() {} } });
	showToast('已合并磁盘上的改动（1 处）', { action: { label: '查看', run() {} } });
	const merged = toasts.get().shown!;
	assert.equal(merged.message, '已合并磁盘上的改动（1 处）');

	dismissToast(merged.round);
	assert.equal(toasts.get().shown?.message, '整理好了：《HF 推导笔记》');
	assert.equal(toasts.get().shown?.action?.label, '打开');
	dismissToast(toasts.get().shown!.round);
	assert.equal(toasts.get().shown, null);

	// An error says what went wrong, nothing after it.
	showToast('已移动页面', { action: { label: '撤销', run() {} } });
	showToast('没有存上', true);
	dismissToast(toasts.get().shown!.round);
	assert.equal(toasts.get().shown, null);
});
