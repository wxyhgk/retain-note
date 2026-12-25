import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { t } from '@blog/i18n/index.mjs';
import { spawnProgram } from '@blog/process/tasks.mjs';
const MAX_READY_LINE = 8192;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const READY_TIMEOUT_MS = 10_000;
const REQUEST_TIMEOUT_MS = 10_000;
const SHUTDOWN_TIMEOUT_MS = 1500;
const SAFE_TOKEN = /^[a-z][a-z0-9_-]{0,31}$/iu;

function fail(message, statusCode = 503) {
	return Object.assign(new Error(message), { statusCode });
}

function loopbackUrl(value) {
	let url;
	try {
		url = new URL(value);
	} catch {
		throw fail(t('OpenCode 提供的本机服务地址无效'));
	}
	const host = url.hostname.replace(/^\[(.*)\]$/u, '$1');
	if (url.protocol !== 'http:' || !['127.0.0.1', '::1'].includes(host)
		|| url.username || url.password || url.search || url.hash) {
		throw fail(t('OpenCode 服务必须绑定本机 loopback 地址'));
	}
	url.pathname = '/';
	return url;
}

function readyUrl(child, timeoutMs) {
	return new Promise((resolve, reject) => {
		let settled = false;
		let buffer = '';
		const discardOutput = () => {};
		const cleanup = () => {
			clearTimeout(timer);
			child.stdout.removeListener('data', onData);
			child.stdout.on('data', discardOutput);
			child.removeListener('error', onError);
			child.removeListener('exit', onExit);
		};
		const finish = (error, value) => {
			if (settled) return;
			settled = true;
			cleanup();
			if (error) reject(error);
			else resolve(value);
		};
		const onData = (chunk) => {
			if (settled) return;
			buffer += chunk.toString('utf8');
			if (Buffer.byteLength(buffer) > MAX_READY_LINE && !buffer.includes('\n')) {
				finish(fail(t('OpenCode 服务启动响应过大')));
				return;
			}
			const end = buffer.indexOf('\n');
			if (end < 0) return;
			const line = buffer.slice(0, end).trim();
			try {
				const value = JSON.parse(line);
				if (typeof value?.url !== 'string') throw new Error();
				finish(null, loopbackUrl(value.url));
			} catch {
				finish(fail(t('OpenCode 未能启动本机服务')));
			}
		};
		const onError = () => finish(fail(t('找不到 OpenCode 命令，请先安装 OpenCode')));
		const onExit = () => finish(fail(t('OpenCode 服务启动失败')));
		const timer = setTimeout(() => finish(fail(t('等待 OpenCode 服务启动超时'))), timeoutMs);
		child.stdout.on('data', onData);
		child.once('error', onError);
		child.once('exit', onExit);
	});
}

async function boundedJson(response) {
	const declared = Number(response.headers.get('content-length'));
	if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) throw fail(t('OpenCode Provider 列表过大'), 502);
	if (!response.body) throw fail(t('OpenCode Provider 列表为空'), 502);
	const reader = response.body.getReader();
	const chunks = [];
	let size = 0;
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > MAX_RESPONSE_BYTES) {
				await reader.cancel();
				throw fail(t('OpenCode Provider 列表过大'), 502);
			}
			chunks.push(Buffer.from(value));
		}
	} finally {
		reader.releaseLock();
	}
	try {
		return JSON.parse(Buffer.concat(chunks).toString('utf8'));
	} catch {
		throw fail(t('OpenCode Provider 列表格式无效'), 502);
	}
}

function safeString(value, maxLength) {
	if (typeof value !== 'string' || value.length > maxLength || /[\p{Cc}\p{Cf}]/u.test(value)) return null;
	return value;
}

function safeIntegrations(value) {
	if (!Array.isArray(value?.data) || value.data.length > 1000) throw fail(t('OpenCode Provider 列表格式无效'), 502);
	return value.data.flatMap((item) => {
		const id = safeString(item?.id, 128);
		const name = safeString(item?.name, 200);
		if (!id || !name) return [];
		const methods = Array.isArray(item.methods) ? item.methods.slice(0, 32).flatMap((method) => {
			const type = safeString(method?.type, 32);
			if (!type || !SAFE_TOKEN.test(type)) return [];
			const label = safeString(method.label, 120);
			return [{ type, ...(label ? { label } : {}) }];
		}) : [];
		const connections = Array.isArray(item.connections) ? item.connections.slice(0, 32).flatMap((connection, index) => {
			const type = safeString(connection?.type, 32);
			if (!type || !SAFE_TOKEN.test(type)) return [];
			const method = safeString(connection.method, 32);
			const statusType = safeString(connection.status?.type, 32);
			return [{
				type,
				...(method && SAFE_TOKEN.test(method) ? { method } : {}),
				...(statusType && SAFE_TOKEN.test(statusType) ? { status: statusType } : {}),
				active: index === 0,
			}];
		}) : [];
		return [{ id, name, methods, connections }];
	});
}

async function closeChild(child, shutdownTimeoutMs, terminateTimeoutMs) {
	if (child.exitCode !== null || child.signalCode !== null) return;
	const exited = new Promise((resolve) => child.once('exit', resolve));
	child.stdin.end();
	let timer;
	const graceful = await Promise.race([
		exited.then(() => true),
		new Promise((resolve) => { timer = setTimeout(() => resolve(false), shutdownTimeoutMs); }),
	]);
	clearTimeout(timer);
	if (graceful) return;
	child.kill('SIGTERM');
	const termTimer = setTimeout(() => child.kill('SIGKILL'), terminateTimeoutMs);
	await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, terminateTimeoutMs * 2))]);
	clearTimeout(termTimer);
}

/** Reads OpenCode Provider connection metadata through OpenCode's own temporary loopback server. */
export class OpenCodeCredentials {
	constructor({
		spawnImpl = spawnProgram,
		fetchImpl = fetch,
		command = 'opencode',
		program = null,
		env = process.env,
		tempRoot = tmpdir(),
		readyTimeoutMs = READY_TIMEOUT_MS,
		requestTimeoutMs = REQUEST_TIMEOUT_MS,
		shutdownTimeoutMs = SHUTDOWN_TIMEOUT_MS,
		terminateTimeoutMs = 500,
	} = {}) {
		this.spawn = spawnImpl;
		this.fetch = fetchImpl;
		this.command = command;
		this.program = program;
		this.env = env;
		this.tempRoot = tempRoot;
		this.readyTimeoutMs = readyTimeoutMs;
		this.requestTimeoutMs = requestTimeoutMs;
		this.shutdownTimeoutMs = shutdownTimeoutMs;
		this.terminateTimeoutMs = terminateTimeoutMs;
	}

	async list() {
		const command = this.program ? (await this.program.ensure()).program : this.command;
		const cwd = await mkdtemp(join(this.tempRoot, 'retainnote-opencode-'));
		const password = randomBytes(32).toString('hex');
		let child;
		try {
			child = this.spawn(command, ['serve', '--stdio', '--port', '0'], {
				cwd,
				env: { ...this.env, OPENCODE_PASSWORD: password },
				stdio: ['pipe', 'pipe', 'pipe'],
				windowsHide: true,
			});
			child.stderr.resume();
			const base = await readyUrl(child, this.readyTimeoutMs);
			const response = await this.fetch(new URL('/api/integration', base), {
				method: 'GET',
				headers: {
					Authorization: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`,
					Accept: 'application/json',
				},
				signal: AbortSignal.timeout(this.requestTimeoutMs),
				redirect: 'error',
			});
			if (!response.ok) throw fail(t('OpenCode Provider 请求失败（HTTP {status}）', { status: response.status }), 502);
			return safeIntegrations(await boundedJson(response));
		} catch (error) {
			if (Number.isInteger(error?.statusCode)) throw error;
			if (error instanceof DOMException && error.name === 'TimeoutError') throw fail(t('OpenCode Provider 请求超时'), 504);
			throw fail(t('无法读取 OpenCode Provider 状态'));
		} finally {
			if (child) await closeChild(child, this.shutdownTimeoutMs, this.terminateTimeoutMs).catch(() => {});
			await rm(cwd, { recursive: true, force: true }).catch(() => {});
		}
	}
}
