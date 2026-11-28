import assert from 'node:assert/strict';
import test from 'node:test';

import { broaden } from '../browser/spectrum.ts';

test('Gaussian and Lorentzian bands are centered on the printed line and halve at the chosen width', () => {
	const lines = [{ center: 1000, intensity: 40 }];
	for (const profile of ['gaussian', 'lorentzian'] as const) {
		assert.equal(broaden(lines, 1000, 10, profile), 40);
		assert.equal(broaden(lines, 990, 10, profile), 20);
		assert.equal(broaden(lines, 1010, 10, profile), 20);
		assert.equal(broaden(lines, 1020, 20, profile), 20);
	}
	assert.equal(broaden(lines, 1020, 10, 'lorentzian'), 8);
	assert.equal(broaden(lines, 1020, 10, 'gaussian'), 2.5);
});

test('coincident bands add their intensities', () => {
	const lines = [{ center: 1000, intensity: 40 }, { center: 1000, intensity: 25 }];
	assert.equal(broaden(lines, 1000, 10, 'lorentzian'), 65);
});
