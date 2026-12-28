import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { t } from '@blog/i18n/index.mjs';
import { updateSettings } from '@blog/kernel/settings-file.mjs';
import { cheapChoice, cheapShown } from '../ai/cheap-model.mjs';
import { findService, protocolFor, servicesIn } from '../ai/ai-services.mjs';
import { atomicWriteText } from '../files/atomic-write.mjs';
import { dayOf, ScheduledRun, timeOf } from './scheduled-run.mjs';
import { findings, reportOf } from '../ai/trial/trial-report.mjs';
import { runTrial } from '../ai/trial/trial-run.mjs';
import { TRIAL_TASKS } from '../ai/trial/trial-tasks.mjs';

/**
 * AI 每天试用: once a day (off until the author turns it on), the RetainNote's AI does a few of the things an author asks of
 * it (trial-tasks.mjs), each in a made-up notebook of its own that is deleted after, never in the author's notes
 * (trial-child.mjs). What went wrong is done a second time; what goes wrong again is written into the day's report
 * (trial-report.mjs), kept on this machine in the RetainNote's cache (`.retainnote-cache/ai-trial/`, out of git), sent
 * nowhere.
 *
 * Asked of the cheap model, when that is a service with a key (an AI of the panel on an account of its own cannot be
 * started this way). At most DAY_TASKS things and DAY_TOKENS tokens a day.
 */

const DAY_TASKS = 3;
const DAY_TOKENS = 1_500_000;
/** How many days' reports are kept. */
const REPORTS_KEPT = 60;
/** A problem not met for this long is new again when it is. */
const FORGOTTEN = 60 * 86_400_000;
const REPORT = /^\d{4}-\d{2}-\d{2}\.md$/u;

/** The settings as saved, with the defaults: off, at 03:30. @returns {{ on: boolean, at: string }} */
export function trialSettingsOf(settings) {
	const saved = settings?.aiTrial && typeof settings.aiTrial === 'object' ? settings.aiTrial : {};
	return { on: saved.on === true, at: timeOf(saved.at) ? saved.at : '03:30' };
}

/** The service the cheap model is of, as pi takes it, `model` its only choice; none pi can use: null. */
export function trialService(settings, model) {
	const { services } = servicesIn(settings ?? {});
	const choice = cheapChoice(settings);
	const service = choice.use === 'service' ? findService(services, choice.service) : choice.use === 'auto' ? services.find((entry) => entry.preset === 'deepseek' && entry.apiKey) : null;
	return service && protocolFor('pi', service) ? { ...service, model, models: [model], extraModels: [], hidden: [], kinds: null } : null;
}

export class DailyTrial extends ScheduledRun {
	#ending = new AbortController();

	/**
	 * @param {{ settingsFile: string, folder: string, localOnly?: boolean, now?: () => number, checkEvery?: number, tasks?: import('../ai/trial/trial-tasks.mjs').TrialTask[], run?: typeof runTrial }} options
	 * `folder`: the reports (`<day>.md`), what each day's rest on (`<day>.json`) and the state; `run`: for tests
	 */
	constructor({ settingsFile, folder, localOnly = false, now = Date.now, checkEvery, tasks = TRIAL_TASKS, run = runTrial }) {
		super({ settingsFile, file: join(folder, 'state.json'), localOnly, now, checkEvery });
		this.folder = folder;
		this.tasks = tasks;
		this.runTrial = run;
	}

	get label() {
		return t('AI 每天试用');
	}

	/** The cheap model, when it is of a service pi can use. */
	modelOf(settings) {
		const ready = super.modelOf(settings);
		return ready?.via === 'api' && trialService(settings, ready.model) ? ready : null;
	}

	async plan() {
		const settings = await this.settingsNow();
		const own = trialSettingsOf(settings);
		return { on: own.on, model: this.modelOf(settings), at: /** @type {{ hour: number, minute: number }} */ (timeOf(own.at)), every: /** @type {const} */ ('day') };
	}

	async shown() {
		const settings = await this.settingsNow();
		const { lastRun = null } = await this.state();
		return { ...trialSettingsOf(settings), model: cheapShown(this.modelOf(settings)), running: this.running, lastRun, latest: await this.latest() };
	}

	/** The settings changed: `on`, `at` (HH:MM). */
	async set(change = {}) {
		if (change.on !== undefined && typeof change.on !== 'boolean') throw Object.assign(new Error(t('要说开还是关')), { statusCode: 400 });
		if (change.at !== undefined && !timeOf(change.at)) throw Object.assign(new Error(t('时间要写成 08:00 这样')), { statusCode: 400 });
		await updateSettings(this.settingsFile, (settings) => ({
			...settings,
			aiTrial: { ...trialSettingsOf(settings), ...(change.on !== undefined ? { on: change.on } : {}), ...(change.at !== undefined ? { at: change.at.trim().padStart(5, '0') } : {}) },
		}));
		return this.shown();
	}

	async #reports() {
		return (await readdir(this.folder).catch(() => [])).filter((name) => REPORT.test(name)).sort();
	}

	/** The latest report (its day and text), or null. */
	async latest() {
		const name = (await this.#reports()).at(-1);
		const text = name ? await readFile(join(this.folder, name), 'utf8').catch(() => null) : null;
		return name && text !== null ? { date: name.slice(0, 10), text } : null;
	}

	/** No more looked for; one going on ended, its process with it. */
	stop() {
		super.stop();
		this.#ending.abort(new Error(t('RetainNote 关了')));
		this.#ending = new AbortController();
	}

	async work(model, run) {
		const { signal } = this.#ending;
		const service = trialService(model.settings, model.model);
		if (!service) throw new Error(t('这个模型试用不了：要一个填了 key 的服务'));
		const state = await this.state();
		const done = state.done ?? {};
		// The longest undone first: all of them in turn.
		const today = [...this.tasks].sort((a, b) => (done[a.id] ?? 0) - (done[b.id] ?? 0)).slice(0, DAY_TASKS);
		let tokens = 0;
		const once = async (task) => {
			const result = await this.runTrial({ task: task.id, service, signal });
			tokens += result.spent.total;
			// The service's failure (its key, its limit, the network), not the RetainNote's: no more asked of it today.
			if (result.error) throw new Error(result.error);
			return result;
		};
		const tried = [];
		for (const task of today) {
			if (tokens >= DAY_TOKENS) break;
			const first = await once(task);
			const second = findings(task, first).length && tokens < DAY_TOKENS ? await once(task) : null;
			tried.push({ task, first, second });
		}
		const date = dayOf(run.started);
		const known = Object.fromEntries(Object.entries(state.known ?? {}).filter(([, seen]) => run.started - seen.last < FORGOTTEN));
		const report = reportOf({ date, model: `${model.name} · ${model.model}`, tried, known, skipped: today.length - tried.length });
		await mkdir(dirname(this.file), { recursive: true });
		await atomicWriteText(join(this.folder, `${date}.json`), `${JSON.stringify(tried.map(({ task, first, second }) => ({ task: task.id, first, second })), null, '\t')}\n`);
		await atomicWriteText(join(this.folder, `${date}.md`), report.text);
		await this.change((kept) => {
			kept.done = { ...kept.done, ...Object.fromEntries(tried.map(({ task }) => [task.id, run.started])) };
			for (const problem of report.still) known[problem.key] = { ...known[problem.key], last: run.started };
			for (const problem of report.told) known[problem.key] = { what: problem.what, first: run.started, last: run.started };
			kept.known = known;
		});
		for (const name of (await this.#reports()).slice(0, -REPORTS_KEPT)) for (const file of [name, name.replace(/\.md$/u, '.json')]) await rm(join(this.folder, file), { force: true });
		Object.assign(run, { status: 'made', date, tried: tried.length, problems: report.told.length, still: report.still.length, tokens });
	}
}
