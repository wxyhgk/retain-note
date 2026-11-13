import type { EditorView } from '@milkdown/prose/view';
import { foldedHeadings, foldHeadings } from '../editor/heading-fold';

/**
 * Which headings of each article are folded (heading-fold.ts), as SiYuan keeps them: the article opened again shows
 * them folded still. Never in the article: kept in this browser, by the headings' words, for the last `KEPT` articles.
 */
const KEY = 'studio.headingFolds';
const KEPT = 200;

type Kept = Record<string, { headings: string[]; at: number }>;

function read(): Kept {
	try {
		const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}');
		return kept && typeof kept === 'object' ? kept : {};
	} catch {
		return {};
	}
}

function write(kept: Kept): void {
	const newest = Object.entries(kept)
		.filter(([, entry]) => entry.headings.length)
		.sort(([, left], [, right]) => right.at - left.at)
		.slice(0, KEPT);
	try {
		localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(newest)));
	} catch {
		// Not kept (a private window): unfolded next time.
	}
}

/** `view`: the article's editor (null before one is shown). */
export function createHeadingFolds(view: () => EditorView | null) {
	let slug: string | null = null;

	function keep(): void {
		const shown = view();
		if (!slug || !shown) return;
		const kept = read();
		const headings = foldedHeadings(shown.state);
		if (!headings.length && !kept[slug]) return;
		kept[slug] = { headings, at: Date.now() };
		write(kept);
	}

	window.addEventListener('pagehide', keep);
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'hidden') keep();
	});

	return {
		/** The article shown till now is left (another shown, or this one anew): its folds kept. */
		leave(): void {
			keep();
			slug = null;
		},
		/** The article `next` is being shown. */
		enter(next: string): void {
			slug = next;
		},
		/** It is shown: its headings kept folded, folded again. */
		show(): void {
			const shown = view();
			if (slug && shown) foldHeadings(shown, read()[slug]?.headings ?? []);
		},
	};
}
