import assert from 'node:assert/strict';
import test from 'node:test';

import { EDGES, fitted, followPointer, isPlace, resized } from '../src/retainnote/common/floating-box.ts';

const room = { width: 1000, height: 800 };
const fit = { smallest: { width: 320, height: 280 }, margin: 12, room };

test('fitted: no smaller than the least, no larger than the room less its margin, on it', () => {
	assert.deepEqual(fitted({ left: 100, top: 100, width: 400, height: 300 }, fit), { left: 100, top: 100, width: 400, height: 300 });
	assert.deepEqual(fitted({ left: 100, top: 100, width: 10, height: 10 }, fit), { left: 100, top: 100, width: 320, height: 280 });
	assert.deepEqual(fitted({ left: -50, top: -50, width: 5000, height: 5000 }, fit), { left: 12, top: 12, width: 976, height: 776 });
	assert.deepEqual(fitted({ left: 900, top: 700, width: 400, height: 300 }, fit), { left: 588, top: 488, width: 400, height: 300 });
});

test('fitted: a height left to the content stays so, kept on screen as if 40 tall', () => {
	assert.deepEqual(fitted({ left: 10, top: 790, width: 300, height: null }, { ...fit, smallest: { width: 280, height: 160 }, margin: 8 }), { left: 10, top: 752, width: 300, height: null });
});

test('resized freely: the sides named move, the opposite ones stay, no smaller from the west or north', () => {
	const start = { left: 100, top: 100, width: 400, height: 300 };
	const smallest = fit.smallest;
	assert.deepEqual(resized(start, 'se', 50, 20, { smallest }), { left: 100, top: 100, width: 450, height: 320 });
	assert.deepEqual(resized(start, 'e', -500, 0, { smallest }), { left: 100, top: 100, width: -100, height: 300 }, 'east is left to fitted');
	assert.deepEqual(resized(start, 'nw', 30, 10, { smallest }), { left: 130, top: 110, width: 370, height: 290 });
	assert.deepEqual(resized(start, 'w', 300, 0, { smallest }), { left: 180, top: 100, width: 320, height: 300 });
	assert.deepEqual(resized(start, 'n', 0, 200, { smallest }), { left: 100, top: 120, width: 400, height: 280 });
	assert.deepEqual(fitted(resized(start, 'e', -500, 0, { smallest }), fit), { left: 100, top: 100, width: 320, height: 300 });
});

test('resized within a room: the sides stop at its edges and at the least', () => {
	const start = { left: 100, top: 100, width: 400, height: 300 };
	const options = { smallest: { width: 280, height: 180 }, stopAt: room };
	assert.deepEqual(resized(start, 'e', 900, 0, options), { left: 100, top: 100, width: 900, height: 300 });
	assert.deepEqual(resized(start, 's', 0, -500, options), { left: 100, top: 100, width: 400, height: 180 });
	assert.deepEqual(resized(start, 'w', -500, 0, options), { left: 0, top: 100, width: 500, height: 300 });
	assert.deepEqual(resized(start, 'w', 500, 0, options), { left: 220, top: 100, width: 280, height: 300 });
	assert.deepEqual(resized(start, 'ne', 10, -500, options), { left: 100, top: 0, width: 410, height: 400 });
	assert.equal(EDGES.length, 8);
});

test('a place read back is one only with four finite numbers', () => {
	assert.equal(isPlace({ left: 1, top: 2, width: 3, height: 4 }), true);
	assert.equal(isPlace({ left: 1, top: 2, width: 3 }), false);
	assert.equal(isPlace({ left: 1, top: 2, width: 3, height: null }), false);
	assert.equal(isPlace({ left: '1', top: 2, width: 3, height: 4 }), false);
	assert.equal(isPlace(null), false);
	assert.equal(isPlace(7), false);
});

test('the pointer followed from where it went down until it is let go', () => {
	const target = new EventTarget() as EventTarget & { setPointerCapture(id: number): void; captured?: number };
	target.setPointerCapture = (id) => (target.captured = id);
	const pointer = (type: string, x: number, y: number) => Object.assign(new Event(type, { cancelable: true }), { clientX: x, clientY: y, pointerId: 7 }) as unknown as PointerEvent;
	const from = pointer('pointerdown', 10, 20);
	const moves: Array<[number, number]> = [];
	let done = 0;
	followPointer(from, target as unknown as HTMLElement, (dx, dy) => moves.push([dx, dy]), () => (done += 1));
	assert.equal(from.defaultPrevented, true);
	assert.equal(target.captured, 7);
	target.dispatchEvent(pointer('pointermove', 15, 25));
	target.dispatchEvent(pointer('pointermove', 5, 40));
	target.dispatchEvent(pointer('pointerup', 5, 40));
	target.dispatchEvent(pointer('pointermove', 100, 100));
	assert.deepEqual(moves, [[5, 5], [-5, 20]]);
	assert.equal(done, 1);
});
