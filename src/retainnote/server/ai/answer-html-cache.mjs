import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { contentRevision } from '../files/atomic-write.mjs';

const MIB = 1024 * 1024;
const CACHE_FILE = /^[a-f0-9]{64}\.html$/u;
const TEMP_FILE = /^[a-f0-9]{64}\.html\.[a-f0-9-]{36}\.tmp$/u;

/** Private, disposable HTML. The caller supplies the versioned content key and sanitized HTML. */
export class AnswerHtmlCache {
	#memory = new Map();
	#memoryBytes = 0;
	#disk = null;
	#diskBytes = 0;
	#pending = Promise.resolve();

	constructor(directory, {
		memoryMaxBytes = 8 * MIB, memoryMaxEntries = 128,
		diskMaxBytes = 64 * MIB, diskMaxEntries = 1024, entryMaxBytes = MIB,
	} = {}) {
		this.directory = directory;
		this.memoryMaxBytes = memoryMaxBytes;
		this.memoryMaxEntries = memoryMaxEntries;
		this.diskMaxBytes = diskMaxBytes;
		this.diskMaxEntries = diskMaxEntries;
		this.entryMaxBytes = entryMaxBytes;
	}

	async get(key) {
		const name = `${contentRevision(key)}.html`;
		const memory = this.#fromMemory(name);
		if (memory !== null || !this.#usesDisk()) return memory;
		return this.#schedule(async () => {
			const memory = this.#fromMemory(name);
			if (memory !== null) return memory;
			await this.#loadDisk();
			if (!this.#disk.has(name)) return null;
			const path = join(this.directory, name);
			const html = await this.#read(path).catch(() => null);
			if (html === null) {
				await this.#removeDisk(name);
				return null;
			}
			this.#remember(name, html);
			this.#touchDisk(name);
			return html;
		});
	}

	async put(key, html) {
		const size = Buffer.byteLength(html);
		if (!size || size > this.entryMaxBytes) return;
		const name = `${contentRevision(key)}.html`;
		this.#remember(name, html);
		if (!this.#usesDisk() || size > this.diskMaxBytes) return;
		await this.#schedule(async () => {
			await this.#loadDisk();
			// If cleanup failed earlier, retry it before adding another file.
			await this.#trimDisk();
			const path = join(this.directory, name);
			const temporary = `${path}.${randomUUID()}.tmp`;
			try {
				await writeFile(temporary, html, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
				await rename(temporary, path);
			} catch (error) {
				await rm(temporary, { force: true }).catch(() => {});
				throw error;
			}
			this.#diskBytes += size - (this.#disk.get(name) ?? 0);
			this.#disk.delete(name);
			this.#disk.set(name, size);
			await this.#trimDisk();
		});
	}

	#usesDisk() {
		return this.directory && this.diskMaxBytes > 0 && this.diskMaxEntries > 0;
	}

	#schedule(run) {
		const result = this.#pending.then(run).catch(() => null);
		this.#pending = result.then(() => {});
		return result;
	}

	#fromMemory(name) {
		const entry = this.#memory.get(name);
		if (!entry) return null;
		this.#memory.delete(name);
		this.#memory.set(name, entry);
		this.#touchDisk(name);
		return entry.html;
	}

	#remember(name, html) {
		const size = html.length * 2;
		this.#memoryBytes -= this.#memory.get(name)?.size ?? 0;
		this.#memory.delete(name);
		if (size > this.memoryMaxBytes || this.memoryMaxEntries <= 0) return;
		this.#memory.set(name, { html, size });
		this.#memoryBytes += size;
		while (this.#memoryBytes > this.memoryMaxBytes || this.#memory.size > this.memoryMaxEntries) {
			const [old, entry] = this.#memory.entries().next().value;
			this.#memory.delete(old);
			this.#memoryBytes -= entry.size;
		}
	}

	#touchDisk(name) {
		const size = this.#disk?.get(name);
		if (size === undefined) return;
		this.#disk.delete(name);
		this.#disk.set(name, size);
	}

	async #loadDisk() {
		if (this.#disk) return;
		await mkdir(this.directory, { recursive: true, mode: 0o700 });
		const directory = await lstat(this.directory);
		if (!directory.isDirectory() || (directory.mode & 0o077)) throw new Error('Answer HTML cache directory must be private');
		const entries = [];
		for (const name of await readdir(this.directory)) {
			if (!CACHE_FILE.test(name) && !TEMP_FILE.test(name)) continue;
			const path = join(this.directory, name);
			const info = await lstat(path).catch(() => null);
			if (!info) continue;
			if (TEMP_FILE.test(name)) {
				if (Date.now() - info.mtimeMs > 60_000) await rm(path, { force: true }).catch(() => {});
				continue;
			}
			if (info.isFile() && info.nlink === 1 && info.size > 0 && info.size <= this.entryMaxBytes) entries.push({ name, size: info.size, modified: info.mtimeMs });
			else await rm(path, { force: true }).catch(() => {});
		}
		entries.sort((a, b) => a.modified - b.modified);
		this.#disk = new Map(entries.map(({ name, size }) => [name, size]));
		this.#diskBytes = entries.reduce((sum, entry) => sum + entry.size, 0);
		await this.#trimDisk();
	}

	async #read(path) {
		const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
		try {
			const info = await handle.stat();
			if (!info.isFile() || info.nlink !== 1 || (info.mode & 0o077) || !info.size || info.size > this.entryMaxBytes) return null;
			const bytes = Buffer.alloc(info.size);
			let offset = 0;
			while (offset < bytes.length) {
				const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
				if (!bytesRead) return null;
				offset += bytesRead;
			}
			const html = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
			const now = new Date();
			await handle.utimes(now, now).catch(() => {});
			return html;
		} finally {
			await handle.close();
		}
	}

	async #trimDisk() {
		while (this.#diskBytes > this.diskMaxBytes || this.#disk.size > this.diskMaxEntries) {
			await this.#removeDisk(this.#disk.keys().next().value);
		}
	}

	async #removeDisk(name) {
		await rm(join(this.directory, name), { force: true });
		this.#diskBytes -= this.#disk.get(name);
		this.#disk.delete(name);
	}
}
