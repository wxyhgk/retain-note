import assert from 'node:assert/strict';
import test from 'node:test';

import { GLIDE_VIEWPORTS, fadeEdges, glideBehavior } from '../src/retainnote/common/scroll-fade.ts';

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


test('a jump glides only within two viewports, and lands straight there beyond or when motion is kept down', () => {
	assert.equal(GLIDE_VIEWPORTS, 2);
	assert.equal(glideBehavior(0, 800), 'smooth');
	assert.equal(glideBehavior(1600, 800), 'smooth');
	assert.equal(glideBehavior(1601, 800), 'auto');
	// Not drawn at all (a virtual list has not mounted it): far by definition.
	assert.equal(glideBehavior(null, 800), 'auto');
	const restore = (globalThis as { matchMedia?: unknown }).matchMedia;
	(globalThis as { matchMedia?: unknown }).matchMedia = () => ({ matches: true });
	try {
		assert.equal(glideBehavior(10, 800), 'auto');
	} finally {
		(globalThis as { matchMedia?: unknown }).matchMedia = restore;
	}
});
