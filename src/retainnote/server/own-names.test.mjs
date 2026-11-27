import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { retainnoteEnv, CACHE_FOLDER, cacheFolderNow, LEGACY_CACHE_FOLDER, moveOldCache, ownEnv, settingsFile, SETTINGS_FILE } from './own-names.mjs';

function folder(t) {
	const root = mkdtempSync(join(tmpdir(), 'own-names-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	return root;
}

test('the cache by its old name is moved to its new one, all in it; already there, the new one is used and the old one left', (t) => {
	const root = folder(t);
	// Only the old one: moved, what was in it with it (its .gitignore too).
	mkdirSync(join(root, LEGACY_CACHE_FOLDER, 'turn-checkpoints'), { recursive: true });
	writeFileSync(join(root, LEGACY_CACHE_FOLDER, '.gitignore'), '*\n');
	writeFileSync(join(root, LEGACY_CACHE_FOLDER, 'semantic-index.sqlite'), 'kept');
	assert.equal(cacheFolderNow(root, 'semantic-index.sqlite'), join(root, LEGACY_CACHE_FOLDER, 'semantic-index.sqlite'));
	assert.equal(moveOldCache(root), true);
	assert.equal(existsSync(join(root, LEGACY_CACHE_FOLDER)), false);
	assert.equal(readFileSync(join(root, CACHE_FOLDER, 'semantic-index.sqlite'), 'utf8'), 'kept');
	assert.equal(readFileSync(join(root, CACHE_FOLDER, '.gitignore'), 'utf8'), '*\n');
	assert.ok(existsSync(join(root, CACHE_FOLDER, 'turn-checkpoints')));
	assert.equal(cacheFolderNow(root, 'semantic-index.sqlite'), join(root, CACHE_FOLDER, 'semantic-index.sqlite'));
	// Again: nothing to do.
	assert.equal(moveOldCache(root), false);

	// Both there (an old server wrote its old one again): the new one stays as it is, the old one is left.
	mkdirSync(join(root, LEGACY_CACHE_FOLDER));
	writeFileSync(join(root, LEGACY_CACHE_FOLDER, 'server.json'), '{"old":true}');
	assert.equal(moveOldCache(root), false);
	assert.equal(readFileSync(join(root, CACHE_FOLDER, 'semantic-index.sqlite'), 'utf8'), 'kept');
	assert.equal(existsSync(join(root, CACHE_FOLDER, 'server.json')), false);
	assert.ok(existsSync(join(root, LEGACY_CACHE_FOLDER, 'server.json')));
	assert.equal(cacheFolderNow(root), join(root, CACHE_FOLDER));
});

test('neither cache there: nothing moved, the new one is where things go (made by whoever first writes)', (t) => {
	const root = folder(t);
	assert.equal(moveOldCache(root), false);
	assert.equal(existsSync(join(root, CACHE_FOLDER)), false);
	assert.equal(cacheFolderNow(root, 'text-index.json'), join(root, CACHE_FOLDER, 'text-index.json'));
	// A file by the old name (not a folder) is no cache: left alone.
	writeFileSync(join(root, LEGACY_CACHE_FOLDER), 'not a folder');
	assert.equal(moveOldCache(root), false);
	assert.equal(cacheFolderNow(root), join(root, CACHE_FOLDER));
});

test('the settings filename is migrated and values present only in the old file are preserved', (t) => {
	const root = folder(t);
	writeFileSync(join(root, '.studio-settings.json'), JSON.stringify({ locale: 'zh', notion: { token: 'saved', api: 'old' }, driveRoot: '/old-drive' }));
	assert.equal(settingsFile(root), join(root, SETTINGS_FILE));
	assert.equal(existsSync(join(root, '.studio-settings.json')), false);
	assert.deepEqual(JSON.parse(readFileSync(join(root, SETTINGS_FILE), 'utf8')), { locale: 'zh', notion: { token: 'saved', api: 'old' }, driveRoot: '/old-drive' });

	writeFileSync(join(root, '.studio-settings.json'), JSON.stringify({ locale: 'old', notion: { token: 'old-token', api: 'old-api', workspace: 'saved' }, driveRoot: '/old-drive' }));
	writeFileSync(join(root, SETTINGS_FILE), JSON.stringify({ locale: 'en', notion: { token: 'new-token' } }));
	settingsFile(root);
	assert.deepEqual(JSON.parse(readFileSync(join(root, SETTINGS_FILE), 'utf8')), { locale: 'en', notion: { token: 'new-token', api: 'old-api', workspace: 'saved' }, driveRoot: '/old-drive' });
	assert.equal(existsSync(join(root, '.studio-settings.json')), false);
});

test('RetainNote reads and writes environment variables with the RETAINNOTE_ prefix', () => {
	assert.equal(ownEnv('NOTES_DIR', { RETAINNOTE_NOTES_DIR: '/notes' }), '/notes');
	assert.equal(ownEnv('NOTES_DIR', { RETAINNOTE_NOTES_DIR: '' }), undefined);
	assert.equal(ownEnv('NOTES_DIR', {}), undefined);
	assert.deepEqual(retainnoteEnv({ ARTICLE: 'hf' }), { RETAINNOTE_ARTICLE: 'hf' });
});
