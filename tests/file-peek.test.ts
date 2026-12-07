import assert from 'node:assert/strict';
import test from 'node:test';

import { PEEK_KEPT_FOR, peekReads, peekScrollTop, slicePeekText } from '../src/retainnote/ai/panel/file-peek-model.ts';

const numbered = (count: number) => Array.from({ length: count }, (_, at) => `line ${at + 1}`).join('\n');

test("a short file whole; a long one from its start, or around the lines named when they are past the first stretch", () => {
	const short = slicePeekText('a\nb\n', null);
	assert.deepEqual(short.lines.map((line) => line.text), ['a', 'b']);
	assert.equal(short.total, 2, 'a last newline is no line more');
	assert.equal(short.cut, false);
	assert.equal(slicePeekText('', null).empty, true);

	const start = slicePeekText(numbered(1000), { from: 20, to: 25 }, { maxLines: 100 });
	assert.equal(start.from, 1);
	assert.equal(start.to, 100);
	assert.deepEqual(start.marked, { from: 20, to: 25 });
	assert.equal(start.after, true);

	const around = slicePeekText(numbered(1000), { from: 500, to: 510 }, { maxLines: 100, contextBefore: 30 });
	assert.equal(around.from, 470);
	assert.equal(around.to, 569);
	assert.equal(around.before && around.after && around.cut, true);
	// Near the end: the stretch ends with the file.
	assert.equal(slicePeekText(numbered(1000), { from: 990, to: 990 }, { maxLines: 100, contextBefore: 30 }).to, 1000);
	// Lines named past the file: its last.
	assert.deepEqual(slicePeekText(numbered(10), { from: 40, to: 50 }).marked, { from: 10, to: 10 });
});

test('a minified file: long lines cut, the characters bounded, the lines named still shown', () => {
	const long = `${'x'.repeat(5000)}\nshort`;
	const sliced = slicePeekText(long, null, { maxLineChars: 100 });
	assert.equal(sliced.lines[0]!.text.length, 101);
	assert.ok(sliced.lines[0]!.text.endsWith('…'));
	assert.equal(sliced.lines[0]!.cut, true);
	assert.equal(sliced.cut, true);
	const wide = Array.from({ length: 50 }, () => 'y'.repeat(1000)).join('\n');
	const bounded = slicePeekText(wide, { from: 40, to: 40 }, { maxChars: 5000, maxLineChars: 2000 });
	assert.ok(bounded.lines.some((line) => line.number === 40));
	assert.ok(bounded.lines.reduce((sum, line) => sum + line.text.length + 1, 0) <= 5005);
});

test('the lines named scrolled to the middle of the card, never past its ends', () => {
	assert.equal(peekScrollTop({ rowTop: 500, rowHeight: 20, height: 200, scrollHeight: 2000 }), 410);
	assert.equal(peekScrollTop({ rowTop: 20, rowHeight: 20, height: 200, scrollHeight: 2000 }), 0);
	assert.equal(peekScrollTop({ rowTop: 1990, rowHeight: 20, height: 200, scrollHeight: 2000 }), 1800);
	// Taller than the card: their start a little below its top.
	assert.equal(peekScrollTop({ rowTop: 500, rowHeight: 20, markedHeight: 600, height: 200, scrollHeight: 2000 }), 450);
	assert.equal(peekScrollTop({ rowTop: 500, rowHeight: 20, height: 200, scrollHeight: 150 }), 0);
});

test('reads kept a little while, one at a time per file; a failed one not kept; dropped when files change', async () => {
	let now = 0;
	let asked = 0;
	const reads = peekReads<string>(
		async (key) => {
			asked++;
			if (key === 'bad') throw new Error('no');
			return `read ${key}`;
		},
		{ now: () => now },
	);
	const [one, two] = await Promise.all([reads.get('a'), reads.get('a')]);
	assert.equal(one, 'read a');
	assert.equal(two, 'read a');
	assert.equal(asked, 1);
	assert.equal(reads.cached('a'), 'read a');
	now = PEEK_KEPT_FOR + 1;
	assert.equal(reads.cached('a'), null);
	await reads.get('a');
	assert.equal(asked, 2);
	await assert.rejects(reads.get('bad'));
	await assert.rejects(reads.get('bad'));
	assert.equal(asked, 4);
	reads.drop();
	assert.equal(reads.cached('a'), null);
});
