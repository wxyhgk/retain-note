import { createHash } from 'node:crypto';
import { mkdir, open, readFile, rm, stat } from 'node:fs/promises';
import { dirname } from 'node:path';

import { t } from '@blog/i18n/index.mjs';
import { atomicWriteText } from '../server/files/atomic-write.mjs';

const VERSION = 1;
const MAX_RECORDS = 1000;
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const locks = new Map();

function stableJson(value) {
	if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
	if (value && typeof value === 'object') {
		return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
	}
	return JSON.stringify(value);
}

export function idempotencyDigest(operation, input) {
	return createHash('sha256').update(stableJson({ operation, input })).digest('hex');
}

export function idempotencyUuid(key, operation) {
	const bytes = createHash('sha256').update(`${operation}\0${key}`).digest().subarray(0, 16);
	bytes[6] = (bytes[6] & 0x0f) | 0x40;
	bytes[8] = (bytes[8] & 0x3f) | 0x80;
	const hex = bytes.toString('hex');
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function failure(code, message, statusCode) {
	return Object.assign(new Error(message), { code, statusCode });
}

async function withLocalLock(key, task) {
	const previous = locks.get(key) ?? Promise.resolve();
	let release;
	const current = new Promise((resolvePromise) => { release = resolvePromise; });
	locks.set(key, current);
	await previous;
	try {
		return await task();
	} finally {
		release();
		if (locks.get(key) === current) locks.delete(key);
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

async function takeFileLock(path) {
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
			return async () => {
				await handle.close();
				await rm(lockPath, { force: true });
			};
		} catch (error) {
			if (error?.code !== 'EEXIST') throw error;
			try {
				const info = await stat(lockPath);
				if (Date.now() - info.mtimeMs > 10 * 60_000) {
					const lock = await readFile(lockPath, 'utf8').then((contents) => JSON.parse(contents), () => null);
					if (!lock || !processExists(lock.pid)) await rm(lockPath, { force: true });
				}
			} catch (readError) {
				if (readError?.code === 'ENOENT') continue;
			}
			await new Promise((resolvePromise) => setTimeout(resolvePromise, 25));
		}
	}
	throw failure('IDEMPOTENCY_LOCK_TIMEOUT', t('写入请求正在处理中，请重试'), 503);
}

/** Persistent results of local MCP writes and accepted conversation sends. */
export class IdempotencyLedger {
	constructor(file, { now = Date.now, expireOnRead = false } = {}) {
		this.file = file;
		this.now = now;
		this.expireOnRead = expireOnRead;
	}

	async run(key, operation, input, action) {
		if (typeof key !== 'string' || !/^[A-Za-z0-9._~:-]{1,200}$/u.test(key)) {
			throw failure('IDEMPOTENCY_KEY_REQUIRED', t('必须提供 1 到 200 个字符的 idempotencyKey'), 400);
		}
		const digest = idempotencyDigest(operation, input);
		return withLocalLock(`${this.file}\0${key}`, async () => {
			await mkdir(dirname(this.file), { recursive: true });
			const release = await takeFileLock(this.file);
			try {
				const ledger = await this.#read();
				const existing = ledger.records[key];
				if (existing && (!this.expireOnRead || this.now() - existing.createdAt <= MAX_AGE)) {
					if (existing.digest !== digest) throw failure('IDEMPOTENCY_KEY_REUSED', t('同一个 idempotencyKey 不能用于不同请求'), 409);
					return existing.result;
				}
				const result = await action({ digest });
				const now = this.now();
				ledger.records[key] = { digest, result, createdAt: now };
				ledger.records = Object.fromEntries(Object.entries(ledger.records)
					.filter(([, record]) => now - record.createdAt <= MAX_AGE)
					.sort(([, left], [, right]) => left.createdAt - right.createdAt)
					.slice(-MAX_RECORDS));
				await atomicWriteText(this.file, `${JSON.stringify({ version: VERSION, records: ledger.records })}\n`);
				return result;
			} finally {
				await release();
			}
		});
	}

	async #read() {
		try {
			const value = JSON.parse(await readFile(this.file, 'utf8'));
			if (value.version !== VERSION || !value.records || typeof value.records !== 'object' || Array.isArray(value.records)) {
				throw failure('IDEMPOTENCY_LEDGER_INVALID', t('幂等结果文件格式无效，已拒绝写入'), 500);
			}
			return value;
		} catch (error) {
			if (error?.code === 'ENOENT') return { version: VERSION, records: {} };
			if (error instanceof SyntaxError) throw failure('IDEMPOTENCY_LEDGER_INVALID', t('幂等结果文件无法解析，已拒绝写入'), 500);
			throw error;
		}
	}
}
