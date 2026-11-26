import { existsSync, lstatSync, renameSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** Reads RetainNote's environment variable with the given suffix. */
export function ownEnv(name, env = process.env) {
	return env[`RETAINNOTE_${name}`] || undefined;
}

/** Prefixes environment variables for a program launched by RetainNote. */
export function retainnoteEnv(values) {
	return Object.fromEntries(Object.entries(values).map(([name, value]) => [`RETAINNOTE_${name}`, value]));
}

/** RetainNote's cache folder, in the code's folder and in the notes' (out of git: each has a .gitignore of `*`). */
export const CACHE_FOLDER = '.retainnote-cache';

/** What it was called before 2026-11-23. */
export const OLD_CACHE_FOLDER = '.studio-cache';

/** The cache folder of `root` (the code's, or the notes'), or a path in it. */
export const cacheFolder = (root, ...path) => resolve(root, CACHE_FOLDER, ...path);

/**
 * The cache folder of `root` (or a path in it) as it is now, for what reads and writes it without moving it (the
 * `retainnote` command, which may run beside a server of before, still writing in the old one): the new one, else the
 * old one not moved yet, else the new one. Moved later with all in it, nothing kept there is lost (按意思搜's index
 * costs the author to make again).
 */
export function cacheFolderNow(root, ...path) {
	let old = false;
	if (!existsSync(join(root, CACHE_FOLDER))) {
		try {
			old = lstatSync(join(root, OLD_CACHE_FOLDER)).isDirectory();
		} catch {
			old = false;
		}
	}
	return resolve(root, old ? OLD_CACHE_FOLDER : CACHE_FOLDER, ...path);
}

/**
 * The cache of `root` as it was called before (`.studio-cache/`) given its new name, before anything opens a file in
 * it: renamed, in place (the same disk). Already there under its new name, the new one is used and the old one left as
 * it is; neither there, nothing (each part makes its own when it first writes). Whether it was moved.
 */
export function moveOldCache(root) {
	const old = join(root, OLD_CACHE_FOLDER);
	const now = join(root, CACHE_FOLDER);
	if (existsSync(now)) return false;
	try {
		if (!lstatSync(old).isDirectory()) return false;
	} catch {
		return false;
	}
	try {
		renameSync(old, now);
		return true;
	} catch (error) {
		// Moved by another at the same moment (RetainNote.app, the server): the new one is there, which is all it is for.
		if (existsSync(now)) return false;
		throw error;
	}
}
