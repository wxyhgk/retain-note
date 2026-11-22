import assert from 'node:assert/strict';
import test from 'node:test';

import { snapSplit, snapWidth, splitLabel } from '../blocks/touches.ts';

// After ArcMD's clampedResizeDelta (table.go): a divider within 6 px of equal widths goes there; each side keeps 48 px.

test('a divider dragged near equal widths snaps there', () => {
	// 300 and 500: equal at +100.
	assert.deepEqual(snapSplit(300, 500, 95, true), { delta: 100, snapped: true });
	assert.deepEqual(snapSplit(300, 500, 106, true), { delta: 100, snapped: true });
	assert.deepEqual(snapSplit(300, 500, 107, true), { delta: 107, snapped: false });
	assert.deepEqual(snapSplit(300, 500, -40, true), { delta: -40, snapped: false });
});

test('a divider keeps each side 48 px wide at least', () => {
	assert.deepEqual(snapSplit(300, 500, -400, true), { delta: -252, snapped: false });
	assert.deepEqual(snapSplit(300, 500, 600, true), { delta: 452, snapped: false });
	assert.deepEqual(snapSplit(300, 500, -400, true, 80), { delta: -220, snapped: false });
});

test('two equal columns do not snap at the press itself, only once the pointer has gone some way', () => {
	assert.deepEqual(snapSplit(400, 400, 3, false), { delta: 3, snapped: false });
	assert.deepEqual(snapSplit(400, 400, 3, true), { delta: 0, snapped: true });
});

test('a table column dragged alone snaps to the width of the one across its edge', () => {
	assert.deepEqual(snapWidth(205, 200, 260, true), { width: 200, snapped: true });
	assert.deepEqual(snapWidth(193, 200, 260, true), { width: 193, snapped: false });
	assert.deepEqual(snapWidth(20, 200, 260, true), { width: 48, snapped: false });
	assert.deepEqual(snapWidth(202, 200, 200, false), { width: 202, snapped: false });
});

test('the pill says how two columns share their width', () => {
	assert.equal(splitLabel(400, 400), '50% · 50%');
	assert.equal(splitLabel(300, 500), '38% · 62%');
	assert.equal(splitLabel(0, 0), '0% · 100%');
});
