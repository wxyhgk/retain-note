import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as turn } from 'node:timers/promises';

import { followUnsaved, saveAll, type Written } from '../src/retainnote/wiring/desktop-saving.ts';
import { createQuitSave } from '../tools/retainnote-electron/src/quit-save.ts';

// The desktop app quitting right after something is typed: saved first; not to be saved, asked.

function shell({ saves = async () => true, anyway = false }: { saves?: (id: number) => Promise<boolean>; anyway?: boolean } = {}) {
	const log: string[] = [];
	const guard = createQuitSave({
		save: (id) => { log.push('save ' + id); return saves(id); },
		quitAnyway: async () => { log.push('ask'); return anyway; },
		// As app.quit(): before-quit at once.
		quit: () => log.push(guard.putOff() ? 'put off again' : 'quit'),
	});
	return { guard, log };
}

test('nothing unsaved: the quit is never put off (a macOS log out would stop)', () => {
	const { guard, log } = shell();
	assert.equal(guard.putOff(), false);
	guard.said(1, true);
	guard.said(1, false);
	guard.said(2, true);
	guard.gone(2);
	assert.equal(guard.putOff(), false);
	assert.deepEqual(log, []);
});

test('words not saved: put off till every page with some has saved, once however often it is asked, then gone', async () => {
	const { guard, log } = shell();
	guard.said(1, true);
	guard.said(2, true);
	assert.equal(guard.putOff(), true);
	assert.equal(guard.putOff(), true);
	await turn();
	assert.deepEqual(log, ['save 1', 'save 2', 'quit']);
});

test('not saved: asked; back to the page, the app stays, and the next quit tries again', async () => {
	let works = false;
	const { guard, log } = shell({ saves: async () => works });
	guard.said(1, true);
	assert.equal(guard.putOff(), true);
	await turn();
	assert.deepEqual(log, ['save 1', 'ask']);
	works = true;
	assert.equal(guard.putOff(), true);
	await turn();
	assert.deepEqual(log.slice(2), ['save 1', 'quit']);
});

test('not saved, let go by the author: quit; a page gone meanwhile has nothing to lose', async () => {
	const let_go = shell({ saves: async () => { throw new Error('gone wrong'); }, anyway: true });
	let_go.guard.said(1, true);
	let_go.guard.putOff();
	await turn();
	// Not known to be saved, not asked either: it stays.
	assert.deepEqual(let_go.log, ['save 1']);

	const refused = shell({ saves: async () => false, anyway: true });
	refused.guard.said(1, true);
	refused.guard.putOff();
	await turn();
	assert.deepEqual(refused.log, ['save 1', 'ask', 'quit']);

	const closed = shell({ saves: async (id) => { closed.guard.gone(id); return false; } });
	closed.guard.said(1, true);
	closed.guard.putOff();
	await turn();
	assert.deepEqual(closed.log, ['save 1', 'quit']);
});

function written(): Written & { unsaved: boolean; works: boolean; change(): void } {
	let heard: (now: { dirty: boolean }) => void = () => {};
	return {
		unsaved: false,
		works: true,
		hasUnsavedEdits() { return this.unsaved; },
		async flush() { if (this.works) this.unsaved = false; return this.works; },
		subscribe(listener) { heard = listener; },
		change() { this.unsaved = true; heard({ dirty: true }); },
	};
}

test('the page: unsaved at the first key, not later; clear once quiet and saved; a change not typed counts too', (t) => {
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const [article, peek] = [written(), written()];
	const said: boolean[] = [];
	const page = new EventTarget();
	followUnsaved(page, [article, peek], (unsaved) => said.push(unsaved));
	assert.deepEqual(said, [false]);
	page.dispatchEvent(new Event('keydown'));
	page.dispatchEvent(new Event('input'));
	assert.deepEqual(said, [false, true]);
	peek.unsaved = true;
	t.mock.timers.tick(1000);
	assert.deepEqual(said, [false, true]);
	peek.unsaved = false;
	t.mock.timers.tick(1000);
	assert.deepEqual(said, [false, true, false]);
	article.change();
	assert.equal(said.at(-1), true);
});

test('the page: the article and the row being written in its peek are both saved; one that cannot be, said so', async () => {
	const [article, peek] = [written(), written()];
	article.unsaved = peek.unsaved = true;
	assert.equal(await saveAll([article, peek]), true);
	assert.equal(peek.unsaved, false);
	article.unsaved = peek.unsaved = true;
	article.works = false;
	assert.equal(await saveAll([article, peek]), false);
	assert.equal(peek.unsaved, false, 'the other is saved all the same');
});
