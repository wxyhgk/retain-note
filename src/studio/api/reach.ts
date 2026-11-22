import { jsonOptions, request } from './http.ts';

/**
 * 简报和推荐 (server/routes/reach.mjs): 每天简报 (server/notify/daily-brief.mjs) and 找你可能感兴趣的
 * (server/notify/interest-finder.mjs).
 */

/** How a run went: `status` by what it is of (the brief: made, nothing; the finder: found, nothing-found, nothing-new, no-interests); both: running, failed. */
export type ReachRun = {
	started: number;
	ended: number | null;
	trigger: 'schedule' | 'manual';
	status: string;
	error: string;
	date?: string;
	/** What became of the notice (server/notify/notifier.mjs): sent, here (the author at the Mac), off, held, again, nowhere. */
	told?: string;
	read?: { chats: number; jobs: number; waiting: number; soon: number; scheduled: number };
	topics?: number;
	candidates?: number;
	picked?: number;
};

type Model = { service: string; model: string } | null;
/** The latest kept: its day and text (Markdown). */
export type Kept = { date: string; text: string } | null;

export type BriefShown = { on: boolean; at: string; whenNothing: 'skip' | 'line'; model: Model; running: boolean; lastRun: ReachRun | null; latest: Kept };

export type Topic = { name: string; query: string };
export type FoundShown = {
	on: boolean;
	at: string;
	every: 'day' | 'week';
	weekday: number;
	/** The author's own. */
	topics: string[];
	/** Those made of the memory and notes that the author took out. */
	removed: string[];
	/** Those made last time (but those taken out). */
	made: Topic[];
	sources: { arxiv: boolean; web: boolean };
	model: Model;
	running: boolean;
	lastRun: ReachRun | null;
	latest: Kept;
};

export function briefShown(): Promise<BriefShown> {
	return request('/api/studio/brief');
}

export function saveBrief(change: Partial<Pick<BriefShown, 'on' | 'at' | 'whenNothing'>>): Promise<BriefShown> {
	return request('/api/studio/brief', jsonOptions('PUT', change));
}

/** One made now (begun; asked again till it is over). */
export function runBrief(): Promise<BriefShown> {
	return request('/api/studio/brief/run', jsonOptions('POST', {}));
}

export function foundShown(): Promise<FoundShown> {
	return request('/api/studio/found');
}

export function saveFound(change: Partial<Pick<FoundShown, 'on' | 'at' | 'every' | 'weekday' | 'topics' | 'removed'>> & { sources?: Partial<FoundShown['sources']> }): Promise<FoundShown> {
	return request('/api/studio/found', jsonOptions('PUT', change));
}

/** Looked for now (begun; asked again till it is over). */
export function runFound(): Promise<FoundShown> {
	return request('/api/studio/found/run', jsonOptions('POST', {}));
}
