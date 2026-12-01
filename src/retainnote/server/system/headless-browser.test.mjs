import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { nearestHeadlessShell } from './headless-browser.mjs';

test('the headless shell Playwright asks for not installed: the nearest in its cache, nothing downloaded', async (t) => {
	const cache = await mkdtemp(join(tmpdir(), 'ms-playwright-'));
	t.after(() => rm(cache, { recursive: true, force: true }));
	const shell = async (revision) => {
		const folder = join(cache, `chromium_headless_shell-${revision}`, 'chrome-headless-shell-mac-arm64');
		await mkdir(folder, { recursive: true });
		await writeFile(join(folder, 'chrome-headless-shell'), '');
		return join(folder, 'chrome-headless-shell');
	};
	assert.equal(nearestHeadlessShell({ cache, wanted: 1217 }), undefined);
	await shell(1178);
	const near = await shell(1223);
	await shell(1243);
	// An empty folder (a download cut short) passed over.
	await mkdir(join(cache, 'chromium_headless_shell-1218'));
	assert.equal(nearestHeadlessShell({ cache, wanted: 1217 }), near);
	// The one asked for there: Playwright finds it itself.
	await shell(1217);
	assert.equal(nearestHeadlessShell({ cache, wanted: 1217 }), undefined);
	assert.equal(nearestHeadlessShell({ cache: join(cache, 'none'), wanted: 1217 }), undefined);
});
