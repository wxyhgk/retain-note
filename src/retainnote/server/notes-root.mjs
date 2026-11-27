import { existsSync, readFileSync, realpathSync, renameSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { ownEnv } from './own-names.mjs';

/** This machine's own settings of the RetainNote's code (out of git): where the notes are. */
export const LOCAL_FILE = '.retainnote-local.json';
export const LEGACY_LOCAL_FILE = '.studio-local.json';

function localFile(codeRoot) {
	const current = resolve(codeRoot, LOCAL_FILE);
	const legacy = resolve(codeRoot, LEGACY_LOCAL_FILE);
	if (!existsSync(current) && existsSync(legacy)) {
		try {
			renameSync(legacy, current);
		} catch {
			return legacy;
		}
	}
	return current;
}

/**
 * Where the author's notes are, the RetainNote's code being elsewhere: their articles (blog/), 小程序 (apps/), chats/,
 * repos/, page templates (templates/), the trash, the RetainNote's settings and its private files. Said by
 * RETAINNOTE_NOTES_DIR, else by `notes` in the code's .retainnote-local.json (`{ "notes": "../my-notes" }`, a path from the
 * code's folder or a whole one), else the code's own folder (notes and code in one repository, as they once were). A
 * path is from where the file really is: a copy of the code linking to it (RetainNote.app's rescue) finds the same notes.
 * @param {string} codeRoot the RetainNote's code (where package.json is)
 */
export function notesRoot(codeRoot) {
	if (ownEnv('NOTES_DIR')) return resolve(ownEnv('NOTES_DIR'));
	const current = localFile(codeRoot);
	for (const path of [current, resolve(codeRoot, LEGACY_LOCAL_FILE)]) {
		if (path === current && !existsSync(path)) continue;
		try {
			const file = realpathSync(path);
			const { notes } = JSON.parse(readFileSync(file, 'utf8'));
			if (typeof notes === 'string' && notes.trim()) return isAbsolute(notes) ? notes : resolve(dirname(file), notes);
		} catch {
			// Try the legacy file only if the new one is unusable.
		}
	}
	return resolve(codeRoot);
}
