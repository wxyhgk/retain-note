import { timingSafeEqual } from 'node:crypto';
import { request as httpRequest } from 'node:http';

/**
 * How the main side and the AI's process ask each other (docs/plans/agent-process.md): over HTTP on this machine, each
 * side a server of its own, every request with the other's token (`x-retainnote-rpc`).
 *
 * - A call: `POST /rpc/<method>` with `{ "args": […] }`, answered `{ "value": … }` or `{ "error": { message, … } }`. The
 *   caller going away (its request closed) aborts the call's `signal`. No time limit: a call may wait on the author
 *   (允许/拒绝).
 * - A stream: `POST /rpc-stream/<name>` with `{ "args": […] }`, answered with one JSON per line as long as both are there.
 *
 * node:http, not fetch: fetch gives up on an answer that has not begun in five minutes.
 */

export const RPC_HEADER = 'x-retainnote-rpc';
const LIMIT = 64 * 1024 * 1024;

/** Whether `given` is `token`, in constant time. */
export function sameToken(given, token) {
	const a = Buffer.from(String(given ?? ''));
	const b = Buffer.from(String(token));
	return a.length === b.length && timingSafeEqual(a, b);
}

async function readBody(request) {
	const chunks = [];
	let size = 0;
	for await (const chunk of request) {
		size += chunk.length;
		if (size > LIMIT) throw Object.assign(new Error('RPC body too large'), { statusCode: 413 });
		chunks.push(chunk);
	}
	const text = Buffer.concat(chunks).toString('utf8');
	return text ? JSON.parse(text) : {};
}

/** An error as it is sent: what it said and what tells it apart (its HTTP status, its code, its kind). */
export function errorJson(error) {
	const known = error && typeof error === 'object' ? error : { message: String(error) };
	return {
		message: String(known.message ?? error),
		...(Number.isInteger(known.statusCode) ? { statusCode: known.statusCode } : {}),
		...(typeof known.code === 'string' ? { code: known.code } : {}),
		...(typeof known.name === 'string' && known.name !== 'Error' ? { name: known.name } : {}),
	};
}

/** An error sent, made again (`revive` may make it of its own kind: a CapabilityError). */
function errorFrom(json, revive) {
	const revived = revive?.(json);
	if (revived) return revived;
	const error = new Error(json?.message ?? 'RPC failed');
	if (json?.name) error.name = json.name;
	if (json?.code) error.code = json.code;
	if (json?.statusCode) error.statusCode = json.statusCode;
	return error;
}

/**
 * Answers the other side's calls and streams on `request`, if it is one (true), else false.
 * @param {{
 *   token: string,
 *   methods: Record<string, (...args: any[]) => unknown>,
 *   streams?: Record<string, (send: (value: unknown) => void, ...args: any[]) => (() => void)>,
 * }} served `methods[name](...args, { signal })`; `streams[name](send, ...args)` returns how to stop
 */
export function rpcServer({ token, methods, streams = {} }) {
	return async (request, response) => {
		const url = request.url ?? '';
		const call = /^\/rpc\/([A-Za-z0-9_.-]+)$/u.exec(url);
		const stream = /^\/rpc-stream\/([A-Za-z0-9_.-]+)$/u.exec(url);
		if (!call && !stream) return false;
		const reply = (status, body) => {
			if (response.headersSent) return response.end();
			response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
			response.end(JSON.stringify(body));
		};
		if (request.method !== 'POST' || !sameToken(request.headers[RPC_HEADER], token)) {
			reply(403, { error: { message: 'RPC token wrong', statusCode: 403 } });
			return true;
		}
		let body;
		try {
			body = await readBody(request);
		} catch (error) {
			reply(400, { error: errorJson(error) });
			return true;
		}
		const args = Array.isArray(body?.args) ? body.args : [];
		if (stream) {
			const open = Object.hasOwn(streams, stream[1]) ? streams[stream[1]] : null;
			if (!open) {
				reply(404, { error: { message: `No RPC stream ${stream[1]}`, statusCode: 404 } });
				return true;
			}
			response.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
			response.flushHeaders();
			let stop = () => {};
			try {
				stop = open((value) => {
					if (!response.writableEnded) response.write(`${JSON.stringify(value ?? null)}\n`);
				}, ...args) ?? (() => {});
			} catch (error) {
				response.end(`${JSON.stringify({ rpcError: errorJson(error) })}\n`);
				return true;
			}
			response.once('close', () => stop());
			return true;
		}
		const method = Object.hasOwn(methods, call[1]) ? methods[call[1]] : null;
		if (!method) {
			reply(404, { error: { message: `No RPC method ${call[1]}`, statusCode: 404 } });
			return true;
		}
		// The caller gone before it was answered: what it asked for, let go.
		const gone = new AbortController();
		response.once('close', () => {
			if (!response.writableFinished) gone.abort();
		});
		try {
			const value = await method(...args, { signal: gone.signal });
			reply(200, { value: value === undefined ? null : value });
		} catch (error) {
			reply(200, { error: errorJson(error) });
		}
		return true;
	};
}

/**
 * Asks the other side. `where()` says where it is now (`{ url, token }`, or null while there is none): asked again for
 * each call, so a side started again is found. A call that cannot reach it is tried again for `patience` ms.
 * @param {() => ({ url: string, token: string } | null) | Promise<{ url: string, token: string } | null>} where
 * @param {{ patience?: number, revive?: (json: any) => Error | null }} [options]
 */
export function rpcClient(where, { patience = 0, revive } = {}) {
	/** One request, its answer's response given to `answered`. */
	const send = (target, path, args, signal, answered) => new Promise((resolve, reject) => {
		const url = new URL(path, target.url);
		const body = JSON.stringify({ args });
		const request = httpRequest(url, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), [RPC_HEADER]: target.token },
			signal,
		}, (response) => answered(response, resolve, reject));
		request.on('error', reject);
		request.end(body);
	});
	/** Whether `error` is the other side not being there (yet): one to try again. */
	const unreachable = (error) => ['ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'NO_TARGET'].includes(error?.code);
	const target = async () => {
		const found = await where();
		if (!found) throw Object.assign(new Error('The other side is not there'), { code: 'NO_TARGET' });
		return found;
	};
	const call = async (name, args, { signal } = {}) => {
		const until = Date.now() + patience;
		for (let wait = 100; ; wait = Math.min(wait * 2, 2000)) {
			try {
				return await send(await target(), `/rpc/${name}`, args, signal, (response, resolve, reject) => {
					const chunks = [];
					response.on('data', (chunk) => chunks.push(chunk));
					response.on('error', reject);
					response.on('end', () => {
						let json;
						try {
							json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
						} catch (error) {
							return reject(error);
						}
						if (json?.error) return reject(errorFrom(json.error, revive));
						resolve(json?.value);
					});
				});
			} catch (error) {
				if (signal?.aborted || !unreachable(error) || Date.now() + wait > until) throw error;
				await new Promise((resolve) => setTimeout(resolve, wait));
			}
		}
	};
	return {
		/** `name(...args)` on the other side. */
		call: (name, ...args) => call(name, args),
		/** The same, let go of when `signal` aborts. */
		callWith: (name, args, options) => call(name, args, options),
		/**
		 * Follows the other side's stream `name`: `onValue` each value, `onEnd` once it ends (the other side gone, or stopped).
		 * @returns {() => void} stop following
		 */
		stream(name, args, onValue, onEnd = () => {}) {
			const stopped = new AbortController();
			let ended = false;
			const end = (error) => {
				if (ended) return;
				ended = true;
				onEnd(stopped.signal.aborted ? null : error ?? null);
			};
			void target().then((found) => send(found, `/rpc-stream/${name}`, args ?? [], stopped.signal, (response) => {
				if (response.statusCode !== 200) {
					response.resume();
					return end(Object.assign(new Error(`RPC stream ${name}: ${response.statusCode}`), { statusCode: response.statusCode }));
				}
				let text = '';
				response.setEncoding('utf8');
				response.on('data', (chunk) => {
					text += chunk;
					let at;
					while ((at = text.indexOf('\n')) >= 0) {
						const line = text.slice(0, at);
						text = text.slice(at + 1);
						if (!line) continue;
						const value = JSON.parse(line);
						if (value && typeof value === 'object' && 'rpcError' in value) return end(errorFrom(value.rpcError, revive));
						onValue(value);
					}
				});
				response.on('end', () => end());
				response.on('error', (error) => end(error));
				response.on('close', () => end());
			})).catch((error) => end(error));
			return () => {
				stopped.abort();
				end();
			};
		},
	};
}
