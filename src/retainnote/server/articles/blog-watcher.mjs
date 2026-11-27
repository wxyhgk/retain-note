import { constants, watch } from 'node:fs';
import { open } from 'node:fs/promises';
import { isAbsolute, relative, sep } from 'node:path';
import { ARTICLE_TEXT_FILES } from '../../disk-change.mjs';
import { contentRevision, watchWrites } from '../files/atomic-write.mjs';
import { currentWriteOrigin } from '../files/write-origin.mjs';
import { existingEntry } from '../files/safe-fs.mjs';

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
	#listeners = new Set();
	#pending = new Map();
	#timer = null;
	#unwatchWrites = null;
	#writes = new Map();
	#delivery = Promise.resolve();

	constructor(blogRoot, { delay = 120, watchImpl = watch } = {}) {
		this.blogRoot = blogRoot;
		this.delay = delay;
		this.watchImpl = watchImpl;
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
	}

	#start() {
		this.#watcher = this.watchImpl(this.blogRoot, { recursive: true }, (_type, filename) => this.#record(filename));
		this.#unwatchWrites = watchWrites((path, content) => {
			const location = relative(this.blogRoot, path);
			const parts = location.split(sep);
			if (isAbsolute(location) || parts.length !== 2 || parts[0] === '..' || !ARTICLE_TEXT_FILES.includes(parts[1])) return;
			const key = parts.join('/');
			this.#writes.delete(key);
			const writer = currentWriteOrigin();
			if (!writer) return;
			this.#writes.set(key, { writer, revision: contentRevision(content), size: Buffer.byteLength(content) });
			// The OS can omit events, so bound the unconfirmed entries.
			if (this.#writes.size > 1024) this.#writes.delete(this.#writes.keys().next().value);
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
		const watcher = this.#watcher;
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
		}).catch((error) => console.warn('[retainnote] disk changes:', error));
	}
}

/** `.DS_Store`, `.upload-…` and the like, and `index.md.<uuid>.tmp` from an atomic write. */
function isIgnored(segment) {
	return segment.startsWith('.') || segment.endsWith('.tmp');
}
