import type { EditorView } from '@milkdown/prose/view';
import { foldedHeadings, foldHeadings } from '@blog/editor-kit/blocks/heading-fold.ts';
import { calloutFolds, foldCallouts } from '@blog/editor-kit/blocks/callout-block.ts';
import { foldedToggles, foldToggles } from '@blog/editor-kit/blocks/toggle-block.ts';
import { keep, kept } from '../common/kept';

/**
 * Which headings of each article are folded (heading-fold.ts), as SiYuan keeps them: the article opened again shows
 * them folded still. Never in the article: kept in this browser, by the headings' words, for the last `KEPT` articles.
 * So are the callouts that fold (`> [!TIP]-`, callout-block.ts) folded or opened the other way than their mark says, by
 * their kind and title: how one starts is the file's, how it was left is this browser's. And the toggles folded
 * (toggle-block.ts), by their titles: a toggle's `open` in the file is how the blog shows it, not how it was left here.
 */
const KEY = 'retainnote.headingFolds';
const KEPT = 200;

type Kept = Record<string, { headings: string[]; callouts?: Record<string, boolean>; toggles?: string[]; at: number }>;

function read(): Kept {
	return kept<Kept>(KEY, {}, (value) => typeof value === 'object');
}

function write(kept: Kept): void {
	const newest = Object.entries(kept)
		.filter(([, entry]) => entry.headings.length || Object.keys(entry.callouts ?? {}).length || entry.toggles?.length)
		.sort(([, left], [, right]) => right.at - left.at)
		.slice(0, KEPT);
	// Not kept (a private window): unfolded next time.
	keep(KEY, Object.fromEntries(newest));
}

/** `view`: the article's editor (null before one is shown). */
export function createHeadingFolds(view: () => EditorView | null) {
	let slug: string | null = null;

	function keep(): void {
		const shown = view();
		if (!slug || !shown) return;
		const kept = read();
		const headings = foldedHeadings(shown.state);
		const callouts = calloutFolds(shown.state);
		const toggles = foldedToggles(shown.state);
		if (!headings.length && !Object.keys(callouts).length && !toggles.length && !kept[slug]) return;
		kept[slug] = { headings, callouts, toggles, at: Date.now() };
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
			if (!slug || !shown) return;
			const entry = read()[slug];
			foldHeadings(shown, entry?.headings ?? []);
			foldCallouts(shown, entry?.callouts && typeof entry.callouts === 'object' ? entry.callouts : {});
			foldToggles(shown, Array.isArray(entry?.toggles) ? entry.toggles : []);
		},
	};
}
