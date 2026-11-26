import { jsonOptions, request } from './http.ts';
import type { ReadingBookmark } from '../reading/bookmark-model.ts';

/** 书签 in the margin (server/routes/bookmarks.mjs): kept in the RetainNote's settings, not in the articles. */
export async function listBookmarks(): Promise<ReadingBookmark[]> {
	return (await request<{ bookmarks: ReadingBookmark[] }>('/api/retainnote/bookmarks')).bookmarks;
}

/** The article's bookmarks, as the page has them now, in place of those kept for it. */
export async function saveBookmarks(slug: string, bookmarks: ReadingBookmark[]): Promise<ReadingBookmark[]> {
	return (await request<{ bookmarks: ReadingBookmark[] }>(`/api/retainnote/bookmarks/${encodeURIComponent(slug)}`, jsonOptions('PUT', { bookmarks }))).bookmarks;
}
