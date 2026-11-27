import assert from 'node:assert/strict';
import test from 'node:test';

import { blocksOf, entryHas, entryLine, entryOf } from '../src/retainnote/common/memory-entries.ts';

test('an entry: its day, words, where it is from, whether it is confirmed; written back as it was', () => {
	const line = '- 2026-11-22 xtb 预优化后再上 DFT 才收敛（来源 chat-20261122-101500；待确认）';
	const entry = entryOf(line)!;
	assert.deepEqual({ ...entry, line: undefined }, { kind: 'entry', line: undefined, date: '2026-11-22', text: 'xtb 预优化后再上 DFT 才收敛', source: 'chat-20261122-101500', status: 'unconfirmed', notes: [] });
	assert.equal(entryLine(entry), line);
	assert.equal(entryLine({ ...entry, status: 'confirmed' }), '- 2026-11-22 xtb 预优化后再上 DFT 才收敛（来源 chat-20261122-101500；已确认）');
});

test('entries written otherwise: no day, no brackets, brackets that say something else, other notes in them kept', () => {
	assert.deepEqual(entryOf('- 回复一律用中文。'), { kind: 'entry', line: '- 回复一律用中文。', date: '', text: '回复一律用中文。', source: null, status: null, notes: [] });
	// Brackets that are part of what it says.
	assert.equal(entryOf('- 2026-10-24 用 B3LYP（D3 校正）')!.text, '用 B3LYP（D3 校正）');
	const noted = entryOf('* 2026-11-20 HF 做到第三章 (来源: chat-1; 见 projects/hf.md; 已确认)')!;
	assert.deepEqual([noted.text, noted.source, noted.status, noted.notes], ['HF 做到第三章', 'chat-1', 'confirmed', ['见 projects/hf.md']]);
	assert.equal(entryLine(noted), '- 2026-11-20 HF 做到第三章（来源 chat-1；见 projects/hf.md；已确认）');
	assert.equal(entryOf('  - 缩进的不算'), null);
	assert.equal(entryOf('一段话'), null);
});

test('a file: headings, entries, what else is in it; found by its words', () => {
	const blocks = blocksOf('# 记忆\n\n这是目录。\n\n## 项目\n- 2026-11-20 HF（来源 chat-1；已确认）\n  - 细节\n');
	assert.deepEqual(blocks.map((block) => block.kind), ['heading', 'text', 'heading', 'entry', 'text']);
	assert.equal(entryHas(blocks[3] as never, 'chat-1'), true);
	assert.equal(entryHas(blocks[3] as never, 'hf'), true);
	assert.equal(entryHas(blocks[3] as never, 'DFT'), false);
});
