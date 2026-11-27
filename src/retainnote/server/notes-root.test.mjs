import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { retainnoteBlogRoot } from './articles/page-version.mjs';
import { retainnoteSettingsFile } from './locale-settings.mjs';
import { LEGACY_LOCAL_FILE, LOCAL_FILE, notesRoot } from './notes-root.mjs';

test('the notes are where RETAINNOTE_NOTES_DIR says, else where the local configuration says, else with the code', (t) => {
	const code = realpathSync(mkdtempSync(join(tmpdir(), 'retainnote-code-')));
	const saved = { notes: process.env.RETAINNOTE_NOTES_DIR, blog: process.env.RETAINNOTE_BLOG_DIR };
	delete process.env.RETAINNOTE_NOTES_DIR;
	delete process.env.RETAINNOTE_BLOG_DIR;
	t.after(() => {
		rmSync(code, { recursive: true, force: true });
		for (const [name, value] of [['RETAINNOTE_NOTES_DIR', saved.notes], ['RETAINNOTE_BLOG_DIR', saved.blog]]) {
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		}
	});

	// Notes and code in one folder, as before.
	assert.equal(notesRoot(code), code);
	assert.equal(retainnoteBlogRoot(code), join(code, 'blog'));

	// This machine's file: a path from the code's folder, or a whole one.
	writeFileSync(join(code, LOCAL_FILE), JSON.stringify({ notes: '../my-notes' }));
	assert.equal(notesRoot(code), join(code, '..', 'my-notes'));
	assert.equal(retainnoteBlogRoot(code), join(code, '..', 'my-notes', 'blog'));
	assert.equal(retainnoteSettingsFile(code), join(code, '..', 'my-notes', '.retainnote-settings.json'));
	// A copy of the code with the file linked in (RetainNote.app's rescue, .retainnote-cache/rescue): the same notes.
	const rescue = join(code, '.retainnote-cache', 'rescue');
	mkdirSync(rescue, { recursive: true });
	symlinkSync(join(code, LOCAL_FILE), join(rescue, LOCAL_FILE));
	assert.equal(notesRoot(rescue), join(code, '..', 'my-notes'));
	writeFileSync(join(code, LOCAL_FILE), JSON.stringify({ notes: '/elsewhere/notes' }));
	assert.equal(notesRoot(code), '/elsewhere/notes');

	// The environment before the file.
	process.env.RETAINNOTE_NOTES_DIR = '/from/env';
	assert.equal(notesRoot(code), '/from/env');

	// A file that says nothing usable: with the code.
	delete process.env.RETAINNOTE_NOTES_DIR;
	writeFileSync(join(code, LOCAL_FILE), '{ not json');
	assert.equal(notesRoot(code), code);

	writeFileSync(join(code, LEGACY_LOCAL_FILE), JSON.stringify({ notes: '../legacy-notes' }));
	assert.equal(notesRoot(code), join(code, '..', 'legacy-notes'));
	assert.ok(existsSync(join(code, LEGACY_LOCAL_FILE)));
	rmSync(join(code, LOCAL_FILE));
	assert.equal(notesRoot(code), join(code, '..', 'legacy-notes'));
	assert.equal(existsSync(join(code, LEGACY_LOCAL_FILE)), false);
	assert.ok(existsSync(join(code, LOCAL_FILE)));
	writeFileSync(join(code, LOCAL_FILE), JSON.stringify({ notes: '../my-notes' }));
	assert.equal(notesRoot(code), join(code, '..', 'my-notes'));
});
