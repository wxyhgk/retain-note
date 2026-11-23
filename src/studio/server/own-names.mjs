import { existsSync, lstatSync, renameSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * The names RetainNote gives its own things outside its code, as they were before it was called RetainNote (the
 * Studio, till 2026-11-23) still understood: the author's notes, skills and scripts say the old ones, and a server or
 * Mac app of before may still be running.
 *
 * - Its environment variables: `RETAINNOTE_<name>`, else `STUDIO_<name>` (`ownEnv`). Those it gives the programs it
 *   runs for an AI are given by both names.
 * - Its cache, out of git: `.retainnote-cache/` of the code and of the notes (was `.studio-cache/`, moved there by
 *   `moveOldCache` as the server starts). RetainNote.app (tools/studio-app) knows a version of the code that has one
 *   by this file.
 */

/** RetainNote's own environment variable `name` (`NOTES_DIR`…): `RETAINNOTE_NOTES_DIR`, else `STUDIO_NOTES_DIR`. */
export function ownEnv(name, env = process.env) {
	const value = env[`RETAINNOTE_${name}`];
	return value !== undefined && value !== '' ? value : env[`STUDIO_${name}`];
}

/** Both names of each of `values` (`{ NOTES_DIR: … }`): for a program RetainNote runs, whichever name it knows. */
export function bothEnv(values) {
	return Object.fromEntries(Object.entries(values).flatMap(([name, value]) => [[`RETAINNOTE_${name}`, value], [`STUDIO_${name}`, value]]));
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
