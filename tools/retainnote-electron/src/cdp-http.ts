import { timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

const MAX_REQUEST_BYTES = 64 * 1024;
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;

function isLoopback(address: string | undefined): boolean {
	return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

function answer(response: ServerResponse, status: number, value: unknown): void {
	const body = Buffer.from(JSON.stringify(value));
	if (body.byteLength > MAX_RESPONSE_BYTES) {
		response.writeHead(413, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
		response.end(JSON.stringify({ error: 'Browser response too large' }));
		return;
	}
	response.writeHead(status, {
		'content-type': 'application/json; charset=utf-8',
		'content-length': body.byteLength,
		'cache-control': 'no-store',
		'x-content-type-options': 'nosniff',
	});
	response.end(body);
}

async function readJson(request: IncomingMessage): Promise<unknown> {
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const value of request) {
		const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
		size += chunk.byteLength;
		if (size > MAX_REQUEST_BYTES) throw Object.assign(new Error('Browser bridge request too large'), { statusCode: 413 });
		chunks.push(chunk);
	}
	try {
		return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as unknown;
	} catch {
		throw Object.assign(new Error('Invalid JSON'), { statusCode: 400 });
	}
}

/** Loopback-only HTTP transport to Electron's in-process CDP action allowlist. */
export function createCdpHttpBridge(token: string, invoke: (input: unknown) => Promise<unknown>) {
	if (!/^[a-f0-9]{64}$/u.test(token)) throw new TypeError('A 256-bit browser bridge token is required');
	const expected = Buffer.from(token);
	return createServer((request, response) => {
		void (async () => {
			if (!isLoopback(request.socket.remoteAddress) || request.method !== 'POST' || request.url !== '/invoke') {
				answer(response, 404, { error: 'not-found' });
				return;
			}
			const authorization = String(request.headers.authorization ?? '');
			const supplied = Buffer.from(authorization.startsWith('Bearer ') ? authorization.slice(7) : '');
			if (supplied.byteLength !== expected.byteLength || !timingSafeEqual(supplied, expected)) {
				answer(response, 403, { error: 'denied' });
				return;
			}
			if (String(request.headers['content-type'] ?? '').split(';', 1)[0] !== 'application/json') {
				answer(response, 415, { error: 'json-required' });
				return;
			}
			try {
				answer(response, 200, await invoke(await readJson(request)));
			} catch (error) {
				const status = typeof error === 'object' && error !== null && 'statusCode' in error
					&& Number.isInteger(error.statusCode) ? Number(error.statusCode) : 400;
				answer(response, status, { error: error instanceof Error ? error.message.slice(0, 500) : 'invalid-request' });
			}
		})();
	});
}

export const CDP_HTTP_LIMITS = Object.freeze({ requestBytes: MAX_REQUEST_BYTES, responseBytes: MAX_RESPONSE_BYTES });
