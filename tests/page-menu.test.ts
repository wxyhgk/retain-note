import assert from 'node:assert/strict';
import test from 'node:test';

import type { MenuItem } from '../src/retainnote/common/context-menu.ts';
import { fileMenu } from '../src/retainnote/files/file-menu.ts';
import { pageActions, pageMenu, type PageMenuHost } from '../src/retainnote/pages/page-menu.ts';
import type { ArticleSummary } from '../src/retainnote/types.ts';

const page = { slug: 'a', title: '甲', kind: 'blog' } as unknown as ArticleSummary;
const names = (items: MenuItem[]) => items.map((item) => (item === 'separator' ? '—' : 'label' in item ? item.label : 'note' in item ? '注' : '题'));
const all = (starred = false): PageMenuHost => ({ isFavorite: () => starred, toggleFavorite() {}, copyLink() {}, duplicate() {}, moveTo() {}, remove() {}, openInNewTab() {}, openBeside() {}, edited: () => Date.now() });

test('a page’s menu has one order wherever it is; what its place adds goes before where it opens', () => {
	const items = pageMenu(pageActions(page, all(), { rename() {}, keys: true }), [{ label: '新建一行', action() {} }], [false]);
	assert.deepEqual(names(items), ['加入常用', '—', '复制链接', '复制一份', '重命名', '移到…', '移到回收站', '—', '新建一行', '—', '在新标签页打开', '在旁边打开', '—', '注']);
	assert.equal(names(pageMenu(pageActions(page, all(true))))[0], '移出常用');
});

test('what the host cannot do is not offered, and leaves no empty group', () => {
	assert.deepEqual(names(pageMenu(pageActions(page, { openInNewTab() {} }))), ['在新标签页打开']);
	assert.deepEqual(names(pageMenu(pageActions(page, {}))), []);
});

test('a file’s menu: only what is given, 移到回收站 the one in red', () => {
	const items = fileMenu({ open: [{ label: '打开', action() {} }], copyPath() {}, rename() {}, trash() {} });
	assert.deepEqual(names(items), ['打开', '—', '复制路径', '重命名', '移到回收站']);
	assert.deepEqual(items.filter((item) => typeof item === 'object' && 'danger' in item && item.danger).map((item) => (item as { label: string }).label), ['移到回收站']);
});
