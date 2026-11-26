import { t } from '@blog/i18n/index.mjs';

/**
 * Saying that calculations ended (done, failed, stopped) wherever they ran, the author away from them: their pages
 * hear of it as any change on disk (the server writes each run's run.json as it follows it: server/job-runs.mjs; the
 * RetainNote's one line of news tells every page of it). What is said and how often lives here, apart from the page's DOM;
 * job-watch.ts listens and says it.
 */

/** A run that ended: its job (`id`), its page, how it ended, and its job's name and molecule if it has them. */
export type JobEnded = { slug: string; id: string; run: string; state: 'done' | 'failed' | 'cancelled' | 'lost'; title: string; molecule: string; page: string };

const FINISHED = new Set(['done', 'failed', 'cancelled', 'lost']);

/** What one ended is called: its name, else its job's. */
const nameOf = (ended: JobEnded) => ended.title || ended.id;
const failed = (ended: JobEnded) => ended.state === 'failed' || ended.state === 'lost';

/**
 * A notice of runs that ended: one by how it went (计算完成), its name, molecule and page; several counted (3 个计算完成),
 * how many went each way when not all alike, and their names, a few.
 */
export function sayEnded(all: JobEnded[]): { title: string; body: string } {
	if (all.length === 1) {
		const [one] = all;
		const title = one.state === 'done' ? t('计算完成') : failed(one) ? t('计算失败') : t('计算已停止');
		return { title, body: [nameOf(one), one.molecule, one.page ? t('《{page}》', { page: one.page }) : ''].filter(Boolean).join(' · ') };
	}
	const count = all.length;
	const done = all.filter((each) => each.state === 'done').length;
	const wrong = all.filter(failed).length;
	const stopped = count - done - wrong;
	const names = all.slice(0, 3).map(nameOf).join('、') + (count > 3 ? t(' 等') : '');
	if (done === count) return { title: t('{count} 个计算完成', { count }), body: names };
	if (wrong === count) return { title: t('{count} 个计算失败', { count }), body: names };
	const ways = [done ? t('{count} 个完成', { count: done }) : '', wrong ? t('{count} 个失败', { count: wrong }) : '', stopped ? t('{count} 个停止', { count: stopped }) : ''].filter(Boolean).join(t('，'));
	return { title: t('{count} 个计算结束', { count }), body: t('{ways}：{names}', { ways, names }) };
}

/**
 * Runs ended, said together: those ending within `gather` ms of the first are said once (`say`), never sooner than
 * `quiet` ms after the last time; each time with all those ended since the author last looked (`seen`), so one notice
 * says how many there are now (3 个计算完成) rather than one more coming for each. A run is said once.
 */
export class JobNotices {
	#batch: JobEnded[] = [];
	#unseen: JobEnded[] = [];
	#said = new Set<string>();
	#cancel: (() => void) | null = null;
	#last = -Infinity;
	readonly #options: { gather: number; quiet: number; now(): number; schedule(run: () => void, ms: number): () => void; say(batch: JobEnded[], unseen: JobEnded[]): void };

	constructor({
		gather = 1500,
		quiet = 10_000,
		now = () => Date.now(),
		schedule = (run: () => void, ms: number) => {
			const timer = setTimeout(run, ms);
			return () => clearTimeout(timer);
		},
		say,
	}: { gather?: number; quiet?: number; now?(): number; schedule?(run: () => void, ms: number): () => void; say(batch: JobEnded[], unseen: JobEnded[]): void }) {
		this.#options = { gather, quiet, now, schedule, say };
	}

	add(ended: JobEnded): void {
		const key = `${ended.id}/${ended.run}`;
		if (this.#said.has(key)) return;
		this.#said.add(key);
		this.#batch.push(ended);
		this.#unseen.push(ended);
		if (this.#cancel) return;
		const { gather, quiet, now, schedule } = this.#options;
		this.#cancel = schedule(() => this.#flush(), Math.max(gather, this.#last + quiet - now()));
	}

	/** The author has looked (the window in front again): counted from nothing from now on. */
	seen(): void {
		this.#unseen = this.#unseen.filter((each) => this.#batch.includes(each));
	}

	dispose(): void {
		this.#cancel?.();
		this.#cancel = null;
	}

	#flush(): void {
		this.#cancel = null;
		this.#last = this.#options.now();
		const batch = this.#batch;
		this.#batch = [];
		if (batch.length) this.#options.say(batch, [...this.#unseen]);
	}
}

/** What run.json says of a run, as much as is needed here. */
export type RunSeen = { id: string; run: string; state: string; finished: string | null; title?: string; molecule?: string };

/**
 * The runs the page has seen and how they were, to tell an end from a file touched: a run is said to have ended when
 * it is seen over after being seen going, or seen over first with an end after the page was opened (it began before,
 * and its end was its first change since); once. Known by job and run, not by page: a page renamed takes its runs along.
 */
export class RunsFollowed {
	#states = new Map<string, string>();
	readonly #since: number;

	/** `since`: when the page was opened. */
	constructor({ since = Date.now() }: { since?: number } = {}) {
		this.#since = since;
	}

	/** Whether the run, as now seen, has just ended. */
	seen(_slug: string, record: RunSeen): boolean {
		const key = `${record.id}/${record.run}`;
		const before = this.#states.get(key);
		this.#states.set(key, record.state);
		if (!FINISHED.has(record.state)) return false;
		if (before !== undefined) return !FINISHED.has(before);
		const finished = record.finished ? Date.parse(record.finished) : NaN;
		return Number.isFinite(finished) && finished >= this.#since;
	}
}
