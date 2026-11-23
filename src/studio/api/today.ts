import { request } from './http.ts';

/**
 * 今天 (server/routes/today.mjs, server/today/today.mjs): what the Studio has for the author today, for the 今天 page
 * (today/TodayDashboard.tsx) and the status line (today/StatusBar.tsx). Times are ms since 1970.
 */

/** A conversation of the AI panel waiting on the author: leave asked (`permission`) or a question; how many; since when. */
export type TodayWaiting = { id: string; title: string; kind: 'permission' | 'question'; what: string; count: number; since: number };

/** What a conversation at work is doing now: a step (its title), thinking, writing its answer, compacting; null, between. */
export type TodayDoing = { kind: 'tool'; title: string; toolKind: string } | { kind: 'thinking' } | { kind: 'writing' } | { kind: 'compacting' } | null;

/** A conversation at work, since when. */
export type TodayRunning = { id: string; title: string; doing: TodayDoing; since: number };

/** A run of a calculation (a ```job block of a page): its page, the job, its name and molecule, where, how it is going. */
export type TodayJob = {
	slug: string;
	article: string;
	id: string;
	run: string;
	title: string;
	molecule: string;
	program: string;
	host: string;
	state: 'preparing' | 'queued' | 'running' | 'done' | 'failed' | 'cancelled' | 'lost';
	created: number | null;
	started: number | null;
	finished: number | null;
	error: string;
};

/** QQ's connection (notify/qq-link.mjs): not set up, off, connecting, connected, gone wrong, stopped. */
export type TodayQQ = { state: 'unset' | 'off' | 'connecting' | 'connected' | 'error' | 'stopped' } | null;

/** What the status line needs (`?light=1`). */
export type TodayLight = {
	now: number;
	/** YYYY-MM-DD, on the server's clock. */
	date: string;
	waiting: TodayWaiting[];
	running: TodayRunning[];
	jobs: { running: TodayJob[]; done?: TodayJob[]; failed?: TodayJob[] };
	qq: TodayQQ;
};

/** All of it, for the 今天 page. Each part there only when it has something (null, or an empty list). */
export type TodayShown = TodayLight & {
	jobs: { running: TodayJob[]; done: TodayJob[]; failed: TodayJob[] };
	/** Today's brief (每天简报): its Markdown without its heading, its first lines, whether there is more. */
	brief: { date: string; text: string; lines: string[]; more: boolean } | null;
	/** Papers found today (找你可能感兴趣的): how many, the first few. */
	found: { date: string; count: number; papers: Array<{ title: string; url: string; meta: string; why: string }> } | null;
	/** 整理记忆's proposals waiting for the author. */
	memory: { proposals: number };
	/** The pages written in last (an empty title: 无标题). */
	recent: Array<{ slug: string; title: string; icon: string; modified: number }>;
	/** Today's scheduled tasks still to run, in order. */
	scheduled: Array<{ id: string; name: string; at: number }>;
};

export function readToday(): Promise<TodayShown> {
	return request<TodayShown>('/api/studio/today');
}

export function readTodayLight(): Promise<TodayLight> {
	return request<TodayLight>('/api/studio/today?light=1');
}
