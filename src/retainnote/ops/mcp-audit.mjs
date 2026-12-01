import { mkdir, open, readFile, rm, stat } from 'node:fs/promises';
import { dirname } from 'node:path';

import { t } from '@blog/i18n/index.mjs';

const queues = new Map();
const FIELDS = ['time', 'operation', 'outcome', 'resultCode', 'requestId', 'uri', 'slug', 'idempotencyKeyDigest'];

function safeEvent(event) {
	const record = {};
	for (const key of FIELDS) {
		const value = event[key];
		if (typeof value === 'string' && value.length <= 256) record[key] = value;
		else if (typeof value === 'number' && Number.isFinite(value)) record[key] = value;
	}
	return record;
}

export function sanitizeMcpAuditEvent(event) {
	const safe = safeEvent(event);
	return typeof event.type === 'string' && event.type.length <= 80 ? { type: event.type, ...safe } : safe;
}

async function withQueue(key, task) {
	const previous = queues.get(key) ?? Promise.resolve();
	let release;
	const current = new Promise((resolvePromise) => { release = resolvePromise; });
	queues.set(key, current);
	await previous;
	try {
		return await task();
	} finally {
		release();
		if (queues.get(key) === current) queues.delete(key);
	}
}

function processExists(pid) {
	if (!Number.isInteger(pid) || pid < 1) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return error?.code === 'EPERM';
	}
}

async function withFileLock(path, task) {
	const lockPath = `${path}.lock`;
	const deadline = Date.now() + 15_000;
	while (Date.now() < deadline) {
		try {
			const handle = await open(lockPath, 'wx', 0o600);
			try {
				await handle.writeFile(JSON.stringify({ pid: process.pid, createdAt: Date.now() }));
			} catch (error) {
				await handle.close();
				await rm(lockPath, { force: true });
				throw error;
			}
			try {
				return await task();
			} finally {
				await handle.close();
				await rm(lockPath, { force: true });
			}
		} catch (error) {
			if (error?.code !== 'EEXIST') throw error;
			try {
				const info = await stat(lockPath);
				if (Date.now() - info.mtimeMs > 10 * 60_000) {
					const lock = await readFile(lockPath, 'utf8').then((text) => JSON.parse(text), () => null);
					if (!lock || !processExists(lock.pid)) await rm(lockPath, { force: true });
				}
			} catch (readError) {
				if (readError?.code === 'ENOENT') continue;
			}
			await new Promise((resolvePromise) => setTimeout(resolvePromise, 25));
		}
	}
	throw Object.assign(new Error(t('MCP 审计锁等待超时')), { code: 'MCP_AUDIT_LOCK_TIMEOUT' });
}

/** Append-only operation audit. Its field allowlist prevents note text from entering the log. */
export class McpAudit {
	constructor(file) {
		this.file = file;
	}

	async record(event) {
		const line = `${JSON.stringify(safeEvent(event))}\n`;
		await withQueue(this.file, async () => {
			await mkdir(dirname(this.file), { recursive: true });
			await withFileLock(this.file, async () => {
				const handle = await open(this.file, 'a', 0o600);
				try {
					await handle.appendFile(line, 'utf8');
					await handle.sync();
				} finally {
					await handle.close();
				}
			});
		});
	}
}
