import { readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { ownEnv } from './own-names.mjs';

/** This machine's own settings of the RetainNote's code (out of git): where the notes are. */
export const LOCAL_FILE = '.retainnote-local.json';
const LEGACY_LOCAL_FILE = '.studio-local.json';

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
	for (const name of [LOCAL_FILE, LEGACY_LOCAL_FILE]) {
		try {
			const file = realpathSync(resolve(codeRoot, name));
			const { notes } = JSON.parse(readFileSync(file, 'utf8'));
			if (typeof notes === 'string' && notes.trim()) return isAbsolute(notes) ? notes : resolve(dirname(file), notes);
		} catch {
			// Try the next configuration file.
		}
	}
	return resolve(codeRoot);
}
