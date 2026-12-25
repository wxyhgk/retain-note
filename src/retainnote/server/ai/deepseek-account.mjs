import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';

import { endWithServer, loginShell } from '@blog/process/tasks.mjs';
import { t } from '@blog/i18n/index.mjs';
import { ownEnv } from '../own-names.mjs';

/**
 * 用 DeepSeek 账号登录: the AI panel's DeepSeek is DeepSeek Harness (dsh, DeepSeek's own coding agent), which signs in
 * to a DeepSeek account in the browser and pays from the account's balance, no API key typed. The dsh used is
 * DeepSeek Harness.app's when it is installed, else one RetainNote downloads the first time it is wanted (about 1.2 GB,
 * in .retainnote-cache/dsh/app/); its home is DSH_HOME, else ~/.dsh, shared with the app (the account's grant in its
 * .credentials.yaml: signed in on either, both have it). RetainNote:
 *
 * - signs in as dsh's own web page does (the only place dsh offers it): `dsh web` started in the background, a cookie
 *   for its API taken with the token it prints (`GET /connect`, its way for a program), then `account/startSignIn` and
 *   `account/getState` asked until the DeepSeek page to open is there; the browser comes back to dsh's
 *   `/oauth/callback`, dsh keeps the grant, and `dsh web` is stopped;
 * - talks to it in the AI panel as to Claude Code and Codex (the agent `deepseek-harness`): `dsh --profile acp` over
 *   ACP, started by bin/retainnote-deepseek-harness-acp.mjs as launch() says, the same home, the account's models
 *   (`["deepseek-account", model]`) chosen.
 *
 * Browser tests: RETAINNOTE_DSH_PROGRAM names a stand-in (tests/e2e/fake-agents/dsh.mjs).
 */

export const DSH_PACKAGE = '@deepseek-ai/dsh';
/** The dsh downloaded: pinned, as its sign-in is talked to by its API (it says its version to DeepSeek too). */
export const DSH_VERSION = '0.2.2-rc.5';
/** The Node.js dsh needs (its package.json `engines`). */
export const DSH_NODE = [24, 9];
/** About how much it takes, said before it is downloaded. */
export const DSH_SIZE = '1.2 GB';
/** The provider id of the account's models in dsh (its ACP model values are `["deepseek-account", model]`). */
export const ACCOUNT_PROVIDER = 'deepseek-account';

/**
 * Where npm may download dsh from: npmmirror (in China, many times faster than npm's own: some 17 MB/s against 90 KB/s
 * measured there) and npm's own registry. The author's own registry, if npm is set up with one, is asked too.
 */
export const REGISTRIES = Object.freeze([
	{ id: 'npmmirror', url: 'https://registry.npmmirror.com' },
	{ id: 'npmjs', url: 'https://registry.npmjs.org' },
]);
const NPM_DEFAULT = 'https://registry.npmjs.org';

/**
 * The registry dsh is downloaded from: of those asked at once, the first to answer that has its version (a mirror may
 * be behind npm's own); null when none answers (npm then downloads as it is set up).
 * @param {Array<{ id: string, url: string }>} registries
 * @param {{ fetchImpl?: typeof fetch, timeout?: number }} [options]
 */
export function fastestRegistry(registries, { fetchImpl = fetch, timeout = 8000 } = {}) {
	return Promise.any(registries.map(async (registry) => {
		const response = await fetchImpl(`${registry.url.replace(/\/+$/u, '')}/${DSH_PACKAGE.replace('/', '%2f')}`, { headers: { accept: 'application/vnd.npm.install-v1+json' }, signal: AbortSignal.timeout(timeout) });
		if (!response.ok) throw new Error(String(response.status));
		if (!(await response.json())?.versions?.[DSH_VERSION]) throw new Error('not there yet');
		return registry;
	})).catch(() => null);
}

/** The grant dsh keeps once signed in (its credentials document: `records`, by `scope/id`). */
const GRANT = 'deepseek-account-platform/default';
/** How long `dsh web` has to say it is ready; how long a sign-in may wait for the browser (dsh's own: 10 minutes). */
const READY_WAIT = 120_000;
const SIGN_IN_WAIT = 10 * 60_000;
const POLL = 1000;
const ENDED = new Set(['succeeded', 'cancelled', 'expired', 'failed']);

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

/** Whether this Node.js (`process.version`) can run dsh. */
export function nodeCanRun(version = process.version) {
	const [major, minor] = version.replace(/^v/u, '').split('.').map(Number);
	return major > DSH_NODE[0] || (major === DSH_NODE[0] && minor >= DSH_NODE[1]);
}

/**
 * Whether dsh's credentials document (YAML, as dsh writes it: `records:` and under it each by its key) holds an
 * account's grant; only whether it is there, the token not read out.
 */
export function grantIn(text) {
	const key = new RegExp(`^\\s+["']?${GRANT.replace('/', '\\/')}["']?\\s*:`, 'u');
	let inRecords = false;
	for (const line of String(text).split(/\r?\n/u)) {
		if (/^\S/u.test(line)) {
			if (/^records\s*:\s*\{.*/u.test(line)) return line.includes(GRANT);
			inRecords = /^records\s*:\s*$/u.test(line);
		} else if (inRecords && key.test(line)) return true;
	}
	return false;
}

/** Why a sign-in did not end well, in words (dsh's `errorCode`). */
function signInError(code) {
	if (code === 'no-response') return t('DeepSeek 没有回应，过一会儿再试');
	if (code === 'network') return t('连不上 DeepSeek：看看网络');
	if (code === 'expired') return t('登录页放太久过期了，再点一次登录');
	if (code === 'storage') return t('登录成功了，但没能存下来：看看 RetainNote 文件夹能不能写');
	return t('登录没有完成，再试一次');
}

export class DeepSeekAccount {
	/**
	 * @param {string} folder where RetainNote keeps a dsh of its own when there is no DeepSeek Harness.app (.retainnote-cache/dsh)
	 * @param {{ env?: NodeJS.ProcessEnv, home?: string, desktopApp?: string, node?: string, nodeVersion?: string, whenSignedIn?: () => unknown }} [options]
	 *   `home`: dsh's home, DSH_HOME (else ~/.dsh: the account shared with DeepSeek Harness.app); `desktopApp`: where
	 *   DeepSeek Harness.app is (DEEPSEEK_HARNESS_APP, set and empty: none; else /Applications/… on a Mac); the Node.js
	 *   RetainNote's own dsh runs on (this one); what is done once a sign-in has gone through (DeepSeek among the panel's AIs)
	 */
	constructor(folder, { env = process.env, home, desktopApp, node = process.execPath, nodeVersion = process.version, whenSignedIn = () => {} } = {}) {
		this.folder = folder;
		this.whenSignedIn = whenSignedIn;
		this.env = env;
		this.home = home ?? (env.DSH_HOME?.trim() ? env.DSH_HOME : join(homedir(), '.dsh'));
		this.desktopApp = desktopApp ?? env.DEEPSEEK_HARNESS_APP ?? (process.platform === 'darwin' ? '/Applications/DeepSeek Harness.app' : '');
		this.node = node;
		this.nodeVersion = nodeVersion;
		/** @type {{ phase: 'downloading' | 'failed', since: number, bytes: number, registry?: string | null, error?: string } | null} */
		this.installing = null;
		/** @type {{ phase: string, url?: string, error?: string, since: number } | null} */
		this.signingIn = null;
		/** The account's pages (its usage, topping up), as dsh last said them. */
		this.links = null;
	}

	/** Stops the sign-in going on, and its `dsh web`. */
	#stopSignIn = null;

	/** Where RetainNote's own dsh is downloaded to. */
	get app() {
		return join(this.folder, 'app');
	}

	/** RetainNote's own dsh: its bin.js, run on this Node.js. */
	get managed() {
		return join(this.app, 'node_modules', DSH_PACKAGE, 'lib', 'bin.js');
	}

	/**
	 * How dsh is started, the first there is of: the tests' stand-in (RETAINNOTE_DSH_PROGRAM); DeepSeek Harness.app's own
	 * (its Electron run as Node.js, its dsh in app.asar: nothing to download, the account it signed in to); RetainNote's
	 * own (downloaded from 设置 › AI). Null: none yet.
	 * @returns {{ source: 'test' | 'app' | 'retainnote', command: string[], env: Record<string, string> } | null}
	 */
	launch() {
		const standIn = ownEnv('DSH_PROGRAM', this.env);
		if (standIn) return { source: 'test', command: standIn.endsWith('.mjs') ? [process.execPath, standIn] : [standIn], env: {} };
		if (this.desktopApp) {
			const electron = join(this.desktopApp, 'Contents', 'MacOS', 'DeepSeek Harness');
			const archive = join(this.desktopApp, 'Contents', 'Resources', 'app.asar');
			if (existsSync(electron) && existsSync(archive)) {
				return { source: 'app', command: [electron, join(archive, 'dsh', 'node_modules', DSH_PACKAGE, 'lib', 'bin.js')], env: { ELECTRON_RUN_AS_NODE: '1' } };
			}
		}
		if (existsSync(this.managed)) return { source: 'retainnote', command: [this.node, this.managed], env: {} };
		return null;
	}

	/** The PATH RetainNote's own dsh (and npm, downloading it) is started with: this Node.js first (its scripts ask for `node`). */
	nodePath() {
		return `${dirname(this.node)}${delimiter}${this.env.PATH ?? ''}`;
	}

	/**
	 * What the AI panel's DeepSeek (bin/retainnote-deepseek-harness-acp.mjs) is started with: dsh's home, how to start dsh
	 * (RETAINNOTE_DSH_COMMAND, the launcher runs it with `--profile acp`), what it needs to run; this Node.js before the
	 * login shell's PATH (RETAINNOTE_PATH_FIRST, agent-sessions.mjs).
	 */
	acpEnv() {
		const launch = this.launch();
		return {
			DSH_HOME: this.home,
			...(launch ? { RETAINNOTE_DSH_COMMAND: JSON.stringify(launch.command), ...launch.env } : {}),
			RETAINNOTE_PATH_FIRST: dirname(this.node),
		};
	}

	async signedIn() {
		try {
			return grantIn(await readFile(join(this.home, '.credentials.yaml'), 'utf8'));
		} catch {
			return false;
		}
	}

	/** What 设置 › AI and the AI panel show: downloaded, signed in, what is going on. */
	async status() {
		return {
			installed: this.launch() !== null,
			/** Which dsh is used: DeepSeek Harness.app's, RetainNote's own, the tests'. */
			source: this.launch()?.source ?? null,
			version: DSH_VERSION,
			size: DSH_SIZE,
			nodeOk: nodeCanRun(this.nodeVersion),
			node: this.nodeVersion,
			signedIn: await this.signedIn(),
			installing: this.installing,
			signingIn: this.signingIn,
			links: this.links,
		};
	}

	/** Downloads dsh (npm, into app/), once; resolves at once, its progress in `status().installing`. */
	async install() {
		if (!nodeCanRun(this.nodeVersion)) throw fail(t('DeepSeek 要 Node.js {need} 或更新的版本，这台电脑上的是 {have}', { need: DSH_NODE.join('.'), have: this.nodeVersion }), 409);
		if (this.installing?.phase === 'downloading') return this.status();
		if (this.launch()) return this.status();
		await mkdir(this.app, { recursive: true });
		const since = Date.now();
		this.installing = { phase: 'downloading', since, bytes: 0, registry: null };
		const npm = existsSync(join(dirname(this.node), 'npm')) ? join(dirname(this.node), 'npm') : 'npm';
		// From where it comes fastest here (a mirror in China): the author's own registry asked too.
		const own = await npmRegistry(npm, this.nodePath());
		const registry = await fastestRegistry([...(own && own !== NPM_DEFAULT ? [{ id: 'own', url: own }] : []), ...REGISTRIES]);
		this.installing = { ...this.installing, registry: registry?.id ?? null };
		const argv = [npm, 'install', '--prefix', this.app, `${DSH_PACKAGE}@${DSH_VERSION}`, ...(registry ? ['--registry', registry.url] : []), '--no-audit', '--no-fund', '--loglevel=error'];
		const child = spawn(loginShell(), ['-lc', 'exec "$@"', 'install-dsh', ...argv], { cwd: this.app, env: { ...this.env, PATH: this.nodePath() }, stdio: ['ignore', 'pipe', 'pipe'], detached: true, windowsHide: true });
		const forget = child.pid ? endWithServer(child.pid) : () => {};
		let said = '';
		const take = (chunk) => {
			said = `${said}${chunk}`.slice(-2000);
		};
		child.stdout.on('data', take);
		child.stderr.on('data', take);
		// How much is there so far, every few seconds (what the author watches go up).
		const measure = setInterval(() => {
			void folderBytes(this.app).then((bytes) => {
				if (this.installing?.since === since) this.installing = { ...this.installing, bytes };
			});
		}, 3000);
		child.on('error', (error) => take(error.message));
		child.on('close', (code) => {
			clearInterval(measure);
			forget();
			if (code === 0 && existsSync(this.managed)) this.installing = null;
			else this.installing = { phase: 'failed', since, bytes: 0, error: said.trim().split('\n').slice(-3).join(' ').slice(0, 400) || t('下载没有完成') };
		});
		return this.status();
	}

	/**
	 * Begins signing in: dsh started, asked to sign in; resolves with the DeepSeek page to open in the browser once dsh
	 * has it. The sign-in goes on (`status().signingIn`) until the browser comes back, it is cancelled, or 10 minutes.
	 * @param {{ locale?: string, timezoneOffsetSeconds?: number }} client the author's language and time zone (dsh tells DeepSeek)
	 * @returns {Promise<{ url: string }>}
	 */
	async signIn({ locale = 'zh-CN', timezoneOffsetSeconds = 0 } = {}) {
		if (!this.launch()) throw fail(t('还没有下载 DeepSeek'), 409);
		if (this.signingIn?.phase === 'waiting-browser' && this.signingIn.url) return { url: this.signingIn.url };
		this.#stopSignIn?.();
		const since = Date.now();
		this.signingIn = { phase: 'starting', since };
		let web;
		try {
			web = await this.#web();
		} catch (error) {
			this.signingIn = { phase: 'failed', since, error: error instanceof Error ? error.message : String(error) };
			throw error;
		}
		const client = { version: DSH_VERSION, locale: String(locale), timezoneOffsetSeconds: Number(timezoneOffsetSeconds) || 0 };
		let stopped = false;
		const stop = () => {
			stopped = true;
			web.stop();
		};
		this.#stopSignIn = stop;
		try {
			let view = await web.call('account/startSignIn', { client, callbackOrigin: web.origin, loginSource: 'web' });
			this.links = view.links ?? this.links;
			// Asked until DeepSeek's page is there to open.
			while (!view.attempt?.authorizeUrl && !ENDED.has(view.attempt?.phase ?? '')) {
				if (Date.now() - since > READY_WAIT) throw fail(t('DeepSeek 没有给出登录页，过一会儿再试'), 504);
				await pause(300);
				view = await web.call('account/getState', {});
			}
			if (!view.attempt?.authorizeUrl) throw fail(signInError(view.attempt?.errorCode), 502);
			const url = view.attempt.authorizeUrl;
			const attempt = view.attempt.id;
			this.signingIn = { phase: 'waiting-browser', url, since };
			// The rest without the author waiting: asked until it ends, then dsh stopped.
			void (async () => {
				try {
					while (!stopped && Date.now() - since < SIGN_IN_WAIT) {
						await pause(POLL);
						if (stopped) return;
						const now = await web.call('account/getState', {});
						this.links = now.links ?? this.links;
						const phase = now.attempt?.phase ?? 'failed';
						if (now.attempt?.id !== attempt || ENDED.has(phase)) {
							const through = phase === 'succeeded' && now.status === 'credential-stored';
							this.signingIn = through ? { phase: 'succeeded', since } : { phase, since, ...(phase === 'cancelled' ? {} : { error: signInError(now.attempt?.errorCode) }) };
							if (through) await Promise.resolve(this.whenSignedIn()).catch(() => {});
							return;
						}
						if (phase !== 'waiting-browser') this.signingIn = { phase, since };
					}
					if (!stopped) {
						await web.call('account/cancelSignIn', { attemptId: attempt }).catch(() => {});
						this.signingIn = { phase: 'expired', since, error: signInError('expired') };
					}
				} catch (error) {
					this.signingIn = { phase: 'failed', since, error: error instanceof Error ? error.message : String(error) };
				} finally {
					if (this.#stopSignIn === stop) this.#stopSignIn = null;
					web.stop();
				}
			})();
			return { url };
		} catch (error) {
			stop();
			this.signingIn = { phase: 'failed', since, error: error instanceof Error ? error.message : String(error) };
			throw error;
		}
	}

	/** The sign-in going on, let go. */
	cancelSignIn() {
		this.#stopSignIn?.();
		this.#stopSignIn = null;
		if (this.signingIn && !ENDED.has(this.signingIn.phase)) this.signingIn = { phase: 'cancelled', since: this.signingIn.since };
		return this.status();
	}

	/** Signs out: dsh lets the grant go here (and tells DeepSeek); its API keys, if any, kept. */
	async signOut({ locale = 'zh-CN', timezoneOffsetSeconds = 0 } = {}) {
		if (!this.launch()) return this.status();
		this.cancelSignIn();
		const web = await this.#web();
		try {
			await web.call('account/signOut', { client: { version: DSH_VERSION, locale: String(locale), timezoneOffsetSeconds: Number(timezoneOffsetSeconds) || 0 } });
		} finally {
			web.stop();
		}
		this.signingIn = null;
		return this.status();
	}

	/**
	 * `dsh web` started in the background on a port of its own, and a cookie for its API: how to ask it (`call`), where
	 * it is (`origin`, where the browser comes back to), how to stop it.
	 */
	async #web() {
		await mkdir(this.home, { recursive: true });
		// Not in the notes: dsh reads a .env where it starts.
		const run = join(this.folder, 'run');
		await mkdir(run, { recursive: true });
		const launch = this.launch();
		if (!launch) throw fail(t('还没有下载 DeepSeek'), 409);
		const [command, ...args] = launch.command;
		const child = spawn(command, [...args, 'web', '--no-open', '--host', '127.0.0.1', '--port', '0'], { cwd: run, env: { ...this.env, ...launch.env, DSH_HOME: this.home, PATH: this.nodePath() }, stdio: ['ignore', 'pipe', 'pipe'], detached: true, windowsHide: true });
		const forget = child.pid ? endWithServer(child.pid) : () => {};
		const stop = () => {
			try {
				if (process.platform === 'win32') child.kill('SIGTERM');
				else process.kill(-child.pid, 'SIGTERM');
			} catch {
				// Over already.
			}
		};
		child.once('close', forget);
		let said = '';
		const ready = await new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				stop();
				reject(fail(t('DeepSeek 两分钟没有启动起来'), 504));
			}, READY_WAIT);
			const take = (chunk) => {
				said = `${said}${chunk}`;
				const line = said.match(/^dsh web: (http:\/\/\S+)$/mu);
				if (!line) return;
				clearTimeout(timer);
				resolve(new URL(line[1]));
			};
			child.stdout.setEncoding('utf8').on('data', take);
			child.stderr.setEncoding('utf8').on('data', (chunk) => {
				said = `${said}${chunk}`.slice(-4000);
			});
			child.once('close', (code) => {
				clearTimeout(timer);
				reject(fail(t('DeepSeek 没能启动：{said}', { said: said.trim().split('\n').slice(-2).join(' ').slice(0, 300) || String(code) }), 502));
			});
		});
		const origin = ready.origin;
		const connected = await fetch(`${origin}/connect?token=${encodeURIComponent(ready.searchParams.get('token') ?? '')}&interactions=none`, { redirect: 'manual' });
		const cookie = connected.headers.getSetCookie?.()[0]?.split(';')[0];
		if (!cookie) {
			stop();
			throw fail(t('DeepSeek 没让 RetainNote 连上它'), 502);
		}
		let calls = 0;
		const call = async (method, args) => {
			const response = await fetch(`${origin}/api/${method}`, {
				method: 'POST',
				headers: { 'content-type': 'application/json', cookie },
				body: JSON.stringify({ type: 'client-request', rpcId: `retainnote-${++calls}`, method, payload: { args } }),
			});
			const answer = await response.json().catch(() => null);
			if (!response.ok || !answer?.result?.ok) throw fail(answer?.result?.error?.message || t('DeepSeek 回答出错（{status}）', { status: response.status }), 502);
			return answer.result.value;
		};
		return { origin, call, stop };
	}
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The registry npm is set up with here (`npm config get registry`), without its trailing slash; null if it cannot say. */
function npmRegistry(npm, path) {
	return new Promise((resolve) => {
		execFile(npm, ['config', 'get', 'registry'], { timeout: 10_000, env: { ...process.env, PATH: path }, windowsHide: true }, (error, stdout) => {
			const url = String(stdout ?? '').trim().replace(/\/+$/u, '');
			resolve(!error && /^https?:\/\//u.test(url) ? url : null);
		});
	});
}

/** How many bytes a folder holds, as `du` counts them (0 when it cannot say). */
function folderBytes(folder) {
	return new Promise((resolve) => {
		const child = spawn('du', ['-sk', folder], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
		let out = '';
		child.stdout.setEncoding('utf8').on('data', (chunk) => {
			out += chunk;
		});
		child.on('error', () => resolve(0));
		child.on('close', () => resolve((Number.parseInt(out, 10) || 0) * 1024));
	});
}

