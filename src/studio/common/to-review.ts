import { listToReview, seenPage, type ReviewPage } from '../api/to-review.ts';
import { createStore } from '../shell/store.ts';
import { watchReview } from './disk-events.ts';

/**
 * 待看: the pages an AI made or changed that the author has not looked at (server/articles/to-review.mjs), followed as
 * they come (`event: review`), for the left column's 待看 and the bar over a page that is one of them (shell/ToReview.tsx):
 * the latest changed first, the page open now, whether the list is open.
 */

export type ToReviewState = { pages: ReviewPage[]; current: string | null; open: boolean };

export const toReview = createStore<ToReviewState>({ pages: [], current: null, open: false });

/** How the page opens what 待看 points at: the Studio's (main.ts). */
export type ToReviewHost = { openPage(slug: string): void; openChat(id: string): void; openHistory(slug: string): void; title(slug: string): string | null };
let host: ToReviewHost | null = null;

export function reviewHost(): ToReviewHost | null {
	return host;
}

/** The page open now (the bar over it says whether it is one to look at). */
export function reviewing(slug: string | null): void {
	if (toReview.get().current !== slug) toReview.set({ current: slug });
}

/** 看过了: let go here at once, and on the server. */
export function markSeen(slug: string): void {
	toReview.set({ pages: toReview.get().pages.filter((page) => page.slug !== slug) });
	void seenPage(slug).catch(() => {});
}

/** A page of the list gone to: opened (the list closed). */
export function openToReview(slug: string): void {
	toReview.set({ open: false });
	host?.openPage(slug);
}

async function load(): Promise<void> {
	const shown = await listToReview().catch(() => null);
	if (shown) toReview.set({ pages: shown.pages });
}

/** 待看 followed, what it points at opened by `given`. */
export function watchToReview(given: ToReviewHost): void {
	host = given;
	watchReview((event) => {
		const others = toReview.get().pages.filter((page) => page.slug !== event.slug);
		toReview.set({ pages: event.page ? [event.page, ...others].sort((one, other) => other.last - one.last) : others });
	});
	void load();
	let last = Date.now();
	window.addEventListener('focus', () => {
		if (Date.now() - last < 60_000) return;
		last = Date.now();
		void load();
	});
}
