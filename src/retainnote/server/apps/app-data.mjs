import { constants } from 'node:fs';
import { lstat, mkdir, open, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

import { t } from '@blog/i18n/index.mjs';
import { refuse } from '../refusal.mjs';
import { contentRevision } from '../files/atomic-write.mjs';

const MAX_JSON = 1024 * 1024;
export const MAX_APP_FILE = 16 * 1024 * 1024;

async function checkDirectory(path, create) {
	if (create) {
		await mkdir(path, { mode: 0o700 }).catch((error) => {
			if (error.code !== 'EEXIST') throw error;
		});
	}
	const stat = await lstat(path).catch((error) => {
		if (error.code === 'ENOENT') return null;
		throw error;
	});
	if (!stat) return false;
	if (!stat.isDirectory()) throw refuse(400, t('小程序数据目录无效'));
	return true;
}

async function readBytes(path, maxSize) {
	const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch((error) => {
		if (error.code === 'ENOENT') return null;
		if (error.code === 'ELOOP') throw refuse(400, t('小程序数据文件无效'));
		throw error;
	});
	if (!handle) return null;
	try {
		const stat = await handle.stat();
		if (!stat.isFile() || stat.nlink !== 1) throw refuse(400, t('小程序数据文件无效'));
		if (stat.size > maxSize) throw refuse(413, t('小程序数据文件过大'));
		// Read at most one byte past the observed size, even if an external writer grows the file.
		const bytes = Buffer.alloc(stat.size + 1);
		let size = 0;
		while (size < bytes.length) {
			const { bytesRead } = await handle.read(bytes, size, bytes.length - size, size);
			if (!bytesRead) break;
			size += bytesRead;
		}
		if (size !== stat.size) throw Object.assign(refuse(409, t('小程序数据已修改，请重新读取')), { code: 'changed' });
		return bytes.subarray(0, size);
	} finally {
		await handle.close();
	}
}

/** Host-owned data, separate from executable source and code checkpoints. */
export class AppData {
	#writes = new Map();

	constructor(root) {
		this.root = root;
	}

	// Access private slots in the generation that owns their class brand.
	handoff() {
		return { writes: this.#writes };
	}

	adopt(previous) {
		if (!previous) return;
		const state = previous.handoff();
		this.#writes = state.writes;
	}

	async #path(id, name, create) {
		if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,47}$/u.test(id)
			|| typeof name !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u.test(name)) {
			throw refuse(400, t('小程序数据文件名无效'));
		}
		const folder = join(this.root, id);
		if (!await checkDirectory(this.root, create) || !await checkDirectory(folder, create)) return null;
		return join(folder, name);
	}

	async #read(id, name, maxSize) {
		const path = await this.#path(id, name, false);
		if (!path) return null;
		const bytes = await readBytes(path, maxSize);
		return bytes === null ? null : { bytes, revision: contentRevision(bytes) };
	}

	async readJson(id, name) {
		const found = await this.#read(id, name, MAX_JSON);
		if (!found) return null;
		try {
			return { value: JSON.parse(found.bytes.toString('utf8')), revision: found.revision };
		} catch {
			throw refuse(422, t('小程序数据不是有效的 JSON'));
		}
	}

	async list(id) {
		if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,47}$/u.test(id)) throw refuse(400, t('小程序数据文件名无效'));
		const folder = join(this.root, id);
		if (!await checkDirectory(this.root, false) || !await checkDirectory(folder, false)) return [];
		const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
		const files = [];
		for (const entry of entries) {
			if (!entry.isFile() || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u.test(entry.name)) continue;
			const info = await lstat(join(folder, entry.name)).catch(() => null);
			if (!info?.isFile() || info.nlink !== 1) continue;
			files.push({ name: entry.name, size: info.size, kind: entry.name.endsWith('.json') ? 'json' : 'file' });
		}
		return files.sort((a, b) => a.name.localeCompare(b.name));
	}

	readFile(id, name) {
		return this.#read(id, name, MAX_APP_FILE);
	}

	writeJson(id, name, value, expectedRevision) {
		let json;
		try {
			json = JSON.stringify(value);
		} catch {
			throw refuse(400, t('小程序数据不是有效的 JSON'));
		}
		if (json === undefined) throw refuse(400, t('小程序数据不是有效的 JSON'));
		return this.#write(id, name, Buffer.from(json), expectedRevision, MAX_JSON);
	}

	writeFile(id, name, bytes, expectedRevision) {
		if (!(bytes instanceof Uint8Array)) throw refuse(400, t('小程序数据必须是二进制文件'));
		return this.#write(id, name, bytes, expectedRevision, MAX_APP_FILE);
	}

	async #write(id, name, bytes, expectedRevision, maxSize) {
		if (bytes.byteLength > maxSize) throw refuse(413, t('小程序数据文件过大'));
		if (expectedRevision !== null && (typeof expectedRevision !== 'string' || !/^[0-9a-f]{64}$/u.test(expectedRevision))) {
			throw refuse(400, t('要指定小程序数据的版本'));
		}
		const content = Buffer.from(bytes);
		const path = await this.#path(id, name, true);
		// Compare and replace under one queue for windows that write the same file.
		// Case variants can address the same file on macOS and Windows.
		const key = path.toLowerCase();
		const previous = this.#writes.get(key) ?? Promise.resolve();
		const write = previous.catch(() => {}).then(async () => {
			const current = await readBytes(path, MAX_APP_FILE);
			const revision = contentRevision(content);
			if ((current === null ? null : contentRevision(current)) !== expectedRevision) {
				throw Object.assign(refuse(409, t('小程序数据已修改，请重新读取')), { code: 'changed' });
			}
			const temporary = join(this.root, id, `.${randomUUID()}.tmp`);
			try {
				await writeFile(temporary, content, { flag: 'wx', mode: 0o600 });
				await rename(temporary, path);
			} finally {
				await rm(temporary, { force: true }).catch(() => {});
			}
			return { revision };
		});
		this.#writes.set(key, write);
		try {
			return await write;
		} finally {
			if (this.#writes.get(key) === write) this.#writes.delete(key);
		}
	}
}
