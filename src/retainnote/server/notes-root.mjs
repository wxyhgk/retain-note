import { readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { ownEnv } from './own-names.mjs';

/** This machine's own settings of the RetainNote's code (out of git): where the notes are. */
export const LOCAL_FILE = '.retainnote-local.json';

/**
 * Where the author's notes are, the RetainNote's code being elsewhere: their articles (blog/), 小程序 (apps/), chats/,
 * repos/, page templates (templates/), the trash, the RetainNote's settings and its private files. Said by
 * RETAINNOTE_NOTES_DIR, else by `notes` in the code's .retainnote-local.json (`{ "notes": "../my-notes" }`, a path from the
 * code's folder or a whole one), else the code's own folder (notes and code in one repository, as they once were). A
 * path is from where the file really is: a copy of the code linking to it (RetainNote.app's rescue) finds the same notes.
 * @param {string} codeRoot the RetainNote's code (where package.json is)
 */
export function notesRoot(codeRoot) {
	return notesRootFrom(codeRoot).path;
}

/**
 * The notes' folder (notesRoot) and what said it: `env` (RETAINNOTE_NOTES_DIR), `local-file` (.retainnote-local.json),
 * `code` (neither: the code's own folder), for a mistake to say where to look (bin/retainnote.mjs).
 * @param {string} codeRoot
 * @returns {{ path: string, from: 'env' | 'local-file' | 'code' }}
 */
export function notesRootFrom(codeRoot) {
	if (ownEnv('NOTES_DIR')) return { path: resolve(ownEnv('NOTES_DIR')), from: 'env' };
	try {
		const file = realpathSync(resolve(codeRoot, LOCAL_FILE));
		const { notes } = JSON.parse(readFileSync(file, 'utf8'));
		if (typeof notes === 'string' && notes.trim()) return { path: isAbsolute(notes) ? notes : resolve(dirname(file), notes), from: 'local-file' };
	} catch {
		// Missing or unreadable configuration: use the code folder.
	}
	return { path: resolve(codeRoot), from: 'code' };
}
