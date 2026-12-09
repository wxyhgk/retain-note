import assert from 'node:assert/strict';
import test from 'node:test';

import { fadeEdges } from '../src/retainnote/common/scroll-fade.ts';

test('a scroller fades an edge only when there is more beyond it', () => {
	assert.deepEqual(fadeEdges(0, 1000, 400), { top: false, bottom: true });
	assert.deepEqual(fadeEdges(600, 1000, 400), { top: true, bottom: false });
	assert.deepEqual(fadeEdges(300, 1000, 400), { top: true, bottom: true });
	// At neither end, or shorter than the screen: nothing fades.
	assert.deepEqual(fadeEdges(1200, 1000, 1000), { top: true, bottom: false });
	assert.deepEqual(fadeEdges(0, 400, 400), { top: false, bottom: false });
	// A fractional position at an end is at the end.
	assert.deepEqual(fadeEdges(1.5, 1000, 400), { top: false, bottom: true });
	assert.deepEqual(fadeEdges(598.5, 1000, 400), { top: true, bottom: false });
});
