import test from 'node:test';
import assert from 'node:assert/strict';

import { readConfig, type Row } from '../packages/database/config.ts';
import { clip, EXCERPT_LIMIT, excerptSnapshot, snapshotLabel } from '../src/retainnote/ai/panel/context-snapshot.ts';
import { databaseSnapshot } from '../src/retainnote/editor/database/database-snapshot.ts';

const page = { slug: 'reading', title: '读书记录' };

test('page and selection excerpts retain their source, line range and truncation notice', () => {
	const text = excerptSnapshot(page, '摘'.repeat(EXCERPT_LIMIT) + '机密', { start: 2, end: 8 });
	assert.match(snapshotLabel(text)!, /选区摘录 · 读书记录 · 第 2–8 行 · 已截断/u);
	assert.match(text, /来源页：reading/u);
	assert.doesNotMatch(text, /机密/u);
	assert.equal(clip('A🚩B', 2), 'A…');
	assert.match(snapshotLabel(excerptSnapshot(page, '测试'))!, /笔记摘录/u);
	assert.match(snapshotLabel(excerptSnapshot(page, '测试', null))!, /选区摘录/u);
	assert.equal(snapshotLabel('【笔记摘录】普通粘贴'), null);
});

test('database excerpts intersect checkboxes with the current view, skip hidden properties and never widen empty selections', () => {
	const config = readConfig(JSON.stringify({
		columns: [{ name: '可见', type: 'text' }, { name: '隐藏', type: 'text' }],
		views: [{ name: '待办', type: 'table', hidden: ['隐藏'] }],
	}));
	const rows: Row[] = Array.from({ length: 45 }, (_, i) => ({
		slug: String(i), title: '题目' + i, icon: '', props: { 可见: '项目' + i, 隐藏: '机密' },
	}));
	assert.equal(databaseSnapshot(page, config, rows, new Set(['outside']), false), null);
	assert.equal(databaseSnapshot(page, config, [], new Set(), false), null);
	const text = databaseSnapshot(page, config, rows, new Set(['outside', '4']), true)!;
	assert.match(snapshotLabel(text)!, /数据库快照 · 读书记录 · 待办 · 已筛选 · 已选 1 行/u);
	assert.match(text, /题目4\t项目4/u);
	assert.doesNotMatch(text, /机密|隐藏|题目0/u);
	const bounded = databaseSnapshot(page, config, rows, new Set(), false)!;
	assert.match(snapshotLabel(bounded)!, /30 行 · 共 45 行，已截断/u);
	assert.doesNotMatch(bounded, /题目30/u);
});
