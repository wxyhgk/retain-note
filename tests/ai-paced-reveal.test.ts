import assert from 'node:assert/strict';
import test from 'node:test';

import { REVEAL_MS, TEXT_RENDER_PACE_MS, revealStep } from '../src/retainnote/ai/panel/paced-text.ts';

test('an answer come whole is let out in even steps, done in about REVEAL_MS whatever its length', () => {
	for (const length of [30, 300, 3000]) {
		const text = '字'.repeat(length);
		let shown = 0;
		let steps = 0;
		while (shown < text.length) {
			const next = revealStep(shown, text);
			assert.ok(next > shown);
			shown = next;
			steps += 1;
		}
		assert.ok(steps * TEXT_RENDER_PACE_MS <= REVEAL_MS + TEXT_RENDER_PACE_MS, `${length}: ${steps} steps`);
		assert.ok(steps >= Math.min(length / 2, REVEAL_MS / TEXT_RENDER_PACE_MS) - 1, `${length}: ${steps} steps`);
	}
});

test('a step never ends inside a character of two halves (an emoji)', () => {
	const text = `${'a'.repeat(40)}😀${'b'.repeat(40)}`;
	for (let shown = 0; shown < text.length; shown = revealStep(shown, text)) {
		const end = revealStep(shown, text);
		const last = text.charCodeAt(end - 1);
		assert.ok(end === text.length || !(last >= 0xd800 && last <= 0xdbff), `cut at ${end}`);
	}
});
