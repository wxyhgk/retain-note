import assert from 'node:assert/strict';
import test from 'node:test';

import { layoutItems, type Layout } from '../src/retainnote/common/layout-menu.ts';

test('显示方式: 侧栏, 悬浮, 全屏, then 新窗口; the one shown ticked; the one chosen told', () => {
	const chosen: Layout[] = [];
	const items = layoutItems('float', (layout) => chosen.push(layout));
	assert.deepEqual(
		items.map((item) => (item === 'separator' ? '—' : `${item.label}${item.hint ?? ''}`)),
		['侧栏', '悬浮✓', '全屏', '—', '新窗口'],
	);
	for (const item of items) if (item !== 'separator') item.action();
	assert.deepEqual(chosen, ['side', 'float', 'full', 'window']);
	const marks = (now: Layout | null) => layoutItems(now, () => {}).flatMap((item) => (item !== 'separator' && item.hint ? [item.label] : []));
	assert.deepEqual(marks('window'), ['新窗口']);
	assert.deepEqual(marks('full'), ['全屏']);
	assert.deepEqual(marks(null), []);
});
