import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { retainnoteEnv, cacheFolder, ownEnv, settingsFile } from './own-names.mjs';

function folder(t) {
	const root = mkdtempSync(join(tmpdir(), 'own-names-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	return root;
}

test('the RetainNote cache and settings paths are resolved without creating files', (t) => {
	const root = folder(t);
	assert.equal(cacheFolder(root, 'semantic-index.sqlite'), join(root, '.retainnote-cache', 'semantic-index.sqlite'));
	assert.equal(settingsFile(root), join(root, '.retainnote-settings.json'));
	assert.equal(existsSync(cacheFolder(root)), false);
	assert.equal(existsSync(settingsFile(root)), false);
});

test('RetainNote reads and writes environment variables with the RETAINNOTE_ prefix', () => {
	assert.equal(ownEnv('NOTES_DIR', { RETAINNOTE_NOTES_DIR: '/notes' }), '/notes');
	assert.equal(ownEnv('NOTES_DIR', { RETAINNOTE_NOTES_DIR: '' }), undefined);
	assert.equal(ownEnv('NOTES_DIR', {}), undefined);
	assert.deepEqual(retainnoteEnv({ ARTICLE: 'hf' }), { RETAINNOTE_ARTICLE: 'hf' });
});
