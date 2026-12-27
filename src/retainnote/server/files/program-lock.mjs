import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { hostname, uptime } from 'node:os';
import { dirname, join } from 'node:path';
import { threadId } from 'node:worker_threads';

/**
 * A lock several programs share (the server, the AI's process, the `retainnote` command, an MCP server): a file made
 * only if there is none (`wx`), saying who holds it, taken away when they are done.
 *
 * One left by a program that is gone is taken away, and only then: a holder still running is never robbed, however
 * long it takes. Taking it away is itself something only one program does (`takeAway`): two that both saw the same
 * dead lock would otherwise have the second one delete the lock the first had just made.
 */

/** While held, the file's time is set again this often: a sign of life where the process cannot be looked up. */
const BEAT = 5_000;
/** No sign of life for this long, and none while we waited: its holder is gone (its pid another program's by now, or another computer's). */
const SILENT = 10 * 60_000;
/** A lock being made is empty for an instant; one empty for longer was left by a program that ended right then. */
const EMPTY = 10_000;

/** What this process holds and waits for, shared by every copy of this module in it (a hot update loads another). */
const ours = globalThis[Symbol.for('retainnote.program-locks')] ??= { id: randomUUID(), held: new Set(), queues: new Map() };

const pause = (ms) => new Promise((done) => setTimeout(done, ms));
/** On Windows a file another program is just opening or deleting refuses for a moment. */
const momentary = (error) => process.platform === 'win32' && ['EPERM', 'EACCES', 'EBUSY'].includes(error?.code);

function running(pid) {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return error?.code === 'EPERM';
	}
}

/** The lock at `path`: its text (which tells it from any other), when it last gave a sign of life; null when there is none. */
async function look(path) {
	try {
		const [text, info] = await Promise.all([readFile(path, 'utf8'), stat(path)]);
		return { text, beat: info.mtimeMs };
	} catch (error) {
		if (error?.code === 'ENOENT') return null;
		throw error;
	}
}

/** Whether the holder of `lock` is certainly gone. `quiet`: it gave no sign of life all the while we waited. */
function dead({ text, beat }, quiet) {
	const age = Date.now() - beat;
	let holder = null;
	try {
		holder = JSON.parse(text);
	} catch {
		// Being written this moment, or cut off while it was.
	}
	if (!holder) return age > EMPTY;
	if (holder.host === hostname()) {
		if (!Number.isInteger(holder.pid) || holder.pid < 1 || !running(holder.pid)) return true;
		if (holder.pid === process.pid && holder.thread === threadId) {
			// This very process: a lock it does not hold is one it could not take away, or an earlier process's of the same number.
			return holder.process !== ours.id || !ours.held.has(holder.token);
		}
		// From before the computer last started: the number is another program's by now (the clock may be a little off).
		if (beat < Date.now() - uptime() * 1000 - 60_000) return true;
	}
	return quiet && age > SILENT;
}

/** Makes the lock at `path`; its text, or null when there is one already. */
async function make(path) {
	const token = randomUUID();
	const text = JSON.stringify({ pid: process.pid, thread: threadId, host: hostname(), process: ours.id, token });
	let handle;
	try {
		handle = await open(path, 'wx', 0o600);
	} catch (error) {
		if (error?.code === 'EEXIST' || momentary(error)) return null;
		throw error;
	}
	ours.held.add(token);
	try {
		await handle.writeFile(text);
	} catch (error) {
		await handle.close().catch(() => {});
		await rm(path, { force: true }).catch(() => {});
		ours.held.delete(token);
		throw error;
	}
	await handle.close();
	return { text, token };
}

async function remove(path, { text, token }) {
	try {
		// Only this one: held to be gone (SILENT) while it was not, another's may be there by now.
		if ((await look(path))?.text === text) await rm(path, { force: true, maxRetries: 5, retryDelay: 20 });
	} catch (error) {
		// What it was held for is done: said, not thrown. This process takes it away next time (it no longer holds it).
		console.warn(`[retainnote] 没能删掉锁 ${path}：${error?.message ?? error}`); // i18n-ignore: developer log
	} finally {
		ours.held.delete(token);
	}
}

/**
 * Takes away the dead lock whose text is `text`. Its own lock is held meanwhile, named after the dead one's token, so
 * between reading that it is still that one and deleting it nobody else can delete it and make another.
 */
async function takeAway(path, text, quiet) {
	const guard = `${path}.${tokenOf(text)}`;
	const own = await make(guard);
	if (!own) {
		// Another program is at it; or it ended halfway, then its guard is a dead lock like any other.
		const other = await look(guard);
		if (other && dead(other, quiet)) await takeAway(guard, other.text, quiet);
		return;
	}
	try {
		if ((await look(path))?.text === text) await rm(path, { force: true, maxRetries: 5, retryDelay: 20 });
	} finally {
		await remove(guard, own);
	}
}

function tokenOf(text) {
	try {
		const { token } = JSON.parse(text);
		if (/^[\da-f-]{36}$/u.test(token)) return token.slice(0, 8);
	} catch {
		// Below.
	}
	return 'cut';
}

/** Another program has held the lock all the while we waited. */
export class ProgramLockBusyError extends Error {
	constructor(path) {
		super(`Lock held by another program: ${path}`);
		this.name = 'ProgramLockBusyError';
	}
}

async function acquire(path, wait) {
	const until = Date.now() + wait;
	let first = null;
	for (let delay = 2; ; delay = Math.min(delay * 2, 50)) {
		let made;
		try {
			made = await make(path);
		} catch (error) {
			if (error?.code !== 'ENOENT') throw error;
			await mkdir(dirname(path), { recursive: true });
			// Never in git, whatever the .gitignore above it says.
			await writeFile(join(dirname(path), '.gitignore'), '*\n', { flag: 'wx' }).catch(() => {});
			continue;
		}
		if (made) return made;
		const over = Date.now() > until;
		let there = null;
		try {
			there = await look(path);
		} catch (error) {
			if (!momentary(error)) throw error;
		}
		if (there) {
			if (first?.text !== there.text) first = there;
			const quiet = over && first.beat === there.beat;
			if (dead(there, quiet)) {
				await takeAway(path, there.text, quiet);
				// Still there (another program is taking it away, or it cannot be): waited for as any other.
				if (!over) {
					await pause(1);
					continue;
				}
				const again = await make(path);
				if (again) return again;
			}
		}
		if (over) throw new ProgramLockBusyError(path);
		// Not in step with the others waiting.
		await pause(delay / 2 + Math.random() * delay);
	}
}

/**
 * Runs `task` while holding the lock at `path`; within this process, after those that asked before. Waits for this
 * process's own as long as they take, for another program's `wait` ms, then throws `ProgramLockBusyError`.
 * Not re-entrant: a task that asks for the lock it holds waits forever.
 * @template T
 * @param {string} path
 * @param {() => T | Promise<T>} task
 * @param {{ wait?: number }} [options]
 * @returns {Promise<T>}
 */
export function withProgramLock(path, task, { wait = 5_000 } = {}) {
	const run = (ours.queues.get(path) ?? Promise.resolve()).then(async () => {
		const own = await acquire(path, wait);
		const beating = setInterval(() => {
			const now = new Date();
			void utimes(path, now, now).catch(() => {});
		}, BEAT);
		beating.unref?.();
		try {
			return await task();
		} finally {
			clearInterval(beating);
			await remove(path, own);
		}
	});
	const done = run.then(() => {}, () => {});
	ours.queues.set(path, done);
	void done.then(() => {
		if (ours.queues.get(path) === done) ours.queues.delete(path);
	});
	return run;
}
