import assert from 'node:assert/strict';
import test from 'node:test';

import { putBack, stuckAfter } from '../src/retainnote/ai/panel/stick-to-end.ts';

const NEAR = 40;

test('the conversation kept at its end: there once scrolled to within reach of it, by anything', () => {
	assert.equal(stuckAfter(false, { left: 0, top: 900, before: 400, own: false }, NEAR), true);
	assert.equal(stuckAfter(false, { left: 40, top: 900, before: 900, own: true }, NEAR), true);
});

test('not once moved up away from the end (the reader, the scroll bar, ⌘F); moved down short of it, as it was', () => {
	assert.equal(stuckAfter(true, { left: 600, top: 300, before: 900, own: false }, NEAR), false);
	assert.equal(putBack(true, { left: 600, top: 300, before: 900, own: false }), false);
	assert.equal(stuckAfter(false, { left: 600, top: 500, before: 300, own: false }, NEAR), false);
	assert.equal(stuckAfter(true, { left: 600, top: 500, before: 300, own: false }, NEAR), true);
});

test('the list growing under it (an answer coming, its first words already past the end) leaves it there', () => {
	assert.equal(stuckAfter(true, { left: 63, top: 0, before: 0, own: false }, NEAR), true);
});

test('moved up, or put short of its end, by the list itself as its rows are first drawn (WebKit): kept there, put back', () => {
	const moved = { left: 1500, top: 43922, before: 45423, own: true };
	assert.equal(stuckAfter(true, moved, NEAR), true);
	assert.equal(putBack(true, moved), true);
	assert.equal(putBack(true, { left: 485, top: 43576, before: 42561, own: true }), true);
	// Not kept there (read elsewhere): left where it is.
	assert.equal(putBack(false, moved), false);
});
