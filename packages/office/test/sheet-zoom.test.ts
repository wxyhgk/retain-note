import assert from 'node:assert/strict';
import test from 'node:test';

import { makeAxis, sizeOf } from '../sheet-layout.ts';
import { MAX_ZOOM, MIN_ZOOM, stepZoom, wheelZoom, zoomScroll, zoomShortcut } from '../sheet-zoom.ts';

const layout = (zoom: number) => ({
	rows: makeAxis(50000, null, 23, zoom),
	cols: makeAxis(2000, Float32Array.of(0, 100.5, 0, 50), 120, zoom),
	headHeight: Math.round(20 * zoom),
	headWidth: Math.round(60 * zoom),
});

test('zoom keeps a point in the same cell despite hidden columns and per-row rounding far down a sheet', () => {
	const initial = layout(1);
	const next = layout(1.1);
	assert.equal(sizeOf(initial.cols, 1), 100.5);
	assert.equal(sizeOf(next.cols, 2), 0);
	const scroll = { left: 75.5, top: 49000 * 23 };
	const pointer = { x: 110, y: 66 };
	const after = zoomScroll(initial, next, scroll, pointer);
	assert.deepEqual(after, { left: 111 + 55 / 2 - (110 - 66), top: 49002 * 25 - (66 - 22) });
	assert.deepEqual(zoomScroll(next, initial, after, pointer), scroll);
	assert.deepEqual(zoomScroll(initial, next, { ...scroll, left: 100.5 }), { left: 111, top: 49000 * 25 });
});

test('grid zoom steps and wheel gestures respect bounds and do not capture IME or ordinary typing', () => {
	assert.equal(stepZoom(MAX_ZOOM, 1), MAX_ZOOM);
	assert.equal(stepZoom(MIN_ZOOM, -1), MIN_ZOOM);
	assert.equal(stepZoom(0.86, 0), 1);
	assert.equal(stepZoom(1.05, 1), 1.1);
	assert.equal(stepZoom(1.05, -1), 1);
	assert.equal(wheelZoom(1, -2, 1), wheelZoom(1, -32, 0));
	assert.equal(wheelZoom(MAX_ZOOM, -10, 2), MAX_ZOOM);
	assert.equal(zoomShortcut({ key: '=', ctrlKey: true } as KeyboardEvent), 1);
	assert.equal(zoomShortcut({ key: '-', metaKey: true } as KeyboardEvent), -1);
	assert.equal(zoomShortcut({ key: '0', ctrlKey: true } as KeyboardEvent), 0);
	assert.equal(zoomShortcut({ key: '0', ctrlKey: true, isComposing: true } as KeyboardEvent), null);
	assert.equal(zoomShortcut({ key: '+' } as KeyboardEvent), null);
});
