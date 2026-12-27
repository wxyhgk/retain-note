import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, delimiter, dirname, join } from 'node:path';
import { t } from '@blog/i18n/index.mjs';

/**
 * Work the RetainNote does in the background, the page told how it goes: a PDF
 * read by an OCR service. Each is a task: what it is, which article it is for, its state
 * (running, done, failed, cancelled), what it has written (its log, the last
 * `LOG_KEPT` characters of it), and, once it is over, what came of it. A
 * task can be cancelled; what it runs is stopped with it.
 *
 * Tasks live as long as the server: the last `KEPT` that are over are kept to
 * be looked at, and the page follows them all as events (`subscribe`).
 */

const LOG_KEPT = 200_000;
const KEPT = 50;
const STORE_VERSION = 1;
const STORE_LIMIT = 24 * 1024 * 1024;
const RESULT_LIMIT = 256 * 1024;

/**
 * @typedef {'running' | 'done' | 'failed' | 'cancelled' | 'interrupted'} TaskState
 * @typedef {{ id: string, kind: string, title: string, slug: string | null, state: TaskState, started: number, ended: number | null, log: string, error: string | null, result: unknown }} Task
 * @typedef {{ log(text: string): void, signal: AbortSignal }} TaskContext
 */

export class Tasks {
	#queue;
	#stateFile;
	#persistError;
	ready;

	constructor({ stateFile, warn = () => {}, previous = null } = {}) {
		// The callbacks of jobs already running still write into the same queue.
		this.#queue = previous?.handoff() ?? {
			tasks: new Map(), listeners: new Set(), controllers: new Map(), next: 1,
			writeQueue: Promise.resolve(), persistTimer: null, writeBlocked: false,
		};
		this.#stateFile = stateFile;
		this.#persistError = warn;
		this.ready = previous?.ready ?? this.#restore();
	}

	handoff() { return this.#queue; }

	/** Every task, newest first, without their logs (`get` has them). */
	list() {
		return [...this.#queue.tasks.values()].reverse().map(({ log, ...task }) => ({ ...task, logSize: log.length }));
	}

	/** @returns {Task | null} */
	get(id) {
		return this.#queue.tasks.get(id) ?? null;
	}

	/**
	 * Starts `run` as a task; what it returns is the task's result, what it throws its error.
	 * @param {{ kind: string, title: string, slug?: string | null }} what
	 * @param {(context: TaskContext) => Promise<unknown>} run
	 * @returns {Task}
	 */
	start({ kind, title, slug = null }, run) {
		const id = `task-${Date.now().toString(36)}-${this.#queue.next++}`;
		/** @type {Task} */
		const task = { id, kind, title, slug, state: 'running', started: Date.now(), ended: null, log: '', error: null, result: null };
		this.#queue.tasks.set(id, task);
		const controller = new AbortController();
		this.#queue.controllers.set(id, controller);
		this.#emit({ type: 'task', task: this.#summary(task) });
		const log = (text) => {
			if (!text) return;
			task.log = (task.log + text).slice(-LOG_KEPT);
			this.#emit({ type: 'log', id, text });
			this.#schedulePersist();
		};
		void (async () => {
			try {
				await this.ready;
				await this.#persist();
				task.result = (await run({ log, signal: controller.signal })) ?? null;
				task.state = controller.signal.aborted ? 'cancelled' : 'done';
			} catch (error) {
				task.state = controller.signal.aborted ? 'cancelled' : 'failed';
				task.error = controller.signal.aborted ? null : error instanceof Error ? error.message : String(error);
			} finally {
				task.ended = Date.now();
				this.#queue.controllers.delete(id);
				this.#emit({ type: 'task', task: this.#summary(task) });
				this.#forgetOld();
				await this.#persist();
			}
		})();
		return task;
	}

	/** Stops a running task; whether there was one. */
	cancel(id) {
		const controller = this.#queue.controllers.get(id);
		if (!controller) return false;
		controller.abort();
		return true;
	}

	/** Calls `listener` with each change: `{ type: 'task', task }` (without its log) or `{ type: 'log', id, text }`. */
	subscribe(listener) {
		this.#queue.listeners.add(listener);
		return () => this.#queue.listeners.delete(listener);
	}

	#summary({ log, ...task }) {
		return { ...task, logSize: log.length };
	}

	#emit(event) {
		for (const listener of this.#queue.listeners) listener(event);
	}

	#forgetOld() {
		const over = [...this.#queue.tasks.values()].filter((task) => task.state !== 'running');
		for (const task of over.slice(0, Math.max(0, over.length - KEPT))) this.#queue.tasks.delete(task.id);
	}

	async #restore() {
		if (!this.#stateFile) return;
		let source;
		try {
			source = await readFile(this.#stateFile, 'utf8');
		} catch (error) {
			if (error?.code !== 'ENOENT') {
				this.#queue.writeBlocked = true;
				this.#persistError(`task history could not be read: ${error.message}`);
			}
			return;
		}
		if (Buffer.byteLength(source) > STORE_LIMIT) {
			this.#queue.writeBlocked = true;
			this.#persistError('task history exceeded the size limit and was ignored');
			return;
		}
		let parsed;
		try {
			parsed = JSON.parse(source);
		} catch (error) {
			this.#queue.writeBlocked = true;
			this.#persistError(`task history is invalid JSON: ${error.message}`);
			return;
		}
		if (!parsed || parsed.version !== STORE_VERSION || !Array.isArray(parsed.tasks)) {
			this.#queue.writeBlocked = true;
			this.#persistError('task history has an unsupported format and was ignored');
			return;
		}
		for (const saved of parsed.tasks.slice(-KEPT)) {
			if (!this.#validSavedTask(saved)) continue;
			this.#queue.next = Math.max(this.#queue.next, Number(saved.id.slice(saved.id.lastIndexOf('-') + 1)) + 1);
			const task = { ...saved, log: saved.log.slice(-LOG_KEPT) };
			if (task.state === 'running') {
				task.state = 'interrupted';
				task.ended = Date.now();
				task.error = t('服务重启时任务仍在运行，已标记为中断；不会自动重新执行');
			}
			this.#queue.tasks.set(task.id, task);
		}
		this.#schedulePersist();
	}

	#validSavedTask(task) {
		return task && typeof task === 'object'
			&& typeof task.id === 'string' && /^task-[a-z0-9]+-\d+$/u.test(task.id)
			&& typeof task.kind === 'string' && typeof task.title === 'string'
			&& (task.slug === null || typeof task.slug === 'string')
			&& ['running', 'done', 'failed', 'cancelled', 'interrupted'].includes(task.state)
			&& Number.isFinite(task.started)
			&& (task.ended === null || Number.isFinite(task.ended))
			&& typeof task.log === 'string'
			&& (task.error === null || typeof task.error === 'string');
	}

	#schedulePersist() {
		if (!this.#stateFile || this.#queue.persistTimer) return;
		this.#queue.persistTimer = setTimeout(() => {
			this.#queue.persistTimer = null;
			void this.#persist();
		}, 200);
		this.#queue.persistTimer.unref?.();
	}

	#persist() {
		if (!this.#stateFile || this.#queue.writeBlocked) return Promise.resolve();
		const tasks = [...this.#queue.tasks.values()].map((task) => {
			let result = null;
			try {
				const encoded = JSON.stringify(task.result ?? null);
				if (encoded !== undefined && Buffer.byteLength(encoded) <= RESULT_LIMIT) result = JSON.parse(encoded);
			} catch {
				// Results that cannot be represented as bounded JSON remain available in memory only.
			}
			return { ...task, result };
		}).slice(-KEPT);
		const source = `${JSON.stringify({ version: STORE_VERSION, tasks })}\n`;
		if (Buffer.byteLength(source) > STORE_LIMIT) {
			this.#persistError('task history exceeded the size limit and was not saved');
			return Promise.resolve();
		}
		const write = this.#queue.writeQueue.catch(() => {}).then(async () => {
			await mkdir(dirname(this.#stateFile), { recursive: true });
			const temporary = `${this.#stateFile}.${randomUUID()}.tmp`;
			try {
				await writeFile(temporary, source, { mode: 0o600 });
				await rename(temporary, this.#stateFile);
			} catch (error) {
				await rm(temporary, { force: true }).catch(() => {});
				throw error;
			}
		});
		this.#queue.writeQueue = write;
		return write.catch((error) => this.#persistError(`task history could not be saved: ${error.message}`));
	}

	async flush() {
		clearTimeout(this.#queue.persistTimer);
		this.#queue.persistTimer = null;
		await this.#persist();
		await this.#queue.writeQueue.catch(() => {});
	}
}

/** Process groups of the programs running for tasks, each with how long it is given to stop: ended with the server, however it ends. */
const running = new Map();

/** How long a program stopped is given to end before it is killed, in ms. */
const STOP_GRACE = 5000;

/** Sends a process group a signal; false when it is over already. */
function signalGroup(group, signal) {
	try {
		// No process groups on Windows: taskkill /T takes the tree with it, and only /F reaches a windowless process.
		if (process.platform === 'win32') {
			spawn('taskkill', ['/PID', String(group), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).unref?.();
			return true;
		}
		process.kill(-group, signal);
		return true;
	} catch {
		return false;
	}
}

/**
 * Ends every program the tasks started (the server going away): stopped at once, and killed after their grace if
 * still there. A stop alone is not enough: bash (macOS's /bin/sh) loses a SIGTERM that comes between starting a
 * program and running it, and the program then runs on (one time in ten, tried: a script's `sleep 30` stopped as it
 * began ran its 30 seconds). Returns the groups stopped, with the longest grace among them.
 */
export function stopAllPrograms(signal = 'SIGTERM') {
	const groups = [...running].filter(([group]) => signalGroup(group, signal));
	const grace = Math.max(0, ...groups.map(([, wait]) => wait));
	if (signal !== 'SIGKILL' && groups.length) {
		const killer = setTimeout(() => {
			for (const [group] of groups) signalGroup(group, 'SIGKILL');
		}, grace);
		killer.unref();
	}
	return { groups: groups.map(([group]) => group), grace };
}

/**
 * The server ending: what it stopped is killed after their grace by a program of its own, since no timer of the
 * server's runs once it has gone.
 */
function stopAllAndKillLater() {
	const { groups, grace } = stopAllPrograms();
	if (!groups.length) return;
	try {
		spawn('/bin/sh', ['-c', `sleep ${grace / 1000}; kill -9 -- ${groups.map((group) => `-${group}`).join(' ')} 2>/dev/null`], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
	} catch {
		// Nothing more can be done as the server goes.
	}
}

/**
 * A process group the RetainNote started otherwise (an AI's conversation, @blog/agents/agent-sessions.mjs): ended with the server
 * too. Returns how to let it go once it has ended.
 */
export function endWithServer(group, grace = STOP_GRACE) {
	watchExit();
	running.set(group, grace);
	return () => running.delete(group);
}

let watching = false;

/**
 * The programs are in process groups of their own (so a stop takes what they started too), which a Ctrl+C in the
 * terminal does not reach: they are ended when the server ends, by a signal or otherwise. A signal is then let do
 * what it did (exit) unless something else listens for it.
 */
function watchExit() {
	if (watching) return;
	watching = true;
	process.once('exit', () => stopAllAndKillLater());
	for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
		const ended = () => {
			stopAllAndKillLater();
			if (process.listenerCount(name) === 0) process.kill(process.pid, name);
		};
		process.once(name, ended);
	}
}

/** Shells that run `exec "$@"` as sh does; another (fish, nushell) has a program run by sh instead. */
const POSIX_SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'mksh', 'yash']);

/** The login shell that starts a program as the author's terminal would find it, and how. */
export function loginShell(shell = process.env.SHELL || '/bin/zsh') {
	const wanted = POSIX_SHELLS.has(basename(shell)) ? shell : '/bin/sh';
	if (process.platform !== 'win32' || existsSync(wanted)) return wanted;
	// No /bin/sh on Windows: Git for Windows' sh runs the same `exec "$@"` shape.
	const candidates = [
		...String(process.env.PATH ?? '').split(delimiter).filter(Boolean).map((folder) => join(folder, 'sh.exe')),
		'C:\\Program Files\\Git\\bin\\sh.exe',
		'C:\\Program Files\\Git\\usr\\bin\\sh.exe',
	];
	return candidates.find((candidate) => existsSync(candidate)) ?? wanted;
}

/**
 * Runs a program for a task, its output into the task's log, stopped (with
 * what it started) when the task is cancelled: asked to end, then killed if
 * it has not after a few seconds. Started through a login shell, so it is
 * found as the author's terminal finds it; `argv` goes to it as it is, no
 * word of it read by the shell. Rejects when it fails or is stopped.
 * @param {string[]} argv
 * @param {{ cwd: string, env?: Record<string, string>, log: (text: string) => void, signal: AbortSignal, shell?: string, grace?: number }} options
 */
export function runProgram(argv, { cwd, env = {}, log, signal, shell = process.env.SHELL || '/bin/zsh', grace = STOP_GRACE }) {
	return new Promise((resolve, reject) => {
		if (signal.aborted) return reject(new Error(t('已取消')));
		watchExit();
		const child = spawn(loginShell(shell), ['-lc', 'exec "$@"', 'retainnote-task', ...argv], {
			cwd,
			env: { ...process.env, ...env },
			stdio: ['ignore', 'pipe', 'pipe'],
			// Its own process group: stopping it stops what it started too.
			detached: true,
			windowsHide: true,
		});
		if (child.pid) running.set(child.pid, grace);
		const decoder = (stream) => {
			stream.setEncoding('utf8');
			stream.on('data', log);
			stream.on('error', () => {});
		};
		decoder(child.stdout);
		decoder(child.stderr);
		let killer = null;
		const kill = (name) => {
			try {
				if (process.platform === 'win32') spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).unref?.();
				else process.kill(-child.pid, name);
			} catch {
				// Over already.
			}
		};
		const stop = () => {
			kill('SIGTERM');
			killer = setTimeout(() => kill('SIGKILL'), grace);
			killer.unref?.();
		};
		const over = () => {
			signal.removeEventListener('abort', stop);
			clearTimeout(killer);
			running.delete(child.pid);
		};
		signal.addEventListener('abort', stop, { once: true });
		child.on('error', (error) => {
			over();
			reject(error);
		});
		let settled = false;
		const finish = (code, killed) => {
			if (settled) return;
			settled = true;
			over();
			if (signal.aborted) reject(new Error(t('已取消')));
			else if (code === 0) resolve();
			else reject(new Error(killed ? t('被信号 {killed} 结束', { killed }) : t('退出码 {code}', { code })));
		};
		child.on('close', finish);
		// Windows: a killed tree can leave the stdio pipes held by a dying descendant, so `close` may never fire; `exit` is the reliable settlement there.
		if (process.platform === 'win32') child.on('exit', finish);
	});
}

/**
 * A command line as its words, as a shell would split it (quotes kept
 * together, a backslash escaping the next character, in double quotes only
 * `$`, `` ` ``, `"` and itself; words apart by spaces, tabs and new lines,
 * not by a full-width space), but nothing run or expanded: for the commands
 * the author sets (agent-settings.mjs).
 * @returns {string[]}
 */
export function commandWords(line) {
	const words = [];
	let word = null;
	let quote = null;
	for (let index = 0; index < line.length; index += 1) {
		const character = line[index];
		if (quote) {
			if (character === quote) quote = null;
			else if (character === '\\' && quote === '"' && /[$`"\\]/u.test(line[index + 1] ?? '')) word += line[++index];
			else word += character;
		} else if (character === '"' || character === "'") {
			quote = character;
			word ??= '';
		} else if (character === '\\' && index + 1 < line.length) {
			// Windows paths: a backslash before an ordinary character is a separator, not an escape.
			if (process.platform === 'win32' && !/[\s"'\\]/u.test(line[index + 1])) word = (word ?? '') + character;
			else word = (word ?? '') + line[++index];
		} else if (character === ' ' || character === '\t' || character === '\n') {
			if (word !== null) words.push(word);
			word = null;
		} else {
			word = (word ?? '') + character;
		}
	}
	if (quote) throw new Error(t('命令里的引号没有配对'));
	if (word !== null) words.push(word);
	return words;
}

/**
 * The program to run on this platform, as `{ file, args, env }`. On Windows a `.js` adapter (its shebang does not
 * run there), a node-shebang script, and a shell wrapper around `exec node <sibling>.mjs` (the test stand-ins, and
 * any agent installed as such a script) run through node instead; a `--version` echo wrapper answers through node
 * too. Elsewhere the file runs as it is, shebang and all.
 */
export function portableProgram(program, args = []) {
	const unchanged = { file: program, args, env: {} };
	if (process.platform !== 'win32' || typeof program !== 'string') return unchanged;
	// A bare command name (`npm`, `npx`): Windows spawn does not look up PATHEXT, so resolve it here first.
	if (!program.includes('/') && !program.includes('\\') && !/\.[^./\\]+$/u.test(program)) {
		for (const folder of String(process.env.PATH ?? '').split(delimiter).filter(Boolean)) {
			for (const extension of ['.exe', '.cmd', '.bat']) {
				const candidate = join(folder, program + extension);
				if (existsSync(candidate)) return portableProgram(candidate, args);
			}
		}
		return unchanged;
	}
	if (/\.[cm]?js$/iu.test(program)) return { file: process.execPath, args: [program, ...args], env: {} };
	if (/\.(exe|com|cmd|bat)$/iu.test(program)) return unchanged;
	let head = '';
	try {
		head = readFileSync(program, 'utf8').slice(0, 8192);
	} catch {
		return unchanged;
	}
	if (!head.startsWith('#!')) return unchanged;
	const shebang = head.split('\n')[0];
	if (/node/u.test(shebang)) return { file: process.execPath, args: [program, ...args], env: {} };
	if (!/(?:^|[\s/])(?:sh|bash|zsh)\s*$/u.test(shebang)) return unchanged;
	if (args[0] === '--version') {
		const echoed = /(?:^|\n)[ \t]*(?:echo|printf\s+"%s\\n")\s+(\d+\.\d+\.\d+[\w.+-]*)/u.exec(head);
		if (echoed) return { file: process.execPath, args: ['-e', `console.log(${JSON.stringify(echoed[1])})`], env: {} };
	}
	const pattern = /(?:^|\n)[ \t]*(?:([A-Za-z_][A-Za-z0-9_]*)=(\S+)[ \t]+)?exec[ \t]+node[ \t]+"?\$\(dirname[ \t]+"\$0"\)\/([^"\s]+)"?/gu;
	let chosen = null;
	let fallback = null;
	for (const match of head.matchAll(pattern)) {
		const before = head.slice(Math.max(0, match.index - 300), match.index);
		const guard = /\[\s*"?\$1"?\s*=\s*([^\]\s]+)\s*\]/.exec(before)?.[1]?.replaceAll('"', '');
		const entry = { match, guard, shifted: guard !== undefined && /\bshift\b/u.test(before.slice(before.lastIndexOf(']') + 1)) };
		if (guard === undefined) fallback = entry;
		else if (args[0] === guard) chosen = entry;
	}
	const picked = chosen ?? fallback;
	if (!picked) return unchanged;
	const rest = picked.shifted ? args.slice(1) : args;
	return {
		file: process.execPath,
		args: [join(dirname(program), picked.match[3]), ...rest],
		env: picked.match[1] ? { [picked.match[1]]: picked.match[2] } : {},
	};
}

/** Spawn `program` with `args`, through {@link portableProgram} on Windows (a `.cmd` shim through `cmd.exe`). */
export function spawnProgram(program, args = [], options = {}) {
	if (process.platform === 'win32') {
		const translated = portableProgram(program, args);
		const env = { ...options.env, ...translated.env };
		// A .cmd shim runs only through cmd: one pre-quoted command line through a shell (spawn's own joining splits a path with spaces).
		if (/\.(cmd|bat)$/iu.test(translated.file)) {
			const quote = (value) => (/[\s"&|<>^%]/u.test(value) ? `"${value.replaceAll('"', '\\"')}"` : value);
			return spawn([translated.file, ...translated.args].map(quote).join(' '), { ...options, env, windowsHide: true, shell: true });
		}
		if (translated.file !== program || Object.keys(translated.env).length) {
			return spawn(translated.file, translated.args, { ...options, env, windowsHide: true });
		}
	}
	return spawn(program, args, options);
}
