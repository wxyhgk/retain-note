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
