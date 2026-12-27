import { randomUUID } from 'node:crypto';
import { createUpdateStore } from './store.mjs';
import { followFeed } from './feed.mjs';
import { updateDirectory } from './config.mjs';
import { isBackend } from '../../updates/backend-catalog.mjs';
import { views, services, builtIn } from '../../updates/catalog.mjs';

const view = (id) => Object.hasOwn(views, id);
const service = (id) => Object.hasOwn(services, id);
const local = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/** A local publisher and the HTTPS feed both stage signed envelopes in the same
 * store. Only this server changes activation pointers. No upload API. */
export function moduleRuntime({ dir, publicKey, feed, backend, packages, warn = console.warn, pollMs = 1800 }) {
	const store = createUpdateStore({ dir: updateDirectory(dir, publicKey), publicKey });
	const token = randomUUID();
	const current = new Map();
	const candidates = new Map();
	const jobs = new Map();
	let waitingAgent;
	let stopFeed;
	let timer;
	let closed = false;
	let scanning;

	// Long-running agent handovers must not block unrelated updates.
	function serialize(id, run) {
		const pending = (jobs.get(id) ?? Promise.resolve()).catch(() => {}).then(run);
		jobs.set(id, pending);
		const end = () => { if (jobs.get(id) === pending) jobs.delete(id); };
		pending.then(end, end);
		return pending;
	}

	async function applyService(id, version) {
		// Keep only the verified bytes while an answer is in progress. Repeatedly
		// decoding a large agent on the service thread would interrupt streaming.
		const agent = id === 'agent-host';
		const cached = agent && waitingAgent?.version === version ? waitingAgent.code : null;
		if (agent) waitingAgent = null;
		const code = cached ?? (version ? await store.source(id, version) : builtIn);
		try {
			await backend.apply(id, code === builtIn ? 0 : version, code === builtIn ? null : code);
		} catch (error) {
			if (agent && error.code === 'UPDATE_BUSY') waitingAgent = { code, version };
			throw error;
		}
	}

	async function load(id, version, staged) {
		if (closed || !version || version === current.get(id) || version === candidates.get(id)) return;
		const previous = current.get(id) ?? 0;
		if (staged) candidates.delete(id);
		try {
			if (view(id)) {
				await store.read(id, version); // check again after a restart
				(staged ? candidates : current).set(id, version);
				return;
			}
			if (!service(id)) throw new Error('Unknown module');
			await applyService(id, version);
			if (staged) {
				try {
					await store.activate(id, version);
				} catch (error) {
					await applyService(id, previous);
					throw error;
				}
			}
			current.set(id, version);
		} catch (error) {
			if (error?.code === 'UPDATE_BUSY') return;
			warn('[updates] ' + id + ' v' + version + ' failed: ' + error.message);
			if (staged) await store.reject(id, version);
			else await store.rollback(id);
		}
	}

	async function scan() {
		if (closed) return;
		const active = await store.active();
		const pending = await store.pending();
		const ids = new Set([...Object.keys(active), ...Object.keys(pending)]);
		for (const id of ids) {
			if (jobs.has(id)) continue;
			if (isBackend(id)) {
				if (packages && pending[id]) {
					void serialize(id, () => packages.update(id, pending[id])).catch(warn);
				}
				continue;
			}
			if (active[id] === current.get(id) && pending[id] === candidates.get(id)) continue;
			void serialize(id, async () => {
				if (active[id] && !current.has(id)) {
					await load(id, active[id], false);
					if (!current.has(id)) return; // retry when idle, or restore the previous version
				}
				if (pending[id]) await load(id, pending[id], true);
			}).catch(warn);
		}
	}

	function check() {
		if (!scanning) scanning = scan().finally(() => { scanning = null; });
		return scanning;
	}

	async function result(id, version, ok) {
		if (candidates.get(id) === version) {
			try {
				if (ok) {
					await store.activate(id, version);
					current.set(id, version);
				} else await store.reject(id, version);
			} finally {
				candidates.delete(id);
			}
		} else if (!ok && current.get(id) === version) {
			// A newly opened view can fail later than the first successful mount.
			const restored = await store.rollback(id);
			if (restored) current.set(id, restored);
			else current.delete(id);
		}
	}

	function manifest() {
		const modules = {};
		for (const id of Object.keys(views)) {
			const active = current.get(id) ?? 0;
			if (active || candidates.has(id)) modules[id] = { active, pending: candidates.get(id) ?? 0 };
		}
		return { api: 1, token, modules };
	}

	async function handle(request, response) {
		const send = (status, body = '', type = 'text/plain') => {
			response.writeHead(status, {
				'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store',
				'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin',
			});
			response.end(body);
		};
		const host = request.headers.host;
		const origin = request.headers.origin;
		const port = request.socket.localPort;
		const allowed = ['localhost', '127.0.0.1', '[::1]'].some((name) => host === name + ':' + port);
		if (!allowed || !local.has(request.socket.remoteAddress) || (origin && origin !== 'http://' + host)) return send(403);
		const path = request.url;
		if (request.method === 'GET' && path === '/manifest') return send(200, JSON.stringify(manifest()), 'application/json');
		const match = /^\/([a-z][a-z0-9-]*)\/([1-9][0-9]*)(\.mjs|\/ok|\/failed)$/.exec(path);
		if (!match || !view(match[1])) return send(404);
		const [, id, raw, action] = match;
		const version = Number(raw);
		if (action === '.mjs' && request.method === 'GET') {
			if (version !== candidates.get(id) && version !== current.get(id)) return send(404);
			const { code } = await store.read(id, version);
			return send(200, code === builtIn ? 'export const useInstalledView = true;' : code, 'text/javascript');
		}
		if (action === '.mjs' || request.method !== 'POST') return send(405);
		if (!origin || request.headers['x-retainnote-update'] !== token) return send(403);
		await serialize(id, () => result(id, version, action === '/ok'));
		send(204);
	}

	return {
		async start() {
			if (closed || timer) return;
			timer = setInterval(() => { void check().catch(warn); }, pollMs);
			timer.unref();
			if (feed) stopFeed = followFeed({ url: feed, warn, receive: async (update) => {
				if (!view(update?.id) && !service(update?.id)) throw new Error('Unknown module');
				await store.install(update);
				await check();
			} });
			await check();
			await Promise.allSettled([...jobs.values()]);
		},
		async handle(request, response) {
			try { await handle(request, response); }
			catch (error) {
				warn(error);
				if (!response.headersSent) response.writeHead(503);
				response.end();
			}
		},
		async dispose() {
			closed = true;
			waitingAgent = null;
			clearInterval(timer);
			stopFeed?.();
			await scanning?.catch(() => {});
			await Promise.allSettled([...jobs.values()]);
			// Backend lifetime is owned by the server assembly.
		},
	};
}
