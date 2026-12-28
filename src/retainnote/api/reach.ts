import { jsonOptions, request } from './http.ts';

/** 主动告诉你 (server/notify/notifier.mjs): when the RetainNote tells the author of itself, of what, and the channels ready. */
export type NotifyShown = {
	awayAfter: number;
	always: boolean;
	quiet: string;
	kinds: Record<'job' | 'ai-done' | 'ai-waiting' | 'automation' | 'brief' | 'found' | 'ai-message', boolean>;
	channels: Array<{ name: string; ready: boolean }>;
	away: boolean;
};

/** The author's QQ bot (server/notify/qq-link.mjs): never its secret, only whether one is kept. */
export type QQShown = {
	on: boolean;
	appId: string;
	secretSet: boolean;
	state: 'unset' | 'off' | 'stopped' | 'connecting' | 'connected' | 'error';
	error: string;
	owner: boolean;
	pairing: { code: string; expires: number } | null;
	/** 扫码登录: `code` the address phone QQ scans (drawn as a QR code). */
	login: { state: 'starting' | 'waiting' | 'done' | 'expired' | 'error' | 'stopped'; code: string; error: string } | null;
};

export function notifyShown(): Promise<NotifyShown> {
	return request('/api/retainnote/notify');
}

export function saveNotify(change: Partial<Pick<NotifyShown, 'awayAfter' | 'always' | 'quiet'>> & { kinds?: Partial<NotifyShown['kinds']> }): Promise<NotifyShown> {
	return request('/api/retainnote/notify', jsonOptions('PUT', change));
}

/** A test notice to the channels ready (`channel`: to that one alone): what became of it ('sent', 'nowhere'…). */
export async function sendTestNotice(channel?: 'qq' | 'telegram'): Promise<string> {
	return (await request<{ result: string }>('/api/retainnote/notify/test', jsonOptions('POST', channel ? { channel } : {}))).result;
}

export function qqShown(): Promise<QQShown> {
	return request('/api/retainnote/qq');
}

/** On or off, the AppID, the AppSecret (blank: the one kept). */
export function saveQQ(change: { on?: boolean; appId?: string; secret?: string }): Promise<QQShown> {
	return request('/api/retainnote/qq', jsonOptions('PUT', change));
}

/** A code to bind the owner with (10 minutes). */
export function qqPairingCode(): Promise<QQShown> {
	return request('/api/retainnote/qq/pair', jsonOptions('POST', {}));
}

/** 扫码登录 begun: a code for phone QQ to scan. */
export function qqLogin(): Promise<QQShown> {
	return request('/api/retainnote/qq/login', jsonOptions('POST', {}));
}

export function stopQQLogin(): Promise<QQShown> {
	return request('/api/retainnote/qq/login/stop', jsonOptions('POST', {}));
}

export function unbindQQ(): Promise<QQShown> {
	return request('/api/retainnote/qq/unbind', jsonOptions('POST', {}));
}

/** The author's Telegram bot (server/notify/telegram-link.mjs): never its token, only whether one is kept. */
export type TelegramShown = {
	on: boolean;
	tokenSet: boolean;
	/** The bot's username (its link t.me/<username>), once it answered. */
	username: string;
	state: 'unset' | 'off' | 'stopped' | 'connecting' | 'connected' | 'error';
	error: string;
	owner: boolean;
	pairing: { code: string; expires: number } | null;
	/** The Bot API's address when not api.telegram.org (a reverse proxy); '' for Telegram's own. */
	apiBase: string;
};

export function telegramShown(): Promise<TelegramShown> {
	return request('/api/retainnote/telegram');
}

/** On or off, the token (blank: the one kept), the API's address (blank: Telegram's own). */
export function saveTelegram(change: { on?: boolean; token?: string; apiBase?: string }): Promise<TelegramShown> {
	return request('/api/retainnote/telegram', jsonOptions('PUT', change));
}

/** A code to bind the owner with (10 minutes). */
export function telegramPairingCode(): Promise<TelegramShown> {
	return request('/api/retainnote/telegram/pair', jsonOptions('POST', {}));
}

export function unbindTelegram(): Promise<TelegramShown> {
	return request('/api/retainnote/telegram/unbind', jsonOptions('POST', {}));
}

/** A test notice to Telegram alone: what became of it. */
export async function sendTelegramTest(): Promise<string> {
	return (await request<{ result: string }>('/api/retainnote/telegram/test', jsonOptions('POST', {}))).result;
}

/**
 * 简报和推荐 (server/routes/reach.mjs): 每天简报 (server/notify/daily-brief.mjs) and 论文推荐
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
	/** The AI's trial: the things done, the problems told as new. */
	tried?: number;
	problems?: number;
};

type Model = { service: string; model: string } | null;
/** The latest kept: its day and text (Markdown). */
export type Kept = { date: string; text: string } | null;

export type BriefShown = { on: boolean; at: string; whenNothing: 'skip' | 'line'; model: Model; running: boolean; lastRun: ReachRun | null; latest: Kept };

export type TrialShown = { on: boolean; at: string; model: Model; running: boolean; lastRun: ReachRun | null; latest: Kept };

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
	return request('/api/retainnote/brief');
}

export function saveBrief(change: Partial<Pick<BriefShown, 'on' | 'at' | 'whenNothing'>>): Promise<BriefShown> {
	return request('/api/retainnote/brief', jsonOptions('PUT', change));
}

/** One made now (begun; asked again till it is over). */
export function runBrief(): Promise<BriefShown> {
	return request('/api/retainnote/brief/run', jsonOptions('POST', {}));
}

export function foundShown(): Promise<FoundShown> {
	return request('/api/retainnote/found');
}

export function saveFound(change: Partial<Pick<FoundShown, 'on' | 'at' | 'every' | 'weekday' | 'topics' | 'removed'>> & { sources?: Partial<FoundShown['sources']> }): Promise<FoundShown> {
	return request('/api/retainnote/found', jsonOptions('PUT', change));
}

/** Looked for now (begun; asked again till it is over). */
export function runFound(): Promise<FoundShown> {
	return request('/api/retainnote/found/run', jsonOptions('POST', {}));
}

/** AI 每天试用 (server/notify/daily-trial.mjs). */
export function trialShown(): Promise<TrialShown> {
	return request('/api/retainnote/trial');
}

export function saveTrial(change: Partial<Pick<TrialShown, 'on' | 'at'>>): Promise<TrialShown> {
	return request('/api/retainnote/trial', jsonOptions('PUT', change));
}

/** One now (begun; asked again till it is over). */
export function runTrial(): Promise<TrialShown> {
	return request('/api/retainnote/trial/run', jsonOptions('POST', {}));
}
