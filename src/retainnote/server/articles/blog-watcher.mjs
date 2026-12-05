import { randomUUID } from 'node:crypto';
import { watch } from 'node:fs';
import { resolve, sep } from 'node:path';
import { watchWrites } from '../files/atomic-write.mjs';

const HISTORY_LIMIT = 128;

/**
 * Tells the RetainNote what changed in `blog/`, whoever changed it: an AI in
 * the terminal, Finder, another editor, the RetainNote itself. Changes are
 * gathered for `delay` ms and reported together, per article, as paths
 * relative to it (`''` for the article folder itself). Hidden files and
 * the temporary files of atomic writes and uploads are left out.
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

	constructor(blogRoot, { delay = 120, watchImpl = watch, historyLimit = HISTORY_LIMIT } = {}) {
		this.blogRoot = blogRoot;
		this.delay = delay;
		this.watchImpl = watchImpl;
		this.historyLimit = historyLimit;
	}

	/** Calls `listener` with `[{ slug, paths }]` after changes; returns the function that stops it. */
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
		clearTimeout(this.#timer);
		this.#timer = null;
		this.#pending.clear();
		this.#epoch = randomUUID();
		this.#sequence = 0;
		this.#history = [];
	}

	#start() {
		this.#watcher = this.watchImpl(this.blogRoot, { recursive: true }, (_type, filename) => this.#record(filename));
		// In-process saves arrive immediately and coalesce with any filesystem notification for the same path.
		const prefix = resolve(this.blogRoot) + sep;
		this.#unwatchWrites = watchWrites((path) => {
			if (path.startsWith(prefix)) this.#record(path.slice(prefix.length));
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
		const changes = [...this.#pending].map(([slug, paths]) => ({ slug, paths: [...paths].sort() }));
		this.#pending.clear();
		if (!changes.length) return;
		this.#sequence += 1;
		this.#history.push(changes);
		if (this.#history.length > this.historyLimit) this.#history.shift();
		for (const listener of this.#listeners) listener(changes);
	}
}

/** `.DS_Store`, `.upload-…` and the like, and `index.md.<uuid>.tmp` from an atomic write. */
function isIgnored(segment) {
	return segment.startsWith('.') || segment.endsWith('.tmp');
}
