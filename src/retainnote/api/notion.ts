import { articleApi, articleWriteRequest, jsonOptions, request } from './http.ts';

/** 连接 Notion (server/notion/): whether its key is kept, and whom it lets in once asked. */
export type NotionShown = { tokenSaved: boolean; name?: string; workspace?: string };

/** A page or database shared with the RetainNote's Notion integration; `here`: the page made of it here, if one was. */
export type NotionFound = { id: string; kind: 'page' | 'database'; title: string; icon: string; url: string; row: boolean; here: string | null };

export function notionShown(): Promise<NotionShown> {
	return request('/api/retainnote/notion');
}

/** The integration's key kept (blank: taken away); whom it lets in. */
export function saveNotionToken(token: string): Promise<NotionShown> {
	return request('/api/retainnote/notion', jsonOptions('PUT', { token }));
}

export function checkNotion(): Promise<NotionShown> {
	return request('/api/retainnote/notion/check');
}

export async function searchNotion(query: string, signal?: AbortSignal): Promise<NotionFound[]> {
	return (await request<{ results: NotionFound[] }>(`/api/retainnote/notion/search?q=${encodeURIComponent(query)}`, { signal })).results;
}

/** A Notion page or database brought in as pages under `parent` ('' for none): the first, how many pages and files. */
export function importFromNotion(id: string, kind: 'page' | 'database', parent = ''): Promise<{ slug: string; title: string; pages: number; files: number; missing: string[] }> {
	return articleWriteRequest('/api/retainnote/notion/import', jsonOptions('POST', { id, kind, parent }));
}

/** The Notion page the page `slug` was sent to or brought in from, if any. */
export async function notionLink(slug: string): Promise<{ id: string; url: string } | null> {
	return (await request<{ link: { id: string; url: string } | null }>(articleApi(slug, 'notion'))).link;
}

/** The page sent to Notion: into the page it was sent to before, else a new one under `parent`; 409 when changed there since (`force` writes over). */
export function sendToNotion(slug: string, options: { parent?: string; force?: boolean } = {}): Promise<{ id: string }> {
	return request(articleApi(slug, 'notion'), jsonOptions('POST', options));
}

/** How far a page being sent to Notion (sendToNotion, in the background) has come; at the end what came of it. */
export type NotionSending = {
	done: boolean;
	/** The file going up now ('' between files), how much of it has gone (bytes). */
	file: string;
	sent: number;
	size: number;
	/** Files sent so far. */
	files: number;
	result: { url: string; created: boolean; skipped: string[] } | null;
	error: { message: string; code: string } | null;
};

export function notionSending(id: string): Promise<NotionSending> {
	return request(`/api/retainnote/notion/sending/${encodeURIComponent(id)}`);
}
