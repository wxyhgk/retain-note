import { jsonOptions, request } from './http.ts';

/**
 * What follows the author from device to device (server/routes/prefs.mjs, server/author-prefs.mjs): the starred models
 * and the left column (`prefs`), each conversation's unsent words (`drafts`). `from`: the page that changes it, so that
 * it lets its own change pass when the server tells of it.
 */

export type PrefKey = 'favorites' | 'sidebarLayout' | 'liveCollab';
export type KeptDraft = { text: string; at: number };

export function authorPrefs(): Promise<{ prefs: Partial<Record<PrefKey, unknown>> }> {
	return request('/api/retainnote/prefs');
}

export function setAuthorPref(key: PrefKey, value: unknown, from: string): Promise<unknown> {
	return request(`/api/retainnote/prefs/${key}`, jsonOptions('PUT', { value, from }));
}

export function authorDrafts(): Promise<{ drafts: Record<string, KeptDraft> }> {
	return request('/api/retainnote/prefs/drafts');
}

/** `keepalive`: sent as the page goes away (it is finished after the page is gone). */
export function setAuthorDraft(id: string, text: string, from: string, keepalive = false): Promise<KeptDraft> {
	return request(`/api/retainnote/prefs/drafts/${encodeURIComponent(id)}`, { ...jsonOptions('PUT', { text, from }), keepalive });
}
