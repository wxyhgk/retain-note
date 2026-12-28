import assert from 'node:assert/strict';
import test from 'node:test';

import { isWhole, movedBox, pulledBox, roundedBox, wholeOf } from '../src/retainnote/editor/crop-box.ts';

const size = { width: 400, height: 200 };
const box = { x: 100, y: 50, width: 200, height: 100 };

test('moved, it stays as large and within the picture', () => {
	assert.deepEqual(movedBox(box, 20, -10, size), { ...box, x: 120, y: 40 });
	assert.deepEqual(movedBox(box, 999, 999, size), { ...box, x: 200, y: 100 });
	assert.deepEqual(movedBox(box, -999, -999, size), { ...box, x: 0, y: 0 });
});

test('pulled, only the edges held move: to the picture\'s own at most, not past the one across', () => {
	assert.deepEqual(pulledBox(box, ['left'], -30, 40, size, 20), { x: 70, y: 50, width: 230, height: 100 });
	assert.deepEqual(pulledBox(box, ['right', 'bottom'], 30, 20, size, 20), { x: 100, y: 50, width: 230, height: 120 });
	assert.deepEqual(pulledBox(box, ['left', 'top'], -999, -999, size, 20), { x: 0, y: 0, width: 300, height: 150 });
	assert.deepEqual(pulledBox(box, ['left', 'top'], 999, 999, size, 20), { x: 280, y: 130, width: 20, height: 20 });
	assert.deepEqual(pulledBox(box, ['right'], -999, 0, size, 20), { x: 100, y: 50, width: 20, height: 100 });
	const thin = { x: 0, y: 0, width: 400, height: 4 };
	assert.deepEqual(pulledBox(thin, ['bottom'], 0, -99, { width: 400, height: 4 }, 20), thin, 'a picture smaller than the least is not pulled past itself');
});

test('in whole pixels, one at least, within the picture', () => {
	assert.deepEqual(roundedBox({ x: 0.4, y: 0.4, width: 399.4, height: 199.8 }, size), wholeOf(size));
	assert.ok(isWhole(roundedBox(wholeOf(size), size), size));
	assert.deepEqual(roundedBox({ x: 500, y: 500, width: 9, height: 9 }, size), { x: 399, y: 199, width: 1, height: 1 });
	assert.ok(!isWhole(box, size));
});
