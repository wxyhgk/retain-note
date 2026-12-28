import { createHash, randomUUID } from 'node:crypto';
import { open, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export function contentRevision(content) {
	return createHash('sha256').update(content).digest('hex');
}

/** Who is told of each text this process writes (disk-backups.mjs: the RetainNote's own writes are not changes from outside). */
const writeListeners = new Set();

/** Calls `listener(path, content)` as each text written with `atomicWriteText` takes its place (before the watcher tells of it); returns the function that stops it. */
export function watchWrites(listener) {
	writeListeners.add(listener);
	return () => writeListeners.delete(listener);
}

/** A text this process wrote another way (a page made, its file written once, `wx`): told as `atomicWriteText` tells its own. */
export function toldWritten(path, content) {
	for (const listener of writeListeners) listener(path, content);
}

/** Who is told of each file this process puts in a page's folder another way (an upload, a copy, a move: disk-backups.mjs, 待看). */
const madeListeners = new Set();

/** Calls `listener(path)` as each file this process puts in place is told (`toldMade`); returns the function that stops it. */
export function watchMade(listener) {
	madeListeners.add(listener);
	return () => madeListeners.delete(listener);
}

/** A file (or a folder of them) this process just put at `path`, not as text: not something changed outside it. */
export function toldMade(path) {
	for (const listener of madeListeners) listener(path);
}

/** Some file systems (network ones, mostly) cannot say when a file is on the disk: written there as well as they can. */
const cannotSync = (error) => ['EINVAL', 'ENOSYS', 'ENOTSUP', 'EOPNOTSUPP', 'EPERM'].includes(error?.code);

async function sync(handle) {
	try {
		await handle.sync();
	} catch (error) {
		if (!cannotSync(error)) throw error;
	}
}

/** The file at `path`, written another way (a copy), on the disk before what counts on it is. */
export async function syncFile(path) {
	const handle = await open(path, 'r+');
	try {
		await sync(handle);
	} finally {
		await handle.close();
	}
}

/** What was made, renamed or deleted in `folder`, on the disk too, where that can be asked (not on Windows). Never throws: it is done already. */
export async function syncFolder(folder) {
	if (process.platform === 'win32') return;
	const handle = await open(folder, 'r').catch(() => null);
	await handle?.sync().catch(() => {});
	await handle?.close().catch(() => {});
}

/**
 * Puts `content` at `targetPath`, whole or not at all.
 * `durable`: on the disk before it takes the old one's place, so a power cut leaves the one or the other, not an
 * empty file. `before`: asked last, right before that; what it throws leaves the old one as it is.
 * @param {string} targetPath
 * @param {string | Uint8Array} content
 * @param {{ durable?: boolean, before?: (() => unknown) | null }} [options]
 */
export async function atomicWriteText(targetPath, content, { durable = false, before = null } = {}) {
	const temporaryPath = `${targetPath}.${randomUUID()}.tmp`;
	try {
		if (durable) {
			const handle = await open(temporaryPath, 'wx');
			try {
				await handle.writeFile(content, 'utf8');
				await sync(handle);
			} finally {
				await handle.close();
			}
		} else await writeFile(temporaryPath, content, 'utf8');
		await before?.();
		// On Windows a reader may briefly deny delete sharing. Retry only the
		// atomic replacement of this same complete file, never remove the target.
		for (let attempt = 0; ; attempt++) {
			try {
				await rename(temporaryPath, targetPath);
				break;
			} catch (error) {
				if (process.platform !== 'win32' || attempt >= 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(error?.code)) throw error;
				await delay(10 * 2 ** attempt);
			}
		}
		for (const listener of writeListeners) listener(targetPath, content);
		// That it took its place, on the disk too.
		if (durable) await syncFolder(dirname(targetPath));
	} catch (error) {
		await rm(temporaryPath, { force: true }).catch(() => {});
		throw error;
	}
}
