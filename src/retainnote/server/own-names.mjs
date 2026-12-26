import { existsSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';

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

export const SETTINGS_FILE = '.retainnote-settings.json';

/** The settings file in `root`. */
export const settingsFile = (root) => resolve(root, SETTINGS_FILE);

/** The cache folder of `root`, or a path in it. */
export const cacheFolder = (root, ...path) => resolve(root, CACHE_FOLDER, ...path);

/** System installations are read-only. Only the application's runtime state
 * moves to the per-user directory. Notebook caches stay with their notebook. */
export const codeCache = (root, ...path) => cacheFolder(ownEnv('RUNTIME_ROOT') ?? root, ...path);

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
