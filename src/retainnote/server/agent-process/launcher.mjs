import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

import { rmSync, writeFileSync } from 'node:fs';

import { aiCodeVersion, bundledAiVersion, agentHostFile, agentHostQuitFile, readAgentHostFile, running } from '../agent-host-file.mjs';
import { reviveCapabilityError } from '../capabilities/remote-package.mjs';
import { cacheFolder } from '../own-names.mjs';
import { AI_PREFIXES } from '../routes/ai-prefixes.mjs';
import { RPC_HEADER, rpcClient, rpcServer } from '../rpc.mjs';
import { aiSideClient } from './ai-side-client.mjs';
import { mainSideMethods } from './main-side-rpc.mjs';

/**
 * The AI's process, as the main side keeps it (docs/plans/agent-process.md): started (src/retainnote/agent-host.mjs), or
 * the one already running gone on with (a main side started again: its conversations were never cut off); started
 * again if it ends; the AI's addresses (routes/ai-index.mjs's AI_PREFIXES) passed on to it as they are; its calls
 * answered (agent-process/main-side-rpc.mjs, at /rpc/…, with the main side's token).
 *
 * A browser test's (`testing`) goes with its server: not on its own, stopped as the server stops. The author's is on its
 * own (`detached`): it outlives the main side being started again, and goes once RetainNote.app quits (`quitting`).
 */

/** A verified bundle from stdin must parse and import its dependencies cold,
 * just like a bundled host. Both get the same bounded startup window. */
const START_PATIENCE = 60_000;
/** Started again at most this often in RESTART_WINDOW: one that ends at once each time is not started forever. */
const RESTARTS_MAX = 3;
const RESTART_WINDOW = 5 * 60_000;
const LOOK_EVERY = 3000;
const busy = () => Object.assign(new Error('AI host is busy'), { code: 'UPDATE_BUSY' });
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** The new program comes from the verified envelope in memory, never an
 * executable cache filename that can change between verification and spawn. */
function syntaxCheck(source) {
	return new Promise((done, reject) => {
		const check = spawn(process.execPath, ['--input-type=module', '--check', '-'], {
			stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true, timeout: 10_000,
		});
		check.once('error', reject);
		check.once('close', (code) => code === 0 ? done() : reject(new Error('Invalid agent bundle')));
		check.stdin.once('error', reject);
		check.stdin.end(source);
	});
}

async function left(pid) {
	for (let tries = 0; pid && running(pid) && tries < 100; tries++) await wait(100);
	return !pid || !running(pid);
}

const API = '/api/retainnote/';
const prefixes = new Set(AI_PREFIXES);

/** Whether `pathname` is one of the AI's addresses. */
export function isAiAddress(pathname) {
	if (!pathname.startsWith(API)) return false;
	return prefixes.has(pathname.slice(API.length).split('/', 1)[0]);
}

/**
 * @param {{
 *   projectRoot: string, privateRoot: string, testing: boolean,
 *   mainUrl: () => string | null,
 *   main: Omit<Parameters<typeof mainSideMethods>[0], 'ai'>,
 *   warn: (message: string) => void,
 * }} options
 */
export function agentProcess({ projectRoot, privateRoot, testing, mainUrl, main, warn }) {
	const mainToken = randomUUID();
	/** The AI's process now (`{ pid, url, token, version }`), once it is there. */
	let host = null;
	let ready = Promise.withResolvers();
	let stopped = false;
	let child = null;
	let replacing = false;
	let writes = 0;
	let release = null;
	let checked = null;
	const restarts = [];
	const ai = rpcClient(() => host, { patience: 30_000, revive: reviveCapabilityError });
	const served = rpcServer({ token: mainToken, methods: mainSideMethods({ ...main, ai }) });
	const quitFile = agentHostQuitFile(privateRoot);
	const here = () => ({ url: mainUrl(), token: mainToken, pid: process.pid, quitFile: testing ? null : quitFile });

	/**
	 * The one running, if it answers and its main side is gone (this one started again): told where the main side is now.
	 * One whose main side still runs is another server's on the same notes: not taken from it (`'taken'`), nor another
	 * started beside it (two would write the same conversations).
	 */
	async function attach(found, { again = false } = {}) {
		if (!found || !running(found.pid)) return false;
		try {
			const { mainPid } = await rpcClient(() => found).call('health');
			if (mainPid && mainPid !== process.pid && running(mainPid)) {
				if (!again) warn(`这份笔记的 AI 进程（pid ${found.pid}）属于另一个开着的 RetainNote 服务器（pid ${mainPid}）；这个服务器不带 AI`); // i18n-ignore: developer log
				return 'taken';
			}
		} catch {
			return false;
		}
		host = found;
		try {
			const { version } = await rpcClient(() => found).call('hello', here());
			const wanted = release?.tag ?? aiCodeVersion(projectRoot);
			if (again && version !== wanted) return 'old';
			if (version !== wanted) warn(`AI 进程（pid ${found.pid}）跑的是旧代码；重启它生效：npm run retainnote:restart-ai`); // i18n-ignore: developer log
			return true;
		} catch (error) {
			warn(`AI 进程（pid ${found.pid}）没有回应：${error instanceof Error ? error.message : error}`); // i18n-ignore: developer log
			host = null;
			return false;
		}
	}

	/** A new one started, and waited for till it says where it is. */
	async function startOne(candidate = release) {
		if (stopped) return false;
		const existing = readAgentHostFile(privateRoot);
		if (existing && running(existing.pid)) throw new Error('Another AI writer is still running');
		mkdirSync(cacheFolder(privateRoot), { recursive: true });
		const log = openSync(cacheFolder(privateRoot, 'agent-host.log'), 'a');
		const parts = resolve(projectRoot, 'server-parts');
		try {
			child = spawn(process.execPath, candidate ? ['--input-type=module', '-']
				: [resolve(projectRoot, bundledAiVersion ? 'agent-host.mjs' : 'src/retainnote/agent-host.mjs')], {
				// stdin ESM's import.meta.url is relative to cwd. Match the desktop
				// bundle so its assets and installed dependencies still resolve.
				cwd: candidate && existsSync(parts) ? parts : projectRoot,
				detached: !testing,
				windowsHide: true,
				stdio: [candidate ? 'pipe' : 'ignore', log, log],
				env: { ...process.env, RETAINNOTE_AGENT_HOST_ROOT: projectRoot, RETAINNOTE_AGENT_HOST_MAIN: JSON.stringify(here()),
					RETAINNOTE_AGENT_HOST_RELEASE: candidate?.tag ?? '' },
			});
		} finally {
			closeSync(log);
		}
		child.once('error', (error) => warn(error.message));
		if (candidate) {
			child.stdin.once('error', (error) => warn(error.message));
			child.stdin.end(`process.chdir(process.env.RETAINNOTE_AGENT_HOST_ROOT);\n${candidate.code}`);
		}
		if (!testing) child.unref();
		const started = child;
		const start = performance.now();
		while (!stopped && started.pid && started.exitCode === null && !started.signalCode) {
			const found = readAgentHostFile(privateRoot);
			if (found?.pid === started.pid) {
				if (candidate || replacing) {
					const health = await rpcClient(() => found).callWith('health', [], { signal: AbortSignal.timeout(5000) });
					if (health.pid !== started.pid || health.mainPid !== process.pid
						|| (candidate && (health.version !== candidate.tag || found.version !== candidate.tag))) {
						throw new Error('AI host did not confirm this release');
					}
				}
				host = found;
				return true;
			}
			// Check the handshake before the deadline in case this event loop
			// was busy when the child became ready.
			if (performance.now() - start >= START_PATIENCE) break;
			await wait(100);
		}
		const reason = stopped ? 'server stopping' : !started.pid ? 'spawn failed'
			: started.signalCode ? 'signal ' + started.signalCode
			: started.exitCode !== null ? 'exit ' + started.exitCode : 'startup timeout';
		const elapsed = Math.round(performance.now() - start);
		warn(`AI host failed to start (${candidate ? 'update' : 'bundled'}, pid ${started.pid ?? '-'}, ${elapsed}ms, ${reason}). See agent-host.log`);
		return false;
	}

	/** Another server's AI on the same notes: this one goes without (its AI addresses answered 503, `ai-taken`) till that server is gone (takeOver). */
	let without = false;
	async function bringUp() {
		if (stopped) return;
		const attached = await attach(readAgentHostFile(privateRoot));
		if (attached === 'taken') {
			without = true;
			return ready.resolve();
		}
		const ok = attached || (await startOne().catch((error) => { warn(error.message); return false; }));
		if (ok) ready.resolve();
	}

	/**
	 * Going without, looked at again: the other server gone (the web version stopped, the app quit), its AI is gone on
	 * with, or one started here. Its AI of other code (the app's beside a checkout's) is replaced if it is idle; at work,
	 * it is let finish. Not yet (it is still ending, or did not start): looked at again.
	 */
	let looking = false;
	async function takeOver() {
		if (looking) return;
		looking = true;
		try {
			const found = readAgentHostFile(privateRoot);
			const attached = await attach(found, { again: true });
			if (stopped || attached === 'taken') return;
			// Said of the other server's end, not of this one's.
			rmSync(quitFile, { force: true });
			if (attached === 'old') {
				const idle = await rpcClient(() => found).callWith('shutdownIfIdle', [process.pid], { signal: AbortSignal.timeout(5000) }).catch(() => false);
				if (idle) {
					host = null;
					await left(found.pid);
				} else warn(`AI 进程（pid ${found.pid}）跑的是旧代码；重启它生效：npm run retainnote:restart-ai`); // i18n-ignore: developer log
			}
			if (!host) {
				if (found && running(found.pid)) return;
				if (!mayStart() || !(await startOne())) return;
			}
			without = false;
			warn(`接上了这份笔记的 AI（pid ${host.pid}）`); // i18n-ignore: developer log
		} catch (error) {
			warn(error instanceof Error ? error.message : String(error));
		} finally {
			looking = false;
		}
	}

	/** Whether another may be started now (RESTARTS_MAX in RESTART_WINDOW), counted if so. */
	function mayStart() {
		const now = Date.now();
		while (restarts.length && now - restarts[0] > RESTART_WINDOW) restarts.shift();
		if (restarts.length >= RESTARTS_MAX) return false;
		restarts.push(now);
		return true;
	}

	let watching = null;
	return {
		/** The AI side, asked of the process (aiSideClient). */
		aiSide: aiSideClient(ai),
		/** Started, or gone on with, once the main side listens (its address known). */
		async start() {
			// Said by a RetainNote.app that quit before: done with (the AI then went, or there was none).
			rmSync(quitFile, { force: true });
			await bringUp();
			watching = setInterval(() => {
				if (without && !stopped) return void takeOver();
				if (stopped || replacing || !host || running(host.pid)) return;
				if (!mayStart()) return;
				warn(`AI 进程（pid ${host.pid}）没了，再起一个`); // i18n-ignore: developer log
				host = null;
				ready = Promise.withResolvers();
				void bringUp();
			}, LOOK_EVERY);
			watching.unref();
		},
		/**
		 * Answers `request` if it is the AI's (true): the AI process's calls to the main side (/rpc/…), the AI's addresses
		 * passed on to it.
		 */
		async handle(request, response) {
			if (await served(request, response)) return true;
			const pathname = (request.url ?? '/').split('?', 1)[0];
			if (!isAiAddress(pathname)) return false;
			const waited = await Promise.race([ready.promise.then(() => true), new Promise((done) => setTimeout(() => done(false), START_PATIENCE).unref())]);
			if (!waited || !host || without) {
				response.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
				// `code`: which it is, for the page (api/http.ts): nothing was passed on, the page says so gently and tries later.
				response.end(JSON.stringify(without
					? { error: 'AI 正被另一个打开的 RetainNote 使用', code: 'ai-taken' } // i18n-ignore: the page's own words (api/http.ts)
					: { error: 'RetainNote 的 AI 部分还没起来', code: 'ai-starting' })); // i18n-ignore: rare
				return true;
			}
			if (request.method !== 'GET' && request.method !== 'HEAD') {
				writes++;
				response.once('close', () => { writes--; });
			}
			passOn(request, response, host);
			return true;
		},
		/**
		 * The main side ending. A browser test's AI goes with it; the author's stays (RetainNote.app's quitting ends it:
		 * agent-host.mjs), unless `withAi`.
		 */
		stop({ withAi = testing } = {}) {
			stopped = true;
			clearInterval(watching);
			if (!withAi || !host) return;
			void ai.call('shutdown', 'the main side stopped').catch(() => {});
			if (child && child.exitCode === null) setTimeout(() => child?.kill('SIGTERM'), 2000).unref();
		},
		/**
		 * RetainNote.app quitting (this server's stdin closed): the AI's process told to go too, once this is gone. Written
		 * at once (the server is about to end), read by the AI's process (agent-host.mjs).
		 */
		quitting() {
			if (testing) return;
			try {
				writeFileSync(quitFile, String(process.pid));
			} catch {
				// The cache folder gone: the AI's process goes once the main side has been away too long.
			}
		},
		/** Activate a signed Agent release only once the current writer agrees
		 * to quit. Park new requests, prove the old PID has left, then test the
		 * candidate and recover the last verified process on failure. */
		async replace(version, code) {
			const next = code === null ? null : { code, tag: 'hot-' + version + '-' + createHash('sha256').update(code).digest('hex') };
			if (stopped || without) throw new Error('No owned AI process');
			if (!host || replacing || writes) throw busy();
			if (host.version === (next?.tag ?? aiCodeVersion(projectRoot))) {
				release = next;
				return;
			}
			if (next && checked !== next.tag) {
				await syntaxCheck(next.code);
				checked = next.tag;
			}
			if (stopped || !host || replacing || writes || !running(host.pid)) throw busy();
			const old = host;
			replacing = true;
			host = null;
			ready = Promise.withResolvers();
			try {
				const agreed = await rpcClient(() => old).callWith('shutdownIfIdle', [process.pid], { signal: AbortSignal.timeout(5000) });
				if (!agreed) throw busy();
				if (!(await left(old.pid))) throw new Error('Previous AI host did not quit');
				if (stopped) throw new Error('Server stopped during update');
				try {
					if (!(await startOne(next))) throw new Error('New AI host failed to start');
					release = next;
				} catch (error) {
					const failed = child;
					if (failed?.pid && failed.exitCode === null && !failed.signalCode) failed.kill('SIGTERM');
					if (!(await left(failed?.pid))) throw new Error('Failed AI host is still alive');
					if (!stopped && !(await startOne(release))) throw new Error('AI host recovery failed', { cause: error });
					throw error;
				}
			} finally {
				// Keep the previous endpoint if busy. If its PID has died, the
				// existing bounded crash watcher can retry the known release.
				host ??= old;
				replacing = false;
				ready.resolve();
			}
		},
		/** Ended and started again (its code changed): what its conversations were at gone on with (goOnAfterRestart). */
		async restart() {
			if (replacing || without || !host) throw busy();
			const old = host;
			host = null;
			ready = Promise.withResolvers();
			try {
				await rpcClient(() => old).call('shutdown', 'restart asked').catch(() => {});
				if (!(await left(old.pid))) throw new Error('Previous AI host did not quit');
				await startOne();
			} finally {
				host ??= old;
				ready.resolve();
			}
		},
		/** How long its event loop is held up (loop-delay.mjs's describe()), for the runtime status; null if it does not answer. */
		loop: async () => (host && !without ? ai.call('loop').catch(() => null) : null),
		/** Where it is now, for the runtime status. */
		where: () => (host ? { pid: host.pid, version: host.version } : null),
		file: () => agentHostFile(privateRoot),
	};
}

/** The AI's process not there to connect to (gone, or not yet listening): what was asked never reached it. */
const REFUSED = new Set(['ECONNREFUSED', 'ENOENT', 'EHOSTUNREACH', 'EADDRNOTAVAIL']);

/** Said of one connection, not passed on (Node's own say how each side's body goes). */
const HOP = new Set(['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'proxy-connection']);
const passed = (headers) => Object.fromEntries(Object.entries(headers).filter(([name]) => !HOP.has(name.toLowerCase())));

/** `request` passed on to the AI's process as it is (its headers, its body, an answer that streams), with its token. */
function passOn(request, response, host) {
	const target = new URL(request.url ?? '/', host.url);
	const upstream = httpRequest(target, {
		method: request.method,
		headers: { ...passed(request.headers), [RPC_HEADER]: host.token },
	}, (answer) => {
		response.writeHead(answer.statusCode ?? 502, passed(answer.headers));
		response.flushHeaders?.();
		answer.pipe(response);
	});
	upstream.on('error', (error) => {
		if (!response.headersSent) {
			response.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
			// `code`: not reached at all (`ai-not-reached`: nothing of the request got there, so the page may send it again,
			// whatever it was), or lost on the way (`ai-no-answer`: it may have been taken; only a read is asked again).
			const code = REFUSED.has(/** @type {NodeJS.ErrnoException} */ (error).code ?? '') ? 'ai-not-reached' : 'ai-no-answer';
			response.end(JSON.stringify({ error: `RetainNote 的 AI 部分没有回应：${error.message}`, code })); // i18n-ignore: rare
		} else response.destroy(error);
	});
	// The page gone (an event stream closed): what was asked of the AI's process let go too.
	response.once('close', () => {
		if (!response.writableFinished) upstream.destroy();
	});
	request.pipe(upstream);
}
