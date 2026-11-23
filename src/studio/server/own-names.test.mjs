import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { bothEnv, CACHE_FOLDER, cacheFolderNow, moveOldCache, OLD_CACHE_FOLDER, ownEnv } from './own-names.mjs';

function folder(t) {
	const root = mkdtempSync(join(tmpdir(), 'own-names-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	return root;
}

test('the cache by its old name is moved to its new one, all in it; already there, the new one is used and the old one left', (t) => {
	const root = folder(t);
	// Only the old one: moved, what was in it with it (its .gitignore too).
	mkdirSync(join(root, OLD_CACHE_FOLDER, 'turn-checkpoints'), { recursive: true });
	writeFileSync(join(root, OLD_CACHE_FOLDER, '.gitignore'), '*\n');
	writeFileSync(join(root, OLD_CACHE_FOLDER, 'semantic-index.sqlite'), 'kept');
	assert.equal(cacheFolderNow(root, 'semantic-index.sqlite'), join(root, OLD_CACHE_FOLDER, 'semantic-index.sqlite'));
	assert.equal(moveOldCache(root), true);
	assert.equal(existsSync(join(root, OLD_CACHE_FOLDER)), false);
	assert.equal(readFileSync(join(root, CACHE_FOLDER, 'semantic-index.sqlite'), 'utf8'), 'kept');
	assert.equal(readFileSync(join(root, CACHE_FOLDER, '.gitignore'), 'utf8'), '*\n');
	assert.ok(existsSync(join(root, CACHE_FOLDER, 'turn-checkpoints')));
	assert.equal(cacheFolderNow(root, 'semantic-index.sqlite'), join(root, CACHE_FOLDER, 'semantic-index.sqlite'));
	// Again: nothing to do.
	assert.equal(moveOldCache(root), false);

	// Both there (an old server wrote its old one again): the new one stays as it is, the old one is left.
	mkdirSync(join(root, OLD_CACHE_FOLDER));
	writeFileSync(join(root, OLD_CACHE_FOLDER, 'server.json'), '{"old":true}');
	assert.equal(moveOldCache(root), false);
	assert.equal(readFileSync(join(root, CACHE_FOLDER, 'semantic-index.sqlite'), 'utf8'), 'kept');
	assert.equal(existsSync(join(root, CACHE_FOLDER, 'server.json')), false);
	assert.ok(existsSync(join(root, OLD_CACHE_FOLDER, 'server.json')));
	assert.equal(cacheFolderNow(root), join(root, CACHE_FOLDER));
});

test('neither cache there: nothing moved, the new one is where things go (made by whoever first writes)', (t) => {
	const root = folder(t);
	assert.equal(moveOldCache(root), false);
	assert.equal(existsSync(join(root, CACHE_FOLDER)), false);
	assert.equal(cacheFolderNow(root, 'text-index.json'), join(root, CACHE_FOLDER, 'text-index.json'));
	// A file by the old name (not a folder) is no cache: left alone.
	writeFileSync(join(root, OLD_CACHE_FOLDER), 'not a folder');
	assert.equal(moveOldCache(root), false);
	assert.equal(cacheFolderNow(root), join(root, CACHE_FOLDER));
});

test('RetainNote’s environment variables: the new name first, the old one (STUDIO_…) when it is not set; given by both', () => {
	assert.equal(ownEnv('NOTES_DIR', { RETAINNOTE_NOTES_DIR: '/new', STUDIO_NOTES_DIR: '/old' }), '/new');
	assert.equal(ownEnv('NOTES_DIR', { STUDIO_NOTES_DIR: '/old' }), '/old');
	assert.equal(ownEnv('NOTES_DIR', { RETAINNOTE_NOTES_DIR: '', STUDIO_NOTES_DIR: '/old' }), '/old');
	assert.equal(ownEnv('NOTES_DIR', {}), undefined);
	assert.deepEqual(bothEnv({ ARTICLE: 'hf' }), { RETAINNOTE_ARTICLE: 'hf', STUDIO_ARTICLE: 'hf' });
});
