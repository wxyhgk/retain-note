import assert from 'node:assert/strict';
import test from 'node:test';

import { minus, signed } from '../numbers.mjs';

test('numbers with their decimals, a minus sign for a negative one', () => {
	assert.equal(signed(-76.40812, 6), '−76.408120');
	assert.equal(signed(12.5, 1), '12.5');
	assert.equal(signed(-1532.4, 1), '−1532.4');
	assert.equal(signed(0, 2), '0.00');
	assert.equal(minus('-2'), '−2');
	assert.equal(minus('3-4'), '3-4');
});
