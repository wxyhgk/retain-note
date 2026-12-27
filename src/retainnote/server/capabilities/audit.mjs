import { constants } from 'node:fs';
import { appendFile, mkdir, open, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';

const LIMIT = 1024 * 1024;

export class CapabilityAudit {
	#pending = Promise.resolve();

	constructor(file) {
		this.file = file;
	}

	// Access private slots in the generation that owns their class brand.
	handoff() {
		return { pending: this.#pending };
	}

	adopt(previous) {
		if (!previous) return;
		const state = previous.handoff();
		this.#pending = state.pending;
	}

	record(event) {
		const write = this.#pending.then(async () => {
			await mkdir(dirname(this.file), { recursive: true, mode: 0o700 });
			await appendFile(this.file, JSON.stringify(event) + '\n', {
				flag: constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW,
				mode: 0o600,
			});
			const handle = await open(this.file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
			try {
				if ((await handle.stat()).size >= LIMIT) {
					await rm(this.file + '.previous', { force: true });
					await rename(this.file, this.file + '.previous');
				}
			} finally {
				await handle.close();
			}
		});
		this.#pending = write.catch(() => {});
		return write;
	}

	async list(requestId) {
		await this.#pending;
		const records = [];
		for (const path of [this.file + '.previous', this.file]) {
			const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch((error) => {
				if (error.code !== 'ENOENT') throw error;
			});
			if (!handle) continue;
			try {
				const stat = await handle.stat();
				if (!stat.isFile() || stat.size > LIMIT + 4096) continue;
				for (const line of (await handle.readFile('utf8')).split('\n')) {
					try {
						const { kind, id, version, at, requestId: call, outcome, expiresAt } = JSON.parse(line);
						if ((!requestId || call === requestId) && typeof kind === 'string' && Number.isFinite(at)) {
							records.push({ kind, id, version, at, requestId: call, outcome, expiresAt });
						}
					} catch {
						// An interrupted append can leave a partial record.
					}
				}
			} finally {
				await handle.close();
			}
		}
		return records.slice(-100).reverse();
	}
}
