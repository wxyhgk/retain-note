import assert from 'node:assert/strict';
import test from 'node:test';

import { menuActions, menuGroups, type MenuItem } from '../src/retainnote/common/context-menu.ts';

const item = (label: string, more = {}): MenuItem => ({ label, action: () => {}, ...more });

test('menuGroups: a line between groups, none for one left empty', () => {
	const names = (items: MenuItem[]) => items.map((entry) => (entry === 'separator' ? '—' : 'label' in entry ? entry.label : '?'));
	assert.deepEqual(names(menuGroups([item('a'), false, item('b')], [null, undefined, false], [], [item('c')])), ['a', 'b', '—', 'c']);
	assert.deepEqual(menuGroups([], [false]), []);
});

test('menuActions: those of the menus beside a row too, with its name; not titles, lines, notes, or what cannot be taken', () => {
	const found = menuActions([
		{ heading: '页面' },
		item('重命名', { hint: 'F2' }),
		'separator',
		item('不行', { disabled: true }),
		{ label: '导出', items: [item('Markdown'), item('网页', { hint: '新' }), { label: '更多', items: [item('PDF')] }] },
		// Made as it opens: not made to be looked through.
		{ label: '移到', items: () => assert.fail('made') },
		{ note: '上次编辑' },
	]);
	assert.deepEqual(found.map(({ label, hint }) => [label, hint]), [['重命名', 'F2'], ['Markdown', '导出'], ['网页', '新'], ['PDF', '更多']]);
});
