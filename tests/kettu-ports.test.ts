import assert from 'node:assert/strict';
import test from 'node:test';
import { terminalMatches } from '../src/retainnote/panels/terminal-find.ts';
import { cacheDropFrom } from '../src/retainnote/ai/panel/turn-words.ts';
import { UsageMeter, addTurnUsage } from '../packages/agents/usage-meter.mjs';
import type { TurnRecord } from '../packages/agent-protocol/conversation.ts';

test('terminal find maps a wide glyph and soft wraps without joining a hard line break', () => {
	const rows = [['a', 'a', '中', '', ' '], ['文', '', '.', 'a', 'a'], ['b']];
	const buffer = {
		length: rows.length,
		getLine(n: number) {
			const cells = rows[n];
			if (!cells) return;
			return {
				isWrapped: n === 1, length: cells.length, translateToString: () => cells.join(''),
				getCell: (x: number) => ({ getChars: () => cells[x]?.trim() ?? '', getWidth: () => cells[x] ? (cells[x + 1] === '' ? 2 : 1) : 0 }),
			};
		},
	};
	assert.deepEqual(terminalMatches(buffer, '中文'), [{ row: 0, column: 2, endRow: 1, endColumn: 2 }]);
	assert.equal(terminalMatches(buffer, 'AA').length, 2);
	assert.equal(terminalMatches(buffer, '.').length, 1);
	assert.equal(terminalMatches(buffer, 'ab').length, 0);
	assert.equal(terminalMatches(buffer, '').length, 0);
});

test('cache warnings require samples, ignore dilution, stopped turns and missing counts, and accept a genuine zero', () => {
	const meter = new UsageMeter(() => {});
	function turn(inputTokens: number, cachedReadTokens?: number): TurnRecord {
		const usage = addTurnUsage(null, meter.turnUsed({ usage: { inputTokens, cachedReadTokens } }))!;
		return { startedAt: 1, endedAt: 2, ended: 'done', usage };
	}
	const base = turn(5000, 45000);
	assert.equal(cacheDropFrom(base, turn(50000, 0)), '90');
	assert.equal(cacheDropFrom(base, turn(50000)), null);
	assert.equal(cacheDropFrom(base, { ...turn(50000, 0), model: { name: 'other', value: 'other' } }), null);
	const partial = meter.turnUsed({ usage: { inputTokens: 50000, cachedReadTokens: 0 }, _meta: { retainnote: { cacheReported: false } } });
	assert.equal(partial?.cacheReported, false);
	assert.equal(addTurnUsage(base.usage, partial)?.cacheReported, false);
	assert.equal(cacheDropFrom(base, turn(150000, 45000)), null);
	assert.equal(cacheDropFrom(base, turn(1000, 1000)), null);
	assert.equal(cacheDropFrom(base, { ...turn(50000, 0), ended: 'stopped' }), null);
	assert.equal(cacheDropFrom(null, base), null);
});
