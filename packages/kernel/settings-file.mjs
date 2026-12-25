import { randomUUID } from 'node:crypto';
import { link, mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { t } from '@blog/i18n/index.mjs';

/**
 * The RetainNote's settings file (.retainnote-settings.json, out of git): each part of
 * the RetainNote keeps its own key in it (the drive's folder, the AI's key, the
 * compute machines, the plugins turned off, the agents). Changed one change at
 * a time (a queue per file), each change a whole new file put in place of the
 * old (never a half-written one to read), readable by the author alone (it
 * holds keys). A file that is there but cannot be read is not written over:
 * that would forget every other part's settings.
 *
 * More than one program changes it (the server, the `retainnote` command, and once
 * the AI has a process of its own, that one: docs/plans/agent-process.md), so the
 * queue alone is not enough: each change also holds `<file>.lock` while it reads
 * and writes, made only if there is none (`wx`). One left by a program that is gone
 * (its pid not running) or older than STALE_LOCK is taken away.
 */

const queues = new Map();

/** A change takes milliseconds: a lock older than this was left behind. */
export const STALE_LOCK = 30_000;
/** How long a change waits for another program's before it gives up. */
const LOCK_WAIT = 10_000;

/** A Windows reader can briefly block replacement. Keep the lock and the
 * same completed file while retrying. Never remove the destination or run
 * the settings change twice. @param {string} temporary @param {string} file */
async function replaceSettings(temporary, file) {
	for (let delay = 10; ; delay *= 2) {
		try {
			await rename(temporary, file);
			return;
		} catch (error) {
			if (process.platform !== 'win32' || delay > 160 || !['EPERM', 'EBUSY', 'EACCES'].includes(error?.code)) throw error;
			await new Promise(resolve => setTimeout(resolve, delay));
		}
	}
}

export class SettingsFileError extends Error {
	constructor(message) {
		super(message);
		this.name = 'SettingsFileError';
		this.statusCode = 500;
	}
}

/**
 * What the file holds; `{}` when there is no file. A file that cannot be read
 * is `{}` too, unless `strict` (then it throws).
 */
export async function readSettings(file, { strict = false } = {}) {
	let text;
	try {
		text = await readFile(file, 'utf8');
	} catch (error) {
		if (error?.code === 'ENOENT') return {};
		if (strict) throw error;
		return {};
	}
	try {
		const settings = JSON.parse(text);
		if (settings && typeof settings === 'object' && !Array.isArray(settings)) return settings;
	} catch {
		// Below.
	}
	if (strict) throw new SettingsFileError(t('设置文件 {file} 不是有效的 JSON，没有改动它；修好或删掉它再试', { file }));
	return {};
}

/**
 * Changes the settings: `change` is given what the file holds now and returns
 * (or changes in place) what it is to hold. Changes to one file wait for one
 * another. Resolves with what was written.
 * @param {string} file
 * @param {(settings: Record<string, unknown>) => Record<string, unknown> | void | Promise<Record<string, unknown> | void>} change
 */
export function updateSettings(file, change) {
	const before = queues.get(file) ?? Promise.resolve();
	const done = before.catch(() => {}).then(async () => {
		await mkdir(dirname(file), { recursive: true });
		const unlock = await lock(`${file}.lock`);
		try {
			const settings = await readSettings(file, { strict: true });
			const next = (await change(settings)) ?? settings;
			const temporary = `${file}.${randomUUID()}.tmp`;
			try {
				await writeFile(temporary, `${JSON.stringify(next, null, '\t')}\n`, { mode: 0o600 });
				await replaceSettings(temporary, file);
			} catch (error) {
				await rm(temporary, { force: true }).catch(() => {});
				throw error;
			}
			return next;
		} finally {
			await unlock();
		}
	});
	queues.set(file, done);
	// The queue forgets a file once nothing waits on it.
	void done.finally(() => queues.get(file) === done && queues.delete(file)).catch(() => {});
	return done;
}

/** Whether the program `pid` still runs (one of another user's counts as running). */
function running(pid) {
	if (!Number.isInteger(pid) || pid <= 0) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return error?.code === 'EPERM';
	}
}

/**
 * The lock at `path`, if it was left behind (by a program gone, or long ago): what tells it from one made after
 * (its inode). Null when it is not, or not there.
 */
async function leftBehind(path) {
	try {
		const [text, info] = await Promise.all([readFile(path, 'utf8'), stat(path)]);
		const old = Date.now() - info.mtimeMs > STALE_LOCK;
		// Being written this moment (made, its pid not in it yet): not left behind, unless long ago.
		if (!text) return old ? info.ino : null;
		return old || !running(Number.parseInt(text, 10)) ? info.ino : null;
	} catch (error) {
		if (error?.code === 'ENOENT') return null;
		throw error;
	}
}

/**
 * Takes away the lock left behind at `path` (its inode `ino`), and not another's made meanwhile: moved aside first
 * (only one program moves it), and one moved that was not it put back.
 */
async function takeAway(path, ino) {
	const aside = `${path}.${randomUUID()}.stale`;
	try {
		await rename(path, aside);
	} catch (error) {
		if (error?.code === 'ENOENT') return;
		throw error;
	}
	if ((await stat(aside)).ino !== ino) await link(aside, path).catch(() => {});
	await rm(aside, { force: true });
}

/**
 * Holds the lock at `path` till the returned function is called: made if there is none, else waited for (another
 * program changing the settings), and taken away if it was left behind.
 * @param {string} path
 * @returns {Promise<() => Promise<void>>}
 */
async function lock(path) {
	const until = Date.now() + LOCK_WAIT;
	const own = `${process.pid} ${randomUUID()}\n`;
	for (let wait = 5; ; wait = Math.min(wait * 2, 100)) {
		try {
			const handle = await open(path, 'wx', 0o600);
			try {
				await handle.writeFile(own);
			} finally {
				await handle.close();
			}
			// Taken away only while it is still this one (not one another program made after taking this away as old).
			return async () => {
				if ((await readFile(path, 'utf8').catch(() => null)) === own) await rm(path, { force: true });
			};
		} catch (error) {
			if (error?.code !== 'EEXIST') throw error;
		}
		const ino = await leftBehind(path);
		if (ino !== null) {
			await takeAway(path, ino);
			continue;
		}
		if (Date.now() > until) throw new SettingsFileError(t('设置文件 {file} 正被另一个程序改着，等了 {seconds} 秒还没改完；如果没有别的 RetainNote 在运行，删掉 {lock} 再试', { file: path.slice(0, -'.lock'.length), seconds: LOCK_WAIT / 1000, lock: path }));
		await new Promise((resolve) => setTimeout(resolve, wait));
	}
}
