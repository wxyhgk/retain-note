import assert from 'node:assert/strict';
import test from 'node:test';

import { keyboardInset } from '../src/retainnote/common/keyboard-inset.ts';
import { isSwipeLeft, movedTooFar } from '../src/retainnote/common/touch-gestures.ts';

// From Ramet: packages/web/src/viewport.test.ts (the keyboard's height: the layout viewport's bottom less the visual
// viewport's; 0 where the page is made shorter itself; never below 0).
test('keyboardInset: Safari on iOS, the keyboard out: what it covers at the bottom', () => {
	assert.equal(keyboardInset(800, { height: 500, offsetTop: 0 }), 300);
	// The page pushed up 20px as a field was focused: the same covered.
	assert.equal(keyboardInset(800, { height: 480, offsetTop: 20 }), 300);
	assert.equal(keyboardInset(1180, { height: 859.6, offsetTop: 0, scale: 1 }), 320);
});

test('keyboardInset: no keyboard, or Chrome on Android (the page made shorter itself): 0, never below', () => {
	assert.equal(keyboardInset(800, { height: 800, offsetTop: 0 }), 0);
	assert.equal(keyboardInset(500, { height: 500.4, offsetTop: 0 }), 0);
	assert.equal(keyboardInset(500, { height: 600, offsetTop: 0 }), 0);
});

test('keyboardInset: zoomed in with two fingers (or a pinch on a Mac) is not a keyboard', () => {
	assert.equal(keyboardInset(800, { height: 400, offsetTop: 120, scale: 2 }), 0);
	assert.equal(keyboardInset(800, { height: 500, offsetTop: 0, scale: 1.005 }), 300);
});

test('a press moved too far is not a press; a swipe left is far to the left and more sideways than not', () => {
	assert.equal(movedTooFar({ x: 0, y: 0 }, { x: 8, y: 8 }), false);
	assert.equal(movedTooFar({ x: 0, y: 0 }, { x: 0, y: 13 }), true);
	assert.equal(isSwipeLeft({ x: 220, y: 600 }, { x: 70, y: 606 }), true);
	assert.equal(isSwipeLeft({ x: 220, y: 600 }, { x: 190, y: 600 }), false);
	assert.equal(isSwipeLeft({ x: 220, y: 600 }, { x: 160, y: 700 }), false);
	assert.equal(isSwipeLeft({ x: 100, y: 600 }, { x: 220, y: 600 }), false);
});
