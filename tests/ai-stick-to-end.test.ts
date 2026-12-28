import assert from 'node:assert/strict';
import test from 'node:test';

import { putBack, stickToEnd, stuckAfter } from '../src/retainnote/ai/panel/stick-to-end.ts';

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

/** The list as stickToEnd reads it, with no browser: frames and resizes run by hand. */
function list() {
	const frames: (() => void)[] = [];
	/** What watches the rows' height is made first; the other watches what is over them. */
	const resized: ((entries: unknown[]) => void)[] = [];
	const globals = globalThis as unknown as Record<string, unknown>;
	const before = { requestAnimationFrame: globals.requestAnimationFrame, cancelAnimationFrame: globals.cancelAnimationFrame, ResizeObserver: globals.ResizeObserver, window: globals.window };
	globals.requestAnimationFrame = (run: () => void) => frames.push(run);
	globals.cancelAnimationFrame = () => {};
	globals.window = new EventTarget();
	globals.ResizeObserver = class {
		constructor(run: (entries: unknown[]) => void) { resized.push(run); }
		observe() {}
		disconnect() {}
	};
	const scroller = Object.assign(new EventTarget(), { scrollTop: 400, scrollHeight: 1000, clientHeight: 600, clientWidth: 300 });
	const content = { lastElementChild: null, parentElement: null };
	const toEnd = () => { scroller.scrollTop = scroller.scrollHeight - scroller.clientHeight; };
	const stick = stickToEnd(scroller as unknown as HTMLElement, content as unknown as HTMLElement, { atEnd: true, settle: false, lastIndex: () => 0, follow: () => true }, toEnd, NEAR);
	return {
		scroller,
		stick,
		/** An answer grows by `by` pixels; what that asks for is done. */
		grow(by: number) {
			scroller.scrollHeight += by;
			resized[0]!([]);
			for (const run of frames.splice(0)) run();
		},
		done() {
			stick.stop();
			Object.assign(globals, before);
		},
	};
}

test('⌘F takes the reader elsewhere while an answer comes: a scroll told of late, still at the end, does not bring the following back', () => {
	const { scroller, stick, grow, done } = list();
	try {
		grow(50);
		assert.equal(scroller.scrollTop, 450);
		stick.away();
		// The follow's own scroll, told of after; then the place found, gone to as the answer grows.
		scroller.dispatchEvent(new Event('scroll'));
		scroller.scrollTop = 100;
		scroller.scrollHeight += 20;
		scroller.dispatchEvent(new Event('scroll'));
		grow(300);
		assert.equal(scroller.scrollTop, 100);
		// The reader's own wheel to the end: followed again.
		scroller.dispatchEvent(Object.assign(new Event('wheel'), { deltaY: 900 }));
		scroller.scrollTop = scroller.scrollHeight - scroller.clientHeight;
		scroller.dispatchEvent(new Event('scroll'));
		grow(40);
		assert.equal(scroller.scrollTop, scroller.scrollHeight - scroller.clientHeight);
	} finally {
		done();
	}
});
