import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';

import { endWithServer, loginShell } from '@blog/process/tasks.mjs';
import { t } from '@blog/i18n/index.mjs';
import { retainnoteEnv } from '../own-names.mjs';

/**
 * The project apps' development servers (docs/apps-design.md): one started when its window is opened, on a port of
 * its own, with its own base (`/retainnote-apps/<id>/`), and its backend beside it if it has one. Each runs through a
 * login shell (found as the author's terminal finds it), in a process group of its own that ends with the RetainNote's
 * server however that ends (tasks.mjs). One whose development server ends by itself is said to have stopped; it is
 * started again when asked. Managed backends have independent status and a loopback API port.
 *
 * @typedef {'stopped' | 'starting' | 'running' | 'failed'} AppState
 * @typedef {{ state: AppState, port: number | null, error: string | null }} AppStatus
 */

/** Lines of output kept for an app. */
const KEPT = 400;
/** How long a development server is waited for. */
const PATIENCE = 90_000;
/** How long an app's command stopped is given to end before it is killed, in ms. */
const STOP_GRACE = 5000;

/** A port free on this machine now. */
function freePort() {
	return new Promise((resolve, reject) => {
		const probe = createServer();
		probe.unref();
		probe.on('error', reject);
		probe.listen(0, '127.0.0.1', () => {
			const { port } = /** @type {import('node:net').AddressInfo} */ (probe.address());
			probe.close(() => resolve(port));
		});
	});
}

export class ProjectApps {
	#apps = new Map();
	#listeners = new Set();
	#closed = false;

	/**
	 * @param {{ env?: () => Record<string, string>, shell?: string, patience?: number, grace?: number }} [options]
	 */
	constructor({ env = () => ({}), shell = process.env.SHELL || '/bin/zsh', patience = PATIENCE, grace = STOP_GRACE } = {}) {
		this.env = env;
		this.shell = shell;
		this.patience = patience;
		this.grace = grace;
	}

	// Access private slots in the generation that owns their class brand.
	handoff() {
		return { apps: this.#apps, listeners: this.#listeners };
	}

	adopt(previous) {
		if (!previous) return;
		const state = previous.handoff();
		this.#apps = state.apps;
		this.#listeners = state.listeners;
	}

	/** @returns {AppStatus} */
	status(id) {
		const app = this.#apps.get(id);
		return app ? { state: app.state, port: app.port, error: app.error } : { state: 'stopped', port: null, error: null };
	}

	/** The port of an app's development server while it runs; null otherwise. */
	port(id) {
		const app = this.#apps.get(id);
		return app?.state === 'running' ? app.port : null;
	}

	backendStatus(id) {
		const backend = this.#apps.get(id)?.backend;
		return backend ? { state: backend.state, error: backend.error, healthy: backend.healthy } : null;
	}

	backendPort(id) {
		const backend = this.#apps.get(id)?.backend;
		return backend?.state === 'running' && backend.healthy ? backend.port : null;
	}

	ownsBackend(id) {
		return Boolean(this.#apps.get(id)?.managedBackend);
	}

	/** What the app's commands wrote, the last lines. */
	log(id) {
		return this.#apps.get(id)?.log.join('') ?? '';
	}

	/** Called with an app's id when its state changes. */
	subscribe(listener) {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	/**
	 * Starts the app (once: asked again while it starts or runs, the same), resolved with its port once its server
	 * answers; rejected when it ends first or does not answer in time.
	 * @param {string} id
	 * @param {import('./mini-apps.mjs').AppDev} dev
	 * @returns {Promise<number>}
	 */
	start(id, dev) {
		if (this.#closed) return Promise.reject(new Error(t('RetainNote 正在关闭')));
		const known = this.#apps.get(id);
		if (known?.ready && (known.state === 'starting' || known.state === 'running')) return known.ready;
		const base = `/retainnote-apps/${encodeURIComponent(id)}/`;
		const managedBackend = dev.backend && !Array.isArray(dev.backend) ? dev.backend : null;
		const app = { state: 'starting', port: null, error: null, base, log: known?.log ?? [], children: [], ready: null, managedBackend, backend: null, cwd: dev.cwd };
		this.#apps.set(id, app);
		this.#told(id);
		app.ready = (async () => {
			try {
				app.port = await freePort();
				if (app.state !== 'starting') throw new Error(t('开发服务器停了'));
				const words = (argv) => argv.map((word) => word.replaceAll('{port}', String(app.port)).replaceAll('{base}', base));
				const ended = new Promise((_, reject) => {
					this.#run(id, app, words(dev.command), dev.cwd, (code, signal) => reject(new Error(t('开发服务器退出了（{how}）', { how: signal ?? code }))), true);
				});
				if (Array.isArray(dev.backend)) this.#run(id, app, words(dev.backend), dev.cwd, () => {}, false);
				if (managedBackend) void this.restartBackend(id);
				await Promise.race([this.#answers(app.port, base, () => app.state === 'starting'), ended]);
				if (app.state !== 'starting') throw new Error(app.error ?? t('开发服务器停了'));
				app.state = 'running';
				this.#told(id);
				return app.port;
			} catch (error) {
				if (app.state !== 'stopped' || app.error) this.#end(id, app, 'failed', error instanceof Error ? error.message : String(error));
				throw error;
			}
		})();
		// A start no one waits for (asked again later) fails quietly; its state says why.
		app.ready.catch(() => {});
		return app.ready;
	}

	restartBackend(id) {
		const app = this.#apps.get(id);
		if (!app?.managedBackend || !['starting', 'running'].includes(app.state)) return null;
		const previous = app.backend;
		if (previous?.state === 'starting') return previous.ready;
		if (previous) this.#endBackend(id, app, previous, 'stopped', null);
		const backend = { state: 'starting', port: null, healthy: false, error: null, stop: new AbortController(), child: null, ready: null };
		app.backend = backend;
		const base = app.base + 'api/';
		backend.ready = (async () => {
			try {
				backend.port = await freePort();
				backend.stop.signal.throwIfAborted();
				const argv = app.managedBackend.command.map((word) => word.replaceAll('{port}', String(backend.port)).replaceAll('{base}', base));
				backend.child = this.#run(id, app, argv, app.cwd, (code, signal) => {
					this.#endBackend(id, app, backend, 'failed', t('后端退出了（{how}）', { how: signal ?? code ?? '?' }));
				}, false, { port: backend.port, base, backend: true });
				const deadline = Date.now() + this.patience;
				while (!backend.stop.signal.aborted) {
					const healthy = await this.#backendHealthy(backend, app.managedBackend.health);
					backend.stop.signal.throwIfAborted();
					if (healthy) {
						backend.state = 'running';
						backend.healthy = true;
						this.#told(id);
						void this.#monitorBackend(id, backend, app.managedBackend.health);
						return;
					}
					if (Date.now() >= deadline) throw new Error(t('后端健康检查超时'));
					await delay(250, undefined, { signal: backend.stop.signal, ref: false });
				}
			} catch (error) {
				if (!backend.stop.signal.aborted) this.#endBackend(id, app, backend, 'failed', error.message);
			}
		})();
		this.#told(id);
		return backend.ready;
	}

	async #backendHealthy(backend, path) {
		try {
			const response = await fetch(`http://127.0.0.1:${backend.port}${path}`, {
				redirect: 'manual',
				signal: AbortSignal.any([backend.stop.signal, AbortSignal.timeout(1500)]),
			});
			await response.body?.cancel();
			return response.ok;
		} catch {
			return false;
		}
	}

	async #monitorBackend(id, backend, path) {
		const signal = backend.stop.signal;
		try {
			while (!signal.aborted) {
				await delay(3000, undefined, { signal, ref: false });
				const healthy = await this.#backendHealthy(backend, path);
				if (signal.aborted || healthy === backend.healthy) continue;
				backend.healthy = healthy;
				backend.error = healthy ? null : t('后端健康检查失败');
				this.#told(id);
			}
		} catch {
			// Stopped during the wait.
		}
	}

	#endBackend(id, app, backend, state, error) {
		if (backend.stop.signal.aborted) return;
		backend.stop.abort();
		backend.child?.stop();
		backend.state = state;
		backend.healthy = false;
		backend.error = error;
		if (this.#apps.get(id) === app) this.#told(id);
	}

	/** Stops an app's commands (and what they started). */
	stop(id) {
		const app = this.#apps.get(id);
		if (app) this.#end(id, app, 'stopped', null);
	}

	/**
	 * Stops them all: the server is closing. Resolves once every program has ended (killed after its grace if it had
	 * to be), or a second after that at most.
	 */
	closeAll() {
		this.#closed = true;
		const ending = [...this.#apps.values()].flatMap((app) => app.children.map((program) => program.ended));
		for (const id of [...this.#apps.keys()]) this.stop(id);
		this.#listeners.clear();
		return Promise.race([Promise.all(ending), delay(this.grace + 1000, undefined, { ref: false })]).then(() => {});
	}

	/**
	 * Runs one of the app's commands through a login shell, its output kept; `ended` told when it ends by itself, and the
	 * app stopped with it when it is the one the app cannot be without (`vital`: its development server).
	 */
	#run(id, app, argv, cwd, ended, vital, { port = app.port, base = app.base, backend = false } = {}) {
		this.#write(app, `$ ${argv.join(' ')}\n`);
		const child = spawn(loginShell(this.shell), ['-lc', 'exec "$@"', 'retainnote-app', ...argv], {
			cwd,
			env: { ...process.env, ...this.env(), PORT: String(port), ...retainnoteEnv({ APP_BASE: base, ...(backend ? { APP_HOST: '127.0.0.1' } : {}) }) },
			stdio: ['ignore', 'pipe', 'pipe'],
			// Its own process group: stopping it stops what it started (npm → vite).
			detached: true,
			windowsHide: true,
		});
		const letGo = child.pid ? endWithServer(child.pid, this.grace) : () => {};
		const signal = (name) => {
			try {
				if (process.platform === 'win32') child.kill(name);
				else if (child.pid) process.kill(-child.pid, name);
			} catch {
				// Already exited.
			}
		};
		const grace = this.grace;
		let closed = false;
		let killer = null;
		// Asked to end, then killed if it has not after its grace: bash (macOS's /bin/sh) loses a SIGTERM that comes
		// between starting the program and running it (tasks.mjs), and one that will not end (a SIGTERM caught) would
		// run on, its port taken, its output still open to the server (a test's process never ended).
		let over = () => {};
		const program = {
			ended: new Promise((resolve) => (over = resolve)),
			stop() {
				signal('SIGTERM');
				if (closed || killer) return;
				killer = setTimeout(() => signal('SIGKILL'), grace);
				killer.unref();
			},
		};
		app.children.push(program);
		// Never what keeps the server's process up: one left running (what should have stopped it did not run) would
		// keep it, and its output open, for ever (a run of the tests that never ended). It is ended with the process
		// (endWithServer: stopped as it exits, killed after its grace); react-dev.mjs also ends when its parent is gone.
		child.unref();
		child.once('close', () => {
			closed = true;
			over();
			clearTimeout(killer);
			// What it started and left behind.
			signal('SIGTERM');
			letGo();
			app.children = app.children.filter((entry) => entry !== program);
		});
		for (const stream of [child.stdout, child.stderr]) {
			stream.unref?.();
			stream.setEncoding('utf8');
			stream.on('data', (text) => this.#write(app, text));
		}
		child.on('error', (error) => {
			this.#write(app, `${error.message}\n`);
			ended(null, null);
			if (vital && this.#apps.get(id) === app && app.state !== 'stopped') this.#end(id, app, 'failed', error.message);
		});
		child.on('exit', (code, signal) => {
			this.#write(app, `${t('（{program} 退出了：{how}）', { program: argv[0], how: signal ?? code })}\n`);
			ended(code, signal);
			// Its development server ended by itself: the app has stopped (it is not started again unasked).
			if (vital && this.#apps.get(id) === app && (app.state === 'starting' || app.state === 'running')) {
				this.#end(id, app, 'stopped', t('{program} 退出了（{how}）', { program: argv[0], how: signal ?? code }));
			}
		});
		return program;
	}

	/** Waits for the server at `port` to answer at its base. */
	async #answers(port, base, starting) {
		const deadline = Date.now() + this.patience;
		while (starting() && Date.now() < deadline) {
			try {
				const response = await fetch(`http://localhost:${port}${base}`, { signal: AbortSignal.timeout(2000) });
				await response.body?.cancel();
				return;
			} catch {
				await new Promise((resolve) => setTimeout(resolve, 250));
			}
		}
		throw new Error(t('开发服务器 {seconds} 秒内没有回应', { seconds: Math.round(this.patience / 1000) }));
	}

	#end(id, app, state, error) {
		if (app.backend) this.#endBackend(id, app, app.backend, 'stopped', null);
		for (const child of app.children) child.stop();
		if (app.state === state && app.error === error) return;
		app.state = state;
		app.error = error;
		app.ready = null;
		this.#told(id);
	}

	#write(app, text) {
		const lines = text.split(/(?<=\n)/u);
		// A line written in pieces stays one.
		if (app.log.length && !app.log.at(-1).endsWith('\n') && lines.length) app.log[app.log.length - 1] += lines.shift();
		app.log.push(...lines);
		if (app.log.length > KEPT) app.log.splice(0, app.log.length - KEPT);
	}

	#told(id) {
		for (const listener of this.#listeners) listener(id);
	}
}
