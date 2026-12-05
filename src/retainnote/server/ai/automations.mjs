import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rm, stat } from 'node:fs/promises';
import { dirname } from 'node:path';

import { t } from '@blog/i18n/index.mjs';
import { atomicWriteText } from '../files/atomic-write.mjs';
import { nextRun, ruleOf } from './schedule.mjs';

/** How often the tasks due are looked for (as ReinAgent does: a run is at most this late). */
export const POLL_EVERY = 20_000;
/** The runs kept of each task, the latest. */
const RUNS_KEPT = 30;
/** A run claimed this much after it was due was missed (the RetainNote closed then), not just late by a poll. */
const MISSED_AFTER = 2 * 60_000;
/** A lock left this long is one a process left behind (holding it takes milliseconds). */
const LOCK_STALE = 15_000;
const LOCK_TRIES = 400;
const NAME_MAX = 80;
const PROMPT_MAX = 20_000;

/**
 * @typedef {'running' | 'succeeded' | 'failed' | 'stopped' | 'skipped'} RunStatus
 * @typedef {{ id: string, name: string, prompt: string, agent: string, options: Record<string, string>, rule: import('./schedule.mjs').ScheduleRule, reuse: boolean, enabled: boolean, conversationId: string | null, created: number, updated: number, nextRunAt: number | null, lastRunAt: number | null, timer?: { conversation: string, setAt: number, watch?: { slug: string, subtree: boolean, quiet: number, pending: string[] } } }} Automation
 *   `timer`: an AI's own (set_timer), run in the conversation it was set in; `timer.watch`: a page it watches
 *   (watch_page), `pending` the pages changed since its last run
 * @typedef {{ id: string, task: string, trigger: 'schedule' | 'manual', due: number | null, missed: boolean, started: number, ended: number | null, status: RunStatus, error: string, conversationId: string | null, owner: string, pid: number, quiet?: boolean }} AutomationRun
 * @typedef {{ status: RunStatus, error?: string, answer?: string, quiet?: boolean, pause?: boolean }} RunOutcome what the AI
 *   answered, and whether that said there was nothing worth telling ([quiet]: automation-dispatch.mjs); `pause`: the
 *   task not to be run again as it is (paused)
 * @typedef {(task: Automation, run: AutomationRun, started: (conversationId: string) => Promise<void>) => Promise<RunOutcome>} Dispatch
 *   tells the AI the task's prompt (in its conversation, or a new one), saying which conversation it is (`started`)
 *   once it is begun; resolves when the AI's turn is over, with how it went
 */

/**
 * 定时任务: prompts the author has an AI told at set times (every morning: 「看看 ChemRxiv 上新的论文」), kept in
 * chats/automations.json beside the conversations they go on in, each with its runs (the latest kept). The server
 * looks for those due every POLL_EVERY; each is claimed before it is dispatched: under a lock on the file, it is read
 * again, its run written down as running and its next time moved on, so no run is dispatched twice, even by two
 * servers at once. One due long ago (the RetainNote was closed then) runs once, not once for every time it missed: its
 * next time is counted from now. Runs still marked running when a server starts (the one that ran them gone) are
 * stopped.
 *
 * Ideas from ReinAgent's automation.rs (claimed, then dispatched; a poll every 20 s; runs left running stopped on
 * start; one conversation gone on with by every run); the code is the RetainNote's own.
 */
export class Automations {
	/** This server's: its runs are its own, not left behind by another. */
	owner = randomUUID();
	#timer = null;
	#stopped = true;
	/** Runs dispatched and not over (settled() waits for them). */
	#going = new Set();
	/** This process's changes, one after another (each also takes the file's lock, for other processes). */
	#queue = Promise.resolve();

	/**
	 * @param {{ file: string, dispatch: Dispatch, now?: () => number, pollEvery?: number, alive?: (pid: number) => boolean, ended?: ((task: Automation, run: AutomationRun, outcome: RunOutcome) => void) | null }} options
	 * `now`: the clock (tests give theirs); `alive`: whether the process `pid` still runs (its runs are not stopped then);
	 * `ended`: told of each run dispatched once it is over and written down (主动告诉你: automation-notices.mjs)
	 */
	constructor({ file, dispatch, now = Date.now, pollEvery = POLL_EVERY, alive = processAlive, ended = null }) {
		this.file = file;
		this.dispatch = dispatch;
		this.ended = ended;
		this.now = now;
		this.pollEvery = pollEvery;
		this.alive = alive;
	}

	/** The tasks, the newest first, each with its runs (the latest first). */
	async list() {
		const { tasks, runs } = await this.#read();
		return {
			tasks: tasks
				.slice()
				.sort((a, b) => b.created - a.created)
				.map((task) => shown(task, runs)),
		};
	}

	async get(id) {
		const { tasks, runs } = await this.#read();
		const task = tasks.find((entry) => entry.id === id);
		if (!task) throw notFound();
		return shown(task, runs);
	}

	/**
	 * A new task, on (its first run the next time its rule says). `timer`: an AI's own (set_timer, timer-tools.mjs), run
	 * in its conversation (`timer.conversation`); `admit`: checked under the file's lock with the tasks there (the
	 * limits on an AI's timers), throwing to refuse it.
	 * @param {any} asked
	 * @param {{ timer?: Automation['timer'] | null, admit?: ((tasks: Automation[]) => void) | null }} [own]
	 */
	async create(asked, { timer = null, admit = null } = {}) {
		const now = this.now();
		const task = { id: `${timer ? 'timer' : 'auto'}-${now.toString(36)}-${randomUUID().slice(0, 8)}`, ...fieldsOf(asked), enabled: true, conversationId: timer ? timer.conversation : null, created: now, updated: now, nextRunAt: null, lastRunAt: null, ...(timer ? { timer } : {}) };
		task.nextRunAt = nextRun(task.rule, now);
		await this.#change((data) => {
			admit?.(data.tasks);
			data.tasks.push(task);
		});
		return this.get(task.id);
	}

	/** A task changed: its next time counted again; another AI, or a new conversation each run, goes on in a new one. */
	async update(id, asked) {
		const now = this.now();
		await this.#change((data) => {
			const task = taskIn(data, id);
			const fields = fieldsOf({ ...task, ...asked });
			// An AI's timer stays its conversation's.
			if (!task.timer && (fields.agent !== task.agent || !fields.reuse)) task.conversationId = null;
			Object.assign(task, fields, { updated: now, nextRunAt: task.enabled ? nextRun(fields.rule, now) : null });
		});
		return this.get(id);
	}

	/**
	 * Pages changed (the blog watcher's `[{ slug }]`): each watch (an AI's watch_page: `timer.watch`, on) of one of them
	 * (or, `subtree`, of a page above one: `pages`, the pages with their parents) told it, due once they have been left
	 * alone its `quiet` minutes (every change puts that off again), unless its conversation is `busy` (its own turn:
	 * what it writes itself is not news to it). The watches told.
	 * @param {Array<{ slug: string }>} changes
	 * @param {{ pages: () => Promise<Array<{ slug: string, parent?: string }>>, busy?: (conversationId: string) => boolean }} how
	 */
	async noted(changes, { pages, busy = () => false }) {
		if (!changes.length) return [];
		const watches = (await this.#read()).tasks.filter((task) => task.enabled && task.timer?.watch && !busy(task.timer.conversation));
		if (!watches.length) return [];
		const parents = new Map((await pages()).map((page) => [page.slug, page.parent ?? '']));
		const above = (slug) => {
			const found = [];
			for (let at = parents.get(slug); at && !found.includes(at); at = parents.get(at)) found.push(at);
			return found;
		};
		const hits = new Map();
		for (const task of watches) {
			const { slug, subtree } = task.timer.watch;
			const slugs = [...new Set(changes.map((change) => change.slug))].filter((changed) => changed === slug || (subtree && above(changed).includes(slug)));
			if (slugs.length) hits.set(task.id, slugs);
		}
		if (!hits.size) return [];
		const now = this.now();
		await this.#change((data) => {
			for (const task of data.tasks) {
				const slugs = hits.get(task.id);
				if (!slugs || !task.enabled || !task.timer?.watch) continue;
				const watch = task.timer.watch;
				watch.pending = [...new Set([...(watch.pending ?? []), ...slugs])].slice(-50);
				task.nextRunAt = now + watch.quiet * 60_000;
			}
		});
		return [...hits.keys()];
	}

	/** Paused (no runs till it is resumed), or resumed: its next time from now, the times passed meanwhile not run. */
	async pause(id, paused = true) {
		const now = this.now();
		await this.#change((data) => {
			const task = taskIn(data, id);
			task.enabled = !paused;
			task.nextRunAt = paused ? null : nextRun(task.rule, now);
			task.updated = now;
		});
		return this.get(id);
	}

	/** A task gone, with its runs (its conversations stay in chats/). */
	async remove(id) {
		await this.#change((data) => {
			taskIn(data, id);
			data.tasks = data.tasks.filter((task) => task.id !== id);
			data.runs = data.runs.filter((run) => run.task !== id);
		});
		return { id };
	}

	/** 立即运行: a run now, its next time as it was; refused while one of it is still running. */
	async runNow(id) {
		const claimed = await this.#change((data) => {
			const task = taskIn(data, id);
			if (data.runs.some((run) => run.task === id && run.status === 'running')) throw Object.assign(new Error(t('上一次还在运行：等它做完')), { statusCode: 409 });
			const run = this.#begin(data, task, 'manual', null);
			task.lastRunAt = run.started;
			return { task: { ...task }, run };
		});
		this.#dispatch(claimed.task, claimed.run);
		return claimed.run;
	}

	/**
	 * Begins looking for the tasks due: the runs another server left running stopped, those due now (missed while the
	 * RetainNote was closed) run at once, then every `pollEvery`.
	 */
	async start() {
		this.#stopped = false;
		await this.#change((data) => {
			for (const run of data.runs) {
				if (run.status !== 'running' || !this.#leftBehind(run)) continue;
				Object.assign(run, { status: 'stopped', ended: this.now(), error: t('RetainNote 关掉时它还在运行，没有做完') });
			}
		});
		if (this.#stopped) return;
		await this.tick().catch((error) => console.warn(`[retainnote] ${t('定时任务')}: ${error instanceof Error ? error.message : error}`));
		if (this.#stopped) return;
		this.#timer = setInterval(() => void this.tick().catch((error) => console.warn(`[retainnote] ${t('定时任务')}: ${error instanceof Error ? error.message : error}`)), this.pollEvery);
		this.#timer.unref?.();
	}

	stop() {
		this.#stopped = true;
		clearInterval(this.#timer);
		this.#timer = null;
	}

	/**
	 * The tasks due claimed, then dispatched: each claim written (its run, its next time) before any is dispatched.
	 * One whose last run is still going is not run again meanwhile (a run `skipped`). Returns the runs dispatched.
	 */
	async tick() {
		const now = this.now();
		const claimed = await this.#change((data) => {
			const due = [];
			for (const task of data.tasks) {
				if (!task.enabled || task.nextRunAt === null || task.nextRunAt > now) continue;
				const dueAt = task.nextRunAt;
				// From now: however many times it missed, one run.
				task.nextRunAt = nextRun(task.rule, now);
				task.lastRunAt = now;
				if (data.runs.some((run) => run.task === task.id && run.status === 'running')) {
					const run = this.#begin(data, task, 'schedule', dueAt);
					Object.assign(run, { status: 'skipped', ended: now, error: t('上一次还没做完，这一次跳过了') });
					continue;
				}
				// A watch's pages changed, told this run; gathered anew for the next.
				const told = structuredClone(task);
				if (task.timer?.watch) task.timer.watch.pending = [];
				due.push({ task: told, run: this.#begin(data, task, 'schedule', dueAt) });
			}
			return due;
		});
		for (const { task, run } of claimed) this.#dispatch(task, run);
		return claimed.map(({ run }) => run);
	}

	/** Once the runs dispatched are over (tests). */
	async settled() {
		while (this.#going.size) await Promise.allSettled([...this.#going]);
	}

	/** A run of `task` begun, written down as running (the latest kept). */
	#begin(data, task, trigger, due) {
		const now = this.now();
		/** @type {AutomationRun} */
		const run = { id: `run-${now.toString(36)}-${randomUUID().slice(0, 8)}`, task: task.id, trigger, due, missed: due !== null && now - due > MISSED_AFTER, started: now, ended: null, status: 'running', error: '', conversationId: null, owner: this.owner, pid: process.pid };
		data.runs.push(run);
		const own = data.runs.filter((entry) => entry.task === task.id);
		if (own.length > RUNS_KEPT) {
			const dropped = new Set(own.slice(0, own.length - RUNS_KEPT));
			data.runs = data.runs.filter((entry) => !dropped.has(entry));
		}
		return run;
	}

	/** A run's prompt told the AI; how it went written down once it is over. */
	#dispatch(task, run) {
		const started = (conversationId) =>
			this.#change((data) => {
				const kept = data.runs.find((entry) => entry.id === run.id);
				if (kept) kept.conversationId = conversationId;
				const own = data.tasks.find((entry) => entry.id === task.id);
				if (own?.reuse) own.conversationId = conversationId;
			});
		const going = (async () => {
			let outcome;
			try {
				outcome = await this.dispatch(task, run, started);
			} catch (error) {
				outcome = { status: 'failed', error: error instanceof Error ? error.message : String(error) };
			}
			const over = await this.#change((data) => {
				const kept = data.runs.find((entry) => entry.id === run.id);
				// Stopped meanwhile (another server started, thinking it left behind): as it ended after all.
				if (kept) Object.assign(kept, { status: outcome.status, error: outcome.error ?? '', ended: this.now(), ...(outcome.quiet ? { quiet: true } : {}) });
				// Not to be run again as it is (an AI's timer whose conversation is gone): paused.
				const own = outcome.pause ? data.tasks.find((entry) => entry.id === task.id) : null;
				if (own) Object.assign(own, { enabled: false, nextRunAt: null, updated: this.now() });
				return { ...run, ...kept };
			});
			try {
				this.ended?.(task, over, outcome);
			} catch (error) {
				console.warn(`[retainnote] ${t('定时任务')}: ${error instanceof Error ? error.message : error}`);
			}
		})().catch((error) => console.warn(`[retainnote] ${t('定时任务')}: ${error instanceof Error ? error.message : error}`));
		this.#going.add(going);
		void going.finally(() => this.#going.delete(going));
	}

	/** A run whose server is gone: not this one's, and its process not running (or this process: a server before it). */
	#leftBehind(run) {
		if (run.owner === this.owner) return false;
		return run.pid === process.pid || !this.alive(run.pid);
	}

	async #read() {
		let text;
		try {
			text = await readFile(this.file, 'utf8');
		} catch (error) {
			if (error?.code === 'ENOENT') return { tasks: [], runs: [] };
			throw error;
		}
		try {
			const data = JSON.parse(text);
			return { tasks: Array.isArray(data?.tasks) ? data.tasks : [], runs: Array.isArray(data?.runs) ? data.runs : [] };
		} catch {
			// Not written over: the author's tasks are in it.
			throw Object.assign(new Error(t('{file} 坏了，没有读懂：先修好或者移走它', { file: 'chats/automations.json' })), { statusCode: 500 });
		}
	}

	/** `change` made to the file, read again under its lock (other servers wait meanwhile); what it returns. */
	#change(change) {
		const done = this.#queue.then(() => this.#locked(change));
		this.#queue = done.catch(() => {});
		return done;
	}

	async #locked(change) {
		const lock = `${this.file}.lock`;
		await mkdir(dirname(this.file), { recursive: true });
		for (let tries = 0; ; tries += 1) {
			try {
				const handle = await open(lock, 'wx');
				await handle.writeFile(String(process.pid));
				await handle.close();
				break;
			} catch (error) {
				if (error?.code !== 'EEXIST') throw error;
				const held = await stat(lock).catch(() => null);
				if (held && Date.now() - held.mtimeMs > LOCK_STALE) {
					await rm(lock, { force: true });
					continue;
				}
				if (tries >= LOCK_TRIES) throw new Error(t('定时任务的文件一直被占着'));
				await new Promise((resolve) => setTimeout(resolve, 25));
			}
		}
		try {
			const data = await this.#read();
			const result = await change(data);
			await atomicWriteText(this.file, `${JSON.stringify({ tasks: data.tasks, runs: data.runs }, null, '\t')}\n`);
			return result;
		} finally {
			await rm(lock, { force: true });
		}
	}
}

/** What the page is shown of a task: it, its runs (the latest first), whether one is going. */
function shown(task, runs) {
	const own = runs.filter((run) => run.task === task.id).reverse();
	return { ...task, running: own.some((run) => run.status === 'running'), runs: own.map(({ owner, pid, ...run }) => (void owner, void pid, run)) };
}

/** A task's fields as asked (the page's): checked; the rule as it is kept (schedule.mjs). */
function fieldsOf(asked) {
	const refuse = (message) => Object.assign(new Error(message), { statusCode: 400 });
	const name = typeof asked?.name === 'string' ? asked.name.trim() : '';
	const prompt = typeof asked?.prompt === 'string' ? asked.prompt.trim() : '';
	const agent = typeof asked?.agent === 'string' ? asked.agent.trim() : '';
	if (!name) throw refuse(t('要给任务起个名字'));
	if ([...name].length > NAME_MAX) throw refuse(t('名字太长了（最多 {count} 个字）', { count: NAME_MAX }));
	if (!prompt) throw refuse(t('要写上让 AI 做什么'));
	if (prompt.length > PROMPT_MAX) throw refuse(t('要 AI 做的话太长了'));
	if (!agent) throw refuse(t('要选一个 AI'));
	const options = asked.options && typeof asked.options === 'object' ? Object.fromEntries(Object.entries(asked.options).filter(([key, value]) => typeof key === 'string' && typeof value === 'string' && value)) : {};
	return { name, prompt, agent, options, rule: ruleOf(asked.rule), reuse: asked.reuse !== false };
}

function taskIn(data, id) {
	const task = data.tasks.find((entry) => entry.id === id);
	if (!task) throw notFound();
	return task;
}

const notFound = () => Object.assign(new Error(t('没有这个定时任务')), { statusCode: 404 });

/** Whether the process `pid` runs (one of another user's counts as running). */
function processAlive(pid) {
	if (!Number.isInteger(pid) || pid <= 0) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return error?.code === 'EPERM';
	}
}
