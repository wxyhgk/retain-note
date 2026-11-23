import { jsonOptions, request } from './http.ts';

/**
 * 对话整理 (server/routes/chat-tidy.mjs, server/ai/chat-filing.mjs): settled conversations titled and filed by the cheap
 * model, old ones archived; 现在整理所有对话; a folder suggested (先问我) taken or not.
 */

/** How 现在整理 went (or goes): how many of how many, and what was done. */
export type TidyRun = {
	state: 'running' | 'done' | 'stopped' | 'failed';
	started: number;
	ended: number | null;
	total: number;
	done: number;
	titled: number;
	filed: number;
	suggested: number;
	made: number;
	failed: number;
	error: string;
};

export type TidyShown = {
	title: boolean;
	file: boolean;
	/** move: 直接放 (marked AI 放的, undone in a click); ask: 先问我 (a suggestion waits beside the conversation). */
	mode: 'move' | 'ask';
	archive: boolean;
	model: { service: string; model: string } | null;
	/** Why there is no model: no DeepSeek key, or (the browser tests' server) one not on this machine. */
	why: 'no-key' | 'not-local' | null;
	running: boolean;
	run: TidyRun | null;
	lastError: { at: number; text: string } | null;
	archivedDay: string | null;
};

/**
 * A folder suggested for a conversation (先问我), kept beside its place in the library (`chats[id].suggest` of
 * GET /api/retainnote/library): an existing folder's id, or a new folder to make on 放进.
 */
export type TidySuggestion = { folder?: string; newFolder?: { name: string; parent: string | null }; why: string; at: number };

export function tidyShown(): Promise<TidyShown> {
	return request('/api/retainnote/chat-tidy');
}

export function saveTidy(change: Partial<Pick<TidyShown, 'title' | 'file' | 'mode' | 'archive'>>): Promise<TidyShown> {
	return request('/api/retainnote/chat-tidy', jsonOptions('PUT', change));
}

/** 现在整理所有对话: begun (asked again till it is over). */
export function runTidy(): Promise<TidyShown> {
	return request('/api/retainnote/chat-tidy/run', jsonOptions('POST', {}));
}

export function stopTidy(): Promise<TidyShown> {
	return request('/api/retainnote/chat-tidy/stop', jsonOptions('POST', {}));
}

/** 放进: the suggestion taken (the folder made if it is new); the conversation's place now. */
export function acceptSuggestion(id: string): Promise<unknown> {
	return request(`/api/retainnote/library/chats/${encodeURIComponent(id)}/suggestion/accept`, jsonOptions('POST', {}));
}

/** 不用: the suggestion taken out, none offered for this conversation again. */
export function dismissSuggestion(id: string): Promise<unknown> {
	return request(`/api/retainnote/library/chats/${encodeURIComponent(id)}/suggestion/dismiss`, jsonOptions('POST', {}));
}
