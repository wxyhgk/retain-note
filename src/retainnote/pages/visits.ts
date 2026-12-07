// From Kettu: src/renderer/src/app/history.ts (`historyPlaces`, `goToPlace`; adapted): the places ‹ and › can still
// go to, nearest first, and going to one of them in one step. Kettu's history is of its views; the RetainNote's is of
// the pages opened (as Notion's ‹ ›), so a place is a page, and one deleted since is passed over.

/** A page in the pages opened: its folder name, and when it was left (when it was opened, for the one open). */
export type Visit = { slug: string; at: number };

/** A place ‹ or › can go to: where it is among the pages opened, which page, when it was left. */
export type VisitPlace = Visit & { index: number };

/** How many pages are kept: the oldest go first (a browser keeps about as many). */
const KEPT = 200;

/**
 * The pages opened, in order, for ‹ and › in the bar: `shown` as each is shown; `step` and `goTo` say which to open
 * (`going` till it is shown: ‹ then › at once is back where it was, not left on the page before); `places` what each
 * direction can still go to, past those deleted since (`exists`).
 */
export function createVisits(now: () => number = Date.now) {
	const opened: Visit[] = [];
	let at = -1;
	/** Where ‹, › or a place chosen is taking the page, till it is shown. */
	let going: number | null = null;

	return {
		/** A page shown: where ‹ › were taking it, or a new place after the one open (those ahead of it dropped). */
		shown(slug: string): void {
			const left = opened[at];
			if (left && left.slug !== slug) left.at = now();
			if (going !== null && opened[going]?.slug === slug) at = going;
			else if (left?.slug !== slug) {
				opened.splice(at + 1, Infinity, { slug, at: now() });
				at = opened.length - 1;
				if (opened.length > KEPT) {
					opened.splice(0, opened.length - KEPT);
					at = opened.length - 1;
				}
			}
			going = null;
		},
		/**
		 * One page back (-1) or forward (1), past those deleted since, from the one being gone to if it is not shown
		 * yet: the page to open; null for none.
		 */
		step(by: -1 | 1, exists: (slug: string) => boolean): string | null {
			let to = (going ?? at) + by;
			while (opened[to] !== undefined && !exists(opened[to]!.slug)) to += by;
			if (opened[to] === undefined) return null;
			going = to;
			return opened[to]!.slug;
		},
		/** A place of `places` gone to in one step, passing those between: the page to open; null if it is no longer there. */
		goTo(place: VisitPlace): string | null {
			if (opened[place.index]?.slug !== place.slug) return null;
			going = place.index;
			return place.slug;
		},
		/** The places ‹ (`back`) or › (`forward`) can go to, nearest first; those deleted since left out. */
		places(direction: 'back' | 'forward', exists: (slug: string) => boolean): VisitPlace[] {
			const listed = opened.map((visit, index) => ({ ...visit, index }));
			const ahead = direction === 'back' ? listed.slice(0, Math.max(at, 0)).reverse() : listed.slice(at + 1);
			return ahead.filter((place) => exists(place.slug));
		},
		/** The page open now (null before the first); when it was opened. */
		current(): Visit | null {
			return opened[at] ? { ...opened[at]! } : null;
		},
	};
}

export type Visits = ReturnType<typeof createVisits>;
