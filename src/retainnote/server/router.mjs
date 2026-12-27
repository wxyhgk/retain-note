import { inRequestLocale } from '@blog/i18n/server.mjs';
import { readReply, sendJson, decodePathComponent } from './api-shared.mjs';
import { t } from '@blog/i18n/index.mjs';
import { fromRetainNote } from './request-origin.mjs';
import { refuse } from './refusal.mjs';
import { WRITE_ORIGIN_HEADER } from '../disk-change.mjs';
import { withWriteOrigin } from './files/write-origin.mjs';

/**
 * The RetainNote API, `/api/retainnote/…`: each part registers its
 * routes (server/routes/), and every request is checked here, once, before
 * any of them runs:
 * - from this machine;
 * - from the RetainNote's own pages (`fromRetainNote`);
 * - a change (POST, PUT) declares its body's type, JSON unless the route says
 *   it takes a file (`body: 'application/octet-stream'`). A page elsewhere
 *   can post a form to localhost, but cannot set these types without the
 *   browser asking first.
 * A route answers with what its handler returns, as JSON (`reply(status, …)`
 * for another status than 200); an error's `statusCode` (500 when it has
 * none) and message become the answer instead. A handler with `streams` writes
 * the answer itself (a file, events).
 *
 *     api.get('/articles/:slug', ({ params }) => articles.read(params.slug));
 *     api.post('/articles/:slug/files', upload, { body: 'application/octet-stream' });
 *
 * Paths are matched as the browser sent them (a `..` is not resolved away);
 * `:name` takes one segment, `*name` the rest; both come decoded.
 */
const API_PREFIX = '/api/retainnote';

export class RetainNoteApi {
	/** @type {Array<{ method: string, pattern: RegExp, names: string[], handler: Function, body: string, streams: boolean }>} */
	#routes = [];

	// Route tables are immutable once published. Keep handlers and their state
	// for every unchanged module, including already-open event streams.
	static combine(groups) {
		const api = new RetainNoteApi();
		api.#routes = groups.flatMap(group => group.#routes);
		return api;
	}

	signature() {
		return JSON.stringify(this.#routes.map(({ method, pattern, names, body, streams }) =>
			[method, pattern.source, names, body, streams]));
	}

	/**
	 * @param {string} method
	 * @param {string} path under /api/retainnote
	 * @param {(context: import('./api.mjs').ApiContext) => unknown} handler
	 * @param {{ body?: string, streams?: boolean }} [options]
	 */
	route(method, path, handler, { body = 'application/json', streams = false } = {}) {
		const names = [];
		const pattern = new RegExp(`^${path.replace(/[.]/gu, '\\.').replace(/([:*])(\w+)/gu, (_, kind, name) => {
			names.push(name);
			return kind === ':' ? '([^/]+)' : '(.+)';
		})}$`, 'u');
		this.#routes.push({ method, pattern, names, handler, body, streams });
	}

	get(path, handler, options) {
		this.route('GET', path, handler, options);
	}

	post(path, handler, options) {
		this.route('POST', path, handler, options);
	}

	put(path, handler, options) {
		this.route('PUT', path, handler, options);
	}

	delete(path, handler, options) {
		this.route('DELETE', path, handler, options);
	}

	/** Answers `request` if it is to the API (true), after the checks; false for any other address. */
	async handle(request, response) {
		const raw = (request.url ?? '/').split('?', 1)[0];
		if (!raw.startsWith(`${API_PREFIX}/`)) return false;
		// What is said back (errors, notes) in the page's language.
		await inRequestLocale(request, () => this.#answer(request, response, raw));
		return true;
	}

	async #answer(request, response, raw) {
		const remoteAddress = request.socket.remoteAddress ?? '';
		const isLoopback = remoteAddress === '::1' || remoteAddress === '127.0.0.1' || remoteAddress.startsWith('::ffff:127.');
		try {
			if (!isLoopback) throw refuse(403, t('RetainNote 只允许本机访问'));
			if (!fromRetainNote(request)) throw refuse(403, t('只有 RetainNote 自己的页面能访问 RetainNote 的接口'));
			const path = raw.slice(API_PREFIX.length);
			const method = request.method ?? 'GET';
			const found = this.#match(method, path);
			if (!found) throw refuse(404, t('RetainNote API 不存在'));
			const { route, params } = found;
			if (method === 'POST' || method === 'PUT') assertContentType(request, route.body);
			const context = {
				params,
				query: new URL(request.url ?? '/', 'http://localhost').searchParams,
				path,
				request,
				response,
				json: () => readJson(request),
			};
			const writer = method === 'GET' ? undefined : request.headers[WRITE_ORIGIN_HEADER];
			const answer = await withWriteOrigin(writer, () => route.handler(context));
			if (route.streams) return true;
			const { status, value } = readReply(answer);
			sendJson(response, status, value);
		} catch (error) {
			const message = error instanceof Error ? error.message : t('RetainNote 操作失败');
			const status = Number.isInteger(error?.statusCode) ? error.statusCode : 500;
			// What it was, for the page to tell one refusal from another (`changed`, `parent`): a word of the RetainNote's own, not Node's (`ENOENT`).
			const code = typeof error?.code === 'string' && /^[a-z][a-z-]{0,30}$/u.test(error.code) ? error.code : undefined;
			sendJson(response, status, code ? { error: message, code } : { error: message });
		}
	}

	#match(method, path) {
		for (const route of this.#routes) {
			if (route.method !== method) continue;
			const found = route.pattern.exec(path);
			if (!found) continue;
			const params = {};
			route.names.forEach((name, index) => {
				params[name] = decodePathComponent(found[index + 1]);
			});
			return { route, params };
		}
		return null;
	}
}

async function readJson(request) {
	const chunks = [];
	let size = 0;
	for await (const chunk of request) {
		size += chunk.length;
		if (size > 5 * 1024 * 1024) throw new Error(t('请求内容超过 5 MB'));
		chunks.push(chunk);
	}
	return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

function assertContentType(request, expected) {
	const type = String(request.headers['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase();
	if (type !== expected) throw refuse(415, t('请求类型必须是 {expected}', { expected }));
}
