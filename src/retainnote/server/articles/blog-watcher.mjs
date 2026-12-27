import { randomUUID } from 'node:crypto';
import { constants, watch } from 'node:fs';
import { open } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { ARTICLE_TEXT_FILES } from '../../disk-change.mjs';
import { contentRevision, watchWrites } from '../files/atomic-write.mjs';
import { currentWriteOrigin } from '../files/write-origin.mjs';
import { existingEntry } from '../files/safe-fs.mjs';

const HISTORY_LIMIT = 128;

/**
 * Tells the RetainNote what changed in `blog/`, whoever changed it: an AI in
 * the terminal, Finder, another editor, the RetainNote itself. Changes are
 * gathered for `delay` ms and reported together, per article, as paths
 * relative to it (`''` for the article folder itself). Hidden files and
 * the temporary files of atomic writes and uploads are left out.
 *
 * An article's text file written by the page itself carries the writer that
 * wrote it, once its bytes on disk are checked to be that write's: the page
 * knows its own changes from someone else's.
 *
 * One recursive watch serves every listener; it runs only while someone listens.
 */
export class BlogWatcher {
	#watcher = null;
	#unwatchWrites = null;
	#listeners = new Set();
	#pending = new Map();
	#timer = null;
	#epoch = randomUUID();
	#sequence = 0;
	#history = [];
	#writes = new Map();
	#delivery = Promise.resolve();
	#delivering = 0;

	constructor(blogRoot, { delay = 120, watchImpl = watch, historyLimit = HISTORY_LIMIT } = {}) {
		this.blogRoot = blogRoot;
		this.delay = delay;
		this.watchImpl = watchImpl;
		this.historyLimit = historyLimit;
	}

	// Access private slots in the generation that owns their class brand.
	handoff() {
		// A path batch must reach its listeners before the old watch closes.
		if (this.#pending.size || this.#delivering) {
			throw Object.assign(new Error('Delivering disk changes'), { code: 'UPDATE_BUSY' });
		}
		return { listeners: this.#listeners, epoch: this.#epoch, sequence: this.#sequence, history: this.#history, writes: this.#writes };
	}

	adopt(previous) {
		if (!previous) return;
		const state = previous.handoff();
		this.#listeners = state.listeners;
		this.#epoch = state.epoch;
		this.#sequence = state.sequence;
		this.#history = state.history;
		this.#writes = new Map(state.writes);
	}

	/** @param {(changes: import('../../disk-change.mjs').DiskChange[]) => void} listener */
	subscribe(listener) {
		this.#listeners.add(listener);
		if (!this.#watcher) this.#start();
		return () => {
			this.#listeners.delete(listener);
			if (!this.#listeners.size) this.close();
		};
	}

	get cursor() {
		return `${this.#epoch}:${this.#sequence}`;
	}

	/** Returns the paths changed since a cursor, or null when they are no longer known. */
	changesSince(cursor) {
		const prefix = `${this.#epoch}:`;
		if (typeof cursor !== 'string' || !cursor.startsWith(prefix)) return null;
		const sequence = cursor.slice(prefix.length);
		const since = Number(sequence);
		const missed = this.#sequence - since;
		if (!/^\d+$/u.test(sequence) || !Number.isSafeInteger(since) || missed < 0 || missed > this.#history.length) return null;
		if (!missed) return [];
		const pathsBySlug = new Map();
		for (const batch of this.#history.slice(-missed)) {
			for (const { slug, paths } of batch) {
				if (!pathsBySlug.has(slug)) pathsBySlug.set(slug, new Set());
				for (const path of paths) pathsBySlug.get(slug).add(path);
			}
		}
		return [...pathsBySlug].map(([slug, paths]) => ({ slug, paths: [...paths].sort() }));
	}

	close() {
		this.#watcher?.close();
		this.#watcher = null;
		this.#unwatchWrites?.();
		this.#unwatchWrites = null;
		this.#writes.clear();
		this.#delivery = Promise.resolve();
		clearTimeout(this.#timer);
		this.#timer = null;
		this.#pending.clear();
		this.#epoch = randomUUID();
		this.#sequence = 0;
		this.#history = [];
	}

	#start() {
		this.#watcher = this.watchImpl(this.blogRoot, { recursive: true }, (_type, filename) => this.#record(filename));
		// In-process saves arrive immediately and coalesce with any filesystem notification for the same path; the
		// text files among them remember which writer wrote the bytes seen here, to check against the disk.
		const prefix = resolve(this.blogRoot) + sep;
		this.#unwatchWrites = watchWrites((path, content) => {
			if (!path.startsWith(prefix)) return;
			const location = path.slice(prefix.length);
			const parts = location.split(sep);
			if (parts.length === 2 && parts[0] !== '..' && ARTICLE_TEXT_FILES.includes(parts[1])) {
				const key = parts.join('/');
				this.#writes.delete(key);
				const writer = currentWriteOrigin();
				if (writer) {
					this.#writes.set(key, { writer, revision: contentRevision(content), size: Buffer.byteLength(content) });
					// The OS can omit events, so bound the unconfirmed entries.
					if (this.#writes.size > 1024) this.#writes.delete(this.#writes.keys().next().value);
				}
			}
			this.#record(location);
		});
		// Watching does not keep the server's process going on its own (a test's, one stopping).
		this.#watcher.unref?.();
		this.#watcher.on?.('error', () => {
			// The folder went away or the system ran out of watches; the next listener starts over.
			this.close();
		});
	}

	#record(filename) {
		if (!filename) return;
		const segments = String(filename).split(sep).join('/').split('/').filter(Boolean);
		if (!segments.length || segments.some(isIgnored)) return;
		const [slug, ...rest] = segments;
		if (!this.#pending.has(slug)) this.#pending.set(slug, new Set());
		this.#pending.get(slug).add(rest.join('/'));
		clearTimeout(this.#timer);
		this.#timer = setTimeout(() => this.#flush(), this.delay);
		this.#timer.unref?.();
	}

	#flush() {
		this.#timer = null;
		const changes = [...this.#pending].map(([slug, paths]) => {
			const ordered = [...paths].sort();
			const writes = ordered.flatMap((path) => {
				const key = `${slug}/${path}`;
				const write = this.#writes.get(key);
				if (!write) return [];
				this.#writes.delete(key);
				return [{ path, ...write }];
			});
			return { slug, paths: ordered, writes };
		});
		this.#pending.clear();
		if (!changes.length) return;
		this.#sequence += 1;
		this.#history.push(changes.map(({ slug, paths }) => ({ slug, paths })));
		if (this.#history.length > this.historyLimit) this.#history.shift();
		const watcher = this.#watcher;
		this.#delivering++;
		this.#delivery = this.#delivery.then(async () => {
			if (this.#watcher !== watcher) return;
			const batch = await Promise.all(changes.map(async ({ slug, paths, writes }) => {
				const writers = {};
				await Promise.all(writes.map(async ({ path, writer, revision, size }) => {
					// An external write can replace the browser's bytes before the watcher delivers the batch.
					const file = await existingEntry(this.blogRoot, [slug, path]).then(
						(target) => open(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK),
					).catch(() => null);
					if (!file) return;
					try {
						const info = await file.stat();
						if (info.isFile() && info.size === size && contentRevision(await file.readFile()) === revision) writers[path] = writer;
					} catch {
						// If the file cannot be verified, its change still gets delivered.
					} finally {
						await file.close().catch(() => {});
					}
				}));
				return Object.keys(writers).length ? { slug, paths, writers } : { slug, paths };
			}));
			if (this.#watcher === watcher) for (const listener of this.#listeners) listener(batch);
		}).catch((error) => console.warn('[retainnote] disk changes:', error)).finally(() => this.#delivering--);
	}
}

/** `.DS_Store`, `.upload-…` and the like, and `index.md.<uuid>.tmp` from an atomic write. */
function isIgnored(segment) {
	return segment.startsWith('.') || segment.endsWith('.tmp');
}
