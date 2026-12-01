import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { readSettings } from '@blog/kernel/settings-file.mjs';
import { t } from '@blog/i18n/index.mjs';
import { atomicWriteText } from '../files/atomic-write.mjs';
import { cheapReady, noCheapSaid } from '../ai/cheap-model.mjs';

/**
 * What 每天简报 (daily-brief.mjs) and 论文推荐 (interest-finder.mjs) share: run once a day (or a week) at a time
 * the author set, or at the first chance after it (the Mac asleep then, the RetainNote closed) — once, however many were
 * missed; a run that failed tried again an hour on; by hand too. Asked only of the cheap model the author chose
 * (cheap-model.mjs askCheap; 自动: DeepSeek's fast one with a DeepSeek key); none, nothing done. The last run and what each
 * keeps between runs in a JSON beside the conversations (chats/: the author's, out of git), as memory-dream.mjs does.
 */

/** How often it looks whether a run is due; the first look a while after the server starts. */
const CHECK_EVERY = 10 * 60_000;
const FIRST_CHECK = 90_000;
/** A run that failed is tried again after this, not at every look. */
const RETRY_AFTER = 60 * 60_000;

/** `HH:MM` as a time of day; what is not one, null. */
export function timeOf(text) {
	const found = /^\s*(\d{1,2}):(\d{2})\s*$/u.exec(String(text ?? ''));
	if (!found) return null;
	const [hour, minute] = [Number(found[1]), Number(found[2])];
	return hour < 24 && minute < 60 ? { hour, minute } : null;
}

/** A day as the files are named (2026-11-22), in this machine's time. */
export const dayOf = (ms) => {
	const date = new Date(ms);
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

/**
 * The last time a run was due, at `now` or before: today's `at` (yesterday's, before it), or, `every` week, the last
 * `weekday` (0 Sunday … 6 Saturday) at `at`.
 * @param {number} now
 * @param {{ at: { hour: number, minute: number }, every?: 'day' | 'week', weekday?: number }} when
 */
export function lastDue(now, { at, every = 'day', weekday = 1 }) {
	const date = new Date(now);
	const back = every === 'week' ? (date.getDay() - weekday + 7) % 7 : 0;
	let due = new Date(date.getFullYear(), date.getMonth(), date.getDate() - back, at.hour, at.minute).getTime();
	if (due > now) due = new Date(date.getFullYear(), date.getMonth(), date.getDate() - back - (every === 'week' ? 7 : 1), at.hour, at.minute).getTime();
	return due;
}

/** `text` at most `most` characters, … where it was cut. */
export const cut = (text, most) => {
	const value = String(text ?? '').trim();
	return value.length > most ? `${value.slice(0, most - 1).trimEnd()}…` : value;
};

/**
 * @typedef {{ started: number, ended: number | null, trigger: 'schedule' | 'manual', status: string, error: string, [more: string]: unknown }} Run
 * @typedef {(import('../ai/cheap-model.mjs').CheapReady & { settings: Record<string, any> }) | null} Model the cheap model, with the settings it is asked by (askCheap)
 * @typedef {{ on: boolean, model: Model, at: { hour: number, minute: number }, every?: 'day' | 'week', weekday?: number }} Plan
 */

/**
 * A run of something, once at its time: a subclass says when (`plan`) and what (`work`).
 */
export class ScheduledRun {
	#timer = null;
	#first = null;
	/** The run going on (one at a time). */
	#running = null;
	/** Changes to the state file, one after another. */
	#queue = Promise.resolve();

	/**
	 * @param {{ settingsFile: string, file: string, localOnly?: boolean, now?: () => number, checkEvery?: number }} options
	 * `file`: the state (the last run, what is kept between runs); `localOnly`: a model asked only at an address of this
	 * machine (the browser tests' server: a key a test typed is never tried on the real service); `now`: for tests
	 */
	constructor({ settingsFile, file, localOnly = false, now = Date.now, checkEvery = CHECK_EVERY }) {
		this.settingsFile = settingsFile;
		this.file = file;
		this.localOnly = localOnly;
		this.now = now;
		this.checkEvery = checkEvery;
	}

	/** The settings as saved. */
	async settingsNow() {
		return readSettings(this.settingsFile).catch(() => ({}));
	}

	/**
	 * The cheap model of `settings` (cheapReady's), with them (asked by askCheap); none, or one not of this machine on a
	 * test server: null.
	 * @returns {Model}
	 */
	modelOf(settings) {
		const ready = cheapReady(settings, { localOnly: this.localOnly });
		return ready.ready ? { ...ready, settings } : null;
	}

	/** Whether it is on, the model, when. @returns {Promise<Plan>} */
	async plan() {
		throw new Error('plan() not written');
	}

	/** What a run does with `model`, its record (`run`) changed in place: its `status`, what it found. */
	async work(model, run) {
		throw new Error('work() not written');
	}

	/** A name for the logs. */
	get label() {
		return 'run';
	}

	/** What is kept: `lastRun` and what the subclass keeps. */
	async state() {
		try {
			const parsed = JSON.parse(await readFile(this.file, 'utf8'));
			return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
		} catch {
			return {};
		}
	}

	/** The state changed by `change` (in place), one change at a time; what `change` returns. */
	change(change) {
		const next = this.#queue.then(async () => {
			const state = await this.state();
			const result = await change(state);
			await mkdir(dirname(this.file), { recursive: true });
			await atomicWriteText(this.file, `${JSON.stringify(state, null, '\t')}\n`);
			return result;
		});
		this.#queue = next.catch(() => {});
		return next;
	}

	get running() {
		return Boolean(this.#running);
	}

	/** Begins looking whether a run is due: a while after the server starts, then every `checkEvery`. */
	start() {
		const look = () => void this.tick().catch((error) => console.warn(`[retainnote] ${this.label}: ${error instanceof Error ? error.message : error}`));
		this.#first = setTimeout(look, Math.min(FIRST_CHECK, this.checkEvery));
		this.#first.unref?.();
		this.#timer = setInterval(look, this.checkEvery);
		this.#timer.unref?.();
	}

	stop() {
		clearTimeout(this.#first);
		clearInterval(this.#timer);
		this.#first = this.#timer = null;
	}

	/**
	 * A run, if one is due: on, a model there, and none begun since it was last due (a failed one tried again an hour
	 * on). Missed several times (the Mac asleep for days): once. The run's record, or null.
	 */
	async tick() {
		if (this.#running) return null;
		const plan = await this.plan();
		if (!plan.on || !plan.model) return null;
		const now = this.now();
		const last = (await this.state()).lastScheduled ?? null;
		const due = lastDue(now, plan);
		if (last && last.started >= due && !(last.status === 'failed' && now - last.started >= RETRY_AFTER)) return null;
		return this.#claim('schedule', plan.model);
	}

	/** A run by hand, waited for (refused for want of a model). A run going on: that one. */
	async run() {
		if (this.#running) return this.#running;
		return this.#claim('manual', await this.#modelOrRefuse());
	}

	/** A run by hand from the page: begun (refused for want of a model), not waited for. */
	async begin() {
		if (!this.#running) void this.#claim('manual', await this.#modelOrRefuse()).catch(() => {});
	}

	/** Once a run going on is over (tests, the page). */
	async settled() {
		await this.#running?.catch(() => {});
	}

	async #modelOrRefuse() {
		const { model } = await this.plan();
		if (!model) throw Object.assign(new Error(noCheapSaid()), { statusCode: 400 });
		return model;
	}

	#claim(trigger, model) {
		this.#running ??= this.#run(model, trigger).finally(() => {
			this.#running = null;
		});
		return this.#running;
	}

	async #run(model, trigger) {
		/** @type {Run} */
		const run = { started: this.now(), ended: null, trigger, status: 'running', error: '' };
		await this.change((state) => {
			state.lastRun = run;
		});
		try {
			await this.work(model, run);
		} catch (error) {
			run.status = 'failed';
			run.error = error instanceof Error ? error.message : String(error);
		}
		run.ended = this.now();
		await this.change((state) => {
			state.lastRun = run;
			// The schedule goes by the last run it began (one by hand meanwhile does not put the next one off).
			if (trigger === 'schedule') state.lastScheduled = { started: run.started, status: run.status };
		});
		return run;
	}
}
