import { jsonOptions, request } from './http.ts';

/**
 * 待看 (server/articles/to-review.mjs): the pages an AI made or changed that the author has not looked at since; each
 * with the files changed in it, who changed them, when.
 */
export type ReviewFile = { path: string; status: 'added' | 'changed'; at: number };
export type ReviewBy = { conversation: string; title: string; agent: string; at: number } | { outside: true; at: number };
export type ReviewPage = { slug: string; files: ReviewFile[]; by: ReviewBy[]; first: number; last: number };

/** What the server says as it goes (`event: review` of /api/retainnote/events): a page changed, or let go (`page: null`). */
export type ReviewEvent = { type: 'page'; slug: string; page: ReviewPage | null };

export function listToReview(): Promise<{ pages: ReviewPage[] }> {
	return request('/api/retainnote/to-review');
}

/** 看过了: the page let go. */
export function seenPage(slug: string): Promise<{ seen: boolean }> {
	return request('/api/retainnote/to-review/seen', jsonOptions('POST', { slug }));
}
