import assert from 'node:assert/strict';
import test from 'node:test';

import { UsageMeter } from '../usage-meter.mjs';

const meter = () => {
	const noted = [];
	return { noted, meter: new UsageMeter((entry) => noted.push(entry)) };
};

test('a turn’s tokens as its agent says them; nothing said, nothing noted', () => {
	const { noted, meter: m } = meter();
	m.turnUsed({ stopReason: 'end_turn' });
	m.turnUsed({ usage: { inputTokens: 10, outputTokens: 5, cachedReadTokens: 3, cachedWriteTokens: -1 } });
	assert.deepEqual(noted, [{ input: 10, output: 5, cacheRead: 3, cacheWrite: 0, turn: true }]);
});

test('pi’s turn: its model and cost with the tokens', () => {
	const { noted, meter: m } = meter();
	m.turnUsed({ usage: { inputTokens: 1, outputTokens: 2 }, _meta: { retainnote: { model: 'deepseek-flash', cost: { amount: 0.01, currency: 'CNY' } } } });
	assert.deepEqual(noted, [{ model: 'deepseek-flash', input: 1, output: 2, cacheRead: 0, cacheWrite: 0, cost: 0.01, currency: 'CNY', turn: true }]);
});

test('the whole cost said each turn: what it grew by noted; the model said with it named the next turn’s tokens', () => {
	const { noted, meter: m } = meter();
	m.costGrew({ cost: { amount: 0.5, currency: 'USD' }, _meta: { '_claude/model': 'claude-x' } });
	m.costGrew({ cost: { amount: 0.5, currency: 'USD' } });
	m.costGrew({ cost: { amount: 0.75, currency: 'USD' } });
	m.turnUsed({ usage: { inputTokens: 4, outputTokens: 4 } });
	assert.deepEqual(noted, [
		{ model: 'claude-x', cost: 0.5, currency: 'USD' },
		{ cost: 0.25, currency: 'USD' },
		{ model: 'claude-x', input: 4, output: 4, cacheRead: 0, cacheWrite: 0, turn: true },
	]);
});

test('less than before, or a new adapter: counted from nothing', () => {
	const { noted, meter: m } = meter();
	m.costGrew({ cost: { amount: 2, currency: 'USD' }, _meta: { '_claude/model': 'claude-x' } });
	m.costGrew({ cost: { amount: 0.5, currency: 'USD' } });
	m.restart();
	m.costGrew({ cost: { amount: 0.25, currency: 'USD' } });
	m.turnUsed({ usage: { inputTokens: 1, outputTokens: 1 } });
	assert.deepEqual(noted.map((entry) => entry.cost ?? entry.model ?? null), [2, 0.5, 0.25, null]);
});
