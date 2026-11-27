import { existsSync, lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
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

/** Legacy names are used only by one-time migrations. */
export const LEGACY_CACHE_FOLDER = '.studio-cache';
export const SETTINGS_FILE = '.retainnote-settings.json';
export const LEGACY_SETTINGS_FILE = '.studio-settings.json';

function mergeSettings(legacy, current) {
	if (!legacy || !current || typeof legacy !== 'object' || typeof current !== 'object' || Array.isArray(legacy) || Array.isArray(current)) return current;
	const merged = { ...legacy };
	for (const [key, value] of Object.entries(current)) {
		const previous = legacy[key];
		merged[key] = previous && value && typeof previous === 'object' && typeof value === 'object' && !Array.isArray(previous) && !Array.isArray(value)
			? mergeSettings(previous, value)
			: value;
	}
	return merged;
}

/** The settings file in `root`, migrating the previous filename once and preserving values present only there. */
export function settingsFile(root) {
	const current = resolve(root, SETTINGS_FILE);
	const legacy = resolve(root, LEGACY_SETTINGS_FILE);
	if (!existsSync(legacy)) return current;
	if (!existsSync(current)) {
		renameSync(legacy, current);
		return current;
	}
	try {
		const previous = JSON.parse(readFileSync(legacy, 'utf8'));
		const existing = JSON.parse(readFileSync(current, 'utf8'));
		if (!previous || typeof previous !== 'object' || Array.isArray(previous) || !existing || typeof existing !== 'object' || Array.isArray(existing)) return current;
		const temporary = `${current}.${randomUUID()}.tmp`;
		try {
			writeFileSync(temporary, `${JSON.stringify(mergeSettings(previous, existing), null, '\t')}\n`, { mode: 0o600 });
			renameSync(temporary, current);
			rmSync(legacy);
		} catch (error) {
			rmSync(temporary, { force: true });
			throw error;
		}
	} catch {
		// A malformed legacy file stays available for recovery; the current file remains authoritative.
	}
	return current;
}

/** Moves a legacy directory into its RetainNote-named location when the new location is not present. */
export function moveLegacyDirectory(legacy, current) {
	if (existsSync(current) || !existsSync(legacy)) return false;
	try {
		renameSync(legacy, current);
		return true;
	} catch (error) {
		if (existsSync(current)) return false;
		throw error;
	}
}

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
			old = lstatSync(join(root, LEGACY_CACHE_FOLDER)).isDirectory();
		} catch {
			old = false;
		}
	}
	return resolve(root, old ? LEGACY_CACHE_FOLDER : CACHE_FOLDER, ...path);
}

/**
 * The cache of `root` as it was called before (`.studio-cache/`) given its new name, before anything opens a file in
 * it: renamed, in place (the same disk). Already there under its new name, the new one is used and the old one left as
 * it is; neither there, nothing (each part makes its own when it first writes). Whether it was moved.
 */
export function moveOldCache(root) {
	const old = join(root, LEGACY_CACHE_FOLDER);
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
