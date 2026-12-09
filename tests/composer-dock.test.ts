import assert from 'node:assert/strict';
import test from 'node:test';

import { dockHasContent, dockHostFade, type DockEntry } from '../src/retainnote/ai/panel/composer-dock.ts';

const item: DockEntry = { kind: 'item', present: true };
const card: DockEntry = { kind: 'card', present: true };
const gone: DockEntry = { kind: 'item', present: false };
const leaving: DockEntry = { kind: 'item', present: true, leaving: true };
const staticRow: DockEntry = { kind: 'static', present: true };

test('a dock has content for what takes room: items and cards there, not static rows or rows leaving', () => {
	assert.equal(dockHasContent([]), false);
	assert.equal(dockHasContent([gone, staticRow]), false);
	assert.equal(dockHasContent([leaving]), false);
	assert.equal(dockHasContent([item]), true);
	assert.equal(dockHasContent([staticRow, card]), true);
});

test('the host draws the fade only when the dock is masked and does not draw it itself', () => {
	assert.equal(dockHostFade(false, true), false);
	assert.equal(dockHostFade(false, false), false);
	assert.equal(dockHostFade(true, true), false);
	assert.equal(dockHostFade(true, false), true);
});
