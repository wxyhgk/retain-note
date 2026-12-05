import { jsonOptions, request } from './http.ts';

/**
 * 消息 (server/notify/notice-inbox.mjs): every notice the RetainNote told the author of, kept to read in the RetainNote,
 * whatever became of it (`outcome`: `here` at the Mac, `sent` to the phone (`channels`: QQ, Telegram), `held` for 免打扰, `nowhere`).
 */
export type InboxItem = {
	id: string;
	kind: 'job' | 'ai-done' | 'ai-waiting' | 'automation' | 'brief' | 'found' | 'ai-message' | 'settings-change' | 'test' | string;
	title: string;
	/** Markdown, short. */
	body: string;
	at: number;
	read: boolean;
	outcome: 'sent' | 'here' | 'held' | 'nowhere' | string;
	key: string | null;
	/** The AI panel's conversation it is about. */
	conversation: string | null;
	/** The page (an article's folder) it is about. */
	page: string | null;
	/** Where it was sent (or is held for): `qq`, `telegram`; none in those of before 2026-12-05 (QQ). */
	channels?: string[];
	settingUndo?: 'undone' | 'unavailable';
};

export type InboxShown = { items: InboxItem[]; unread: number; canUndoSettings: boolean; canMarkRead: boolean };

/** What the server says as it goes (`event: notice` of /api/retainnote/events). */
export type InboxEvent = { type: 'added'; item: InboxItem; unread: number } | { type: 'updated'; item: InboxItem; unread: number } | { type: 'read'; ids: string[]; unread: number };

export function listNotices(): Promise<InboxShown> {
	return request('/api/retainnote/notices');
}

/** Read: these (`ids`), or all of them. */
export function readNotices(ids?: string[]): Promise<{ read: string[]; unread: number }> {
	return request('/api/retainnote/notices/read', jsonOptions('POST', ids ? { ids } : {}));
}

export function undoNoticeSetting(id: string): Promise<{ item: InboxItem | null; unread: number }> {
	return request(`/api/retainnote/notices/${encodeURIComponent(id)}/undo-setting`, jsonOptions('POST', {}));
}
