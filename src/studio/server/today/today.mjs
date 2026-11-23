import { readdir, readFile, stat } from 'node:fs/promises';

import { FINISHED_STATES } from '@blog/compute/job-fence.mjs';
import { SLUG_PATTERN } from '@blog/markdown/articles/rules.mjs';
import { articleBundlePaths } from '../../../articles/bundle-paths.mjs';
import { articleSummary } from '../../../articles/schemas.mjs';
import { articleTitleIn, jobRecords, scheduledToday, waitingIn } from '../notify/daily-brief.mjs';
import { cut, dayOf } from '../notify/scheduled-run.mjs';
import { asking } from '../notify/session-notices.mjs';

/**
 * 今天: what the Studio has for the author today, gathered from what is already kept (no model asked), for the 今天
 * page and the status line under it. The AI panel's conversations waiting on the author (leave, a question) and those
 * at work; the calculations running, and those over today; today's brief (每天简报) and the papers found (找你可能感兴趣的);
 * the memory's proposals waiting (整理记忆); the pages written in last; today's scheduled tasks (定时任务); whether QQ is
 * there. `light`: only what the status line shows (no files read but the calculations').
 *
 * Asked often (the page and its status line, each time something changes): each answer kept a few seconds, the
 * calculations' a little longer (every run.json read), each forgotten as soon as what it is made of changes. Those
 * changes are told (`subscribe`) as the parts that changed — `ai`, `jobs`, `pages` — a moment after, together: the
 * page's line of news (`/api/studio/events`, `event: today`) asks again then.
 */

/** How long an answer is kept, and the calculations read. */
const KEPT = 3000;
const JOBS_KEPT = 15_000;
/** How long after a change it is told (those close together told once). */
const TELL_AFTER = 300;
/** The most of each list. */
const JOBS_MOST = 8;
const RECENT_MOST = 6;
const PAPERS_MOST = 5;
/** The brief's first lines shown before 展开. */
const BRIEF_LINES = 3;
/** A run.json of a calculation, in its article (assets/jobs/<id>/<run>/run.json). */
const RUN_FILE = /^assets\/jobs\/[^/]+\/[^/]+\/run\.json$/u;

/**
 * Today's brief as the page shows it: its text without its heading, its first lines, whether there is more; a brief
 * of another day (or none), null.
 * @param {{ date: string, text: string } | null} latest
 */
export function briefOf(latest, today) {
	if (!latest || latest.date !== today) return null;
	const text = String(latest.text ?? '')
		.replace(/^#[^\n]*\n+/u, '')
		.trim();
	const lines = text.split('\n').filter((line) => line.trim());
	if (!lines.length) return null;
	return { date: latest.date, text, lines: lines.slice(0, BRIEF_LINES), more: lines.length > BRIEF_LINES };
}

/**
 * The papers of a digest of 找你可能感兴趣的 (interest-finder.mjs `digestOf`): each `N. **[title](url)**`, the line
 * under it (authors, day, source) and the one under that (why it is near); only web addresses.
 */
export function papersOf(text) {
	const lines = String(text ?? '').split('\n');
	const papers = [];
	lines.forEach((line, at) => {
		const found = /^\d+\.\s+\*\*\[(.+?)\]\((https?:\/\/[^\s)]+)\)\*\*\s*$/u.exec(line.trim());
		if (!found) return;
		const next = (step) => {
			const below = lines[at + step]?.trim() ?? '';
			return below && !/^\d+\.\s/u.test(below) ? below : '';
		};
		papers.push({ title: found[1], url: found[2], meta: next(1), why: next(1) ? next(2) : '' });
	});
	return papers;
}

/** What a conversation at work is doing, by its last items since what the author said: a tool, thinking, writing. */
export function doingOf(session) {
	const items = session.items ?? [];
	for (let at = items.length - 1; at >= 0; at -= 1) {
		const item = items[at];
		if (item.kind === 'user' && !item.steer) break;
		if (item.kind === 'tool') return item.status === 'pending' || item.status === 'in_progress' ? { kind: 'tool', title: cut(item.title || '', 80), toolKind: item.toolKind ?? 'other' } : null;
		if (item.kind === 'thought') return { kind: 'thinking' };
		if (item.kind === 'message') return { kind: 'writing' };
		if (item.kind === 'compaction') return item.status === 'in_progress' ? { kind: 'compacting' } : null;
	}
	return null;
}

const time = (text) => {
	const ms = Date.parse(text ?? '');
	return Number.isFinite(ms) ? ms : null;
};

export class Today {
	/** The answers kept: `light` and the whole, each when made and its promise. */
	#kept = new Map();
	/** The calculations read, when, and their articles' titles. */
	#jobs = null;
	#titles = new Map();
	/** When each question or leave was first seen asked; when each conversation was first seen at work, and its state. */
	#askedAt = new Map();
	#since = new Map();
	#states = new Map();
	/** The steps of the turns going on, each its status as last told. */
	#steps = new Map();
	#listeners = new Set();
	#changed = new Set();
	#timer = null;
	#unwatch = () => {};

	/**
	 * @param {{ conversations: import('@blog/agents/agent-sessions.mjs').AgentSessions, blogRoot: string, dailyBrief?: { latest(): Promise<{ date: string, text: string } | null> } | null, interestFinder?: { latest(): Promise<{ date: string, text: string } | null> } | null, memoryDream?: { shown(): Promise<{ proposals: unknown[] }> } | null, automations?: import('../ai/automations.mjs').Automations | null, qq?: { shown(): Promise<{ state: string }> } | null, watcher?: { subscribe(listener: (changes: Array<{ slug: string, paths: string[] }>) => void): () => void } | null, now?: () => number, kept?: number, jobsKept?: number, tellAfter?: number }} options
	 * `watcher`: blog/'s changes (blog-watcher.mjs), for the calculations' records and the pages written
	 */
	constructor({ conversations, blogRoot, dailyBrief = null, interestFinder = null, memoryDream = null, automations = null, qq = null, watcher = null, now = Date.now, kept = KEPT, jobsKept = JOBS_KEPT, tellAfter = TELL_AFTER }) {
		this.conversations = conversations;
		this.blogRoot = blogRoot;
		this.dailyBrief = dailyBrief;
		this.interestFinder = interestFinder;
		this.memoryDream = memoryDream;
		this.automations = automations;
		this.qq = qq;
		this.now = now;
		this.keptFor = kept;
		this.jobsKeptFor = jobsKept;
		this.tellAfter = tellAfter;
		if (watcher) {
			this.#unwatch = watcher.subscribe((changes) => {
				const paths = changes.flatMap((change) => change.paths);
				if (paths.some((path) => RUN_FILE.test(path))) {
					this.#jobs = null;
					this.#change('jobs');
				}
				if (paths.some((path) => path === '' || path === 'index.md')) this.#change('pages');
			});
		}
	}

	/**
	 * A change of a listed conversation (AgentSessions' `changed`): its state, the AI asking or answered, a step begun
	 * or over. When each began is kept, and the change told.
	 */
	observe(session, event) {
		const now = this.now();
		if (event.type === 'session') {
			const state = event.session?.state ?? session.state;
			if (state === 'running') {
				if (!this.#since.has(session.id)) this.#since.set(session.id, now);
			} else {
				this.#since.delete(session.id);
				// Its turn over: its steps forgotten.
				for (const item of session.items ?? []) if (item.kind === 'tool') this.#steps.delete(item.id);
			}
			if (this.#states.get(session.id) === state && !event.titled) return;
			if (state === 'closed') this.#states.delete(session.id);
			else this.#states.set(session.id, state);
			this.#change('ai');
		} else if (event.type === 'item') {
			const { item } = event;
			if (item?.kind === 'permission' || item?.kind === 'question') {
				if (!asking(item)) this.#askedAt.delete(item.id);
				else if (!this.#askedAt.has(item.id)) this.#askedAt.set(item.id, now);
				this.#change('ai');
			} else if (item?.kind === 'tool') {
				// A step begun or over (not each bit of its output).
				if (this.#steps.get(item.id) === item.status) return;
				this.#steps.set(item.id, item.status);
				this.#change('ai');
			} else if (item?.kind === 'user' && !item.steer) {
				this.#change('ai');
			}
		}
	}

	/** Told the parts that changed (`ai`, `jobs`, `pages`), a moment after. Returns the function that stops. */
	subscribe(listener) {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	stop() {
		clearTimeout(this.#timer);
		this.#timer = null;
		this.#listeners.clear();
		this.#unwatch();
	}

	#change(part) {
		this.#kept.clear();
		this.#changed.add(part);
		if (this.#timer) return;
		this.#timer = setTimeout(() => {
			this.#timer = null;
			const parts = [...this.#changed].sort();
			this.#changed.clear();
			for (const listener of this.#listeners) {
				try {
					listener(parts);
				} catch {
					// A page gone: its stream is closed by the route.
				}
			}
		}, this.tellAfter);
		this.#timer.unref?.();
	}

	/** What there is today (`light`: the status line's part only), kept a few seconds. */
	shown({ light = false } = {}) {
		const key = light ? 'light' : 'all';
		const kept = this.#kept.get(key);
		const now = this.now();
		if (kept && now - kept.at < this.keptFor) return kept.value;
		const value = this.#gather(light, now);
		this.#kept.set(key, { at: now, value });
		// Gone wrong: not kept.
		value.catch(() => this.#kept.delete(key));
		return value;
	}

	async #gather(light, now) {
		const start = new Date(now);
		start.setHours(0, 0, 0, 0);
		const today = dayOf(now);
		const quietly = (work, fallback) => Promise.resolve().then(work).catch(() => fallback);
		const [waiting, jobs, qq] = await Promise.all([quietly(() => this.#waiting(), []), quietly(() => this.#jobsToday(start.getTime()), { running: [], done: [], failed: [] }), quietly(() => this.#qq(), null)]);
		const base = { now, date: today, waiting, running: this.#running(), jobs: light ? { running: jobs.running } : jobs, qq };
		if (light) return base;
		const [brief, found, memory, recent, scheduled] = await Promise.all([
			quietly(async () => briefOf((await this.dailyBrief?.latest()) ?? null, today), null),
			quietly(async () => {
				const latest = (await this.interestFinder?.latest()) ?? null;
				if (!latest || latest.date !== today) return null;
				const papers = papersOf(latest.text);
				return papers.length ? { date: latest.date, count: papers.length, papers: papers.slice(0, PAPERS_MOST) } : null;
			}, null),
			quietly(async () => ({ proposals: ((await this.memoryDream?.shown())?.proposals ?? []).length }), { proposals: 0 }),
			quietly(() => this.#recent(), []),
			quietly(async () => (this.automations ? scheduledToday(this.automations, now) : []), []),
		]);
		return { ...base, brief, found, memory, recent, scheduled };
	}

	/** The conversations waiting on the author, each what it asks (the first), how many, since when. */
	async #waiting() {
		const now = this.now();
		const known = new Map(this.conversations.live().map((session) => [session.id, session]));
		return (await waitingIn(this.conversations)).map((entry) => {
			const first = entry.asks[0];
			const since = Math.min(...entry.asks.map((ask) => this.#askedAt.get(ask.id) ?? time(known.get(entry.id)?.updated) ?? now));
			return { id: entry.id, title: entry.title, kind: first.kind, what: entry.what[0] ?? '', count: entry.asks.length, since };
		});
	}

	/** The conversations at work: their title, what they are doing, since when (the latest begun first). */
	#running() {
		return this.conversations
			.live()
			.filter((session) => session.state === 'running')
			.map((session) => ({ id: session.id, title: session.summary().title ?? '', doing: doingOf(session), since: this.#since.get(session.id) ?? time(session.updated) ?? this.now() }))
			.sort((a, b) => b.since - a.since);
	}

	/** The calculations running, and those done or gone wrong since `start` (today), the latest first. */
	async #jobsToday(start) {
		const now = this.now();
		if (!this.#jobs || now - this.#jobs.at >= this.jobsKeptFor) {
			const value = jobRecords(this.blogRoot);
			this.#jobs = { at: now, value };
			value.catch(() => (this.#jobs = null));
		}
		const records = await this.#jobs.value;
		const shown = await Promise.all(
			records.map(async ({ slug, id, run, record }) => {
				if (!this.#titles.has(slug)) this.#titles.set(slug, articleTitleIn(this.blogRoot, slug));
				return {
					slug,
					article: await this.#titles.get(slug),
					id,
					run,
					title: typeof record.title === 'string' ? record.title : '',
					molecule: typeof record.molecule === 'string' ? record.molecule : '',
					program: record.program ?? '',
					host: record.hostLabel || record.host || '',
					state: String(record.state ?? ''),
					created: time(record.created),
					started: time(record.started),
					finished: time(record.finished),
					error: record.error ? cut(record.error, 200) : '',
				};
			}),
		);
		// Titles read again next time (a page renamed meanwhile).
		this.#titles.clear();
		const latest = (a, b) => (b.finished ?? b.started ?? b.created ?? 0) - (a.finished ?? a.started ?? a.created ?? 0);
		const over = shown.filter((job) => FINISHED_STATES.includes(job.state) && job.finished !== null && job.finished >= start);
		return {
			running: shown.filter((job) => !FINISHED_STATES.includes(job.state)).sort(latest).slice(0, JOBS_MOST),
			done: over.filter((job) => job.state === 'done').sort(latest).slice(0, JOBS_MOST),
			failed: over.filter((job) => job.state === 'failed' || job.state === 'lost').sort(latest).slice(0, JOBS_MOST),
		};
	}

	/** The pages written in last (by their index.md), each its title and icon. */
	async #recent() {
		const folders = (await readdir(this.blogRoot, { withFileTypes: true }).catch(() => [])).filter((entry) => entry.isDirectory() && !entry.isSymbolicLink() && SLUG_PATTERN.test(entry.name));
		const written = await Promise.all(
			folders.map(async ({ name }) => {
				const info = await stat(articleBundlePaths(this.blogRoot, name).markdown).catch(() => null);
				return info?.isFile() ? { slug: name, modified: info.mtimeMs } : null;
			}),
		);
		const latest = written
			.filter((entry) => entry !== null)
			.sort((a, b) => b.modified - a.modified)
			.slice(0, RECENT_MOST);
		return Promise.all(
			latest.map(async ({ slug, modified }) => {
				const summary = articleSummary(await readFile(articleBundlePaths(this.blogRoot, slug).markdown, 'utf8').catch(() => ''), '');
				return { slug, title: summary.title, icon: summary.icon, modified: Math.round(modified) };
			}),
		);
	}

	/** QQ: how its connection is (`unset`, `off`, `connecting`, `connected`, `error`, `stopped`); no QQ, null. */
	async #qq() {
		if (!this.qq) return null;
		const { state } = await this.qq.shown();
		return { state };
	}
}
