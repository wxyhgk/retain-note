// The pages opened last on this machine, the latest first: what @ in the AI panel offers first (as Notion's 最近), and
// what ⌘K, `@` and `[[` in the editor list first, under 最近打开, before anything is typed. Kept in this browser only.
// From Ramet: packages/web/src/recent-pages.ts, packages/web/src/editor/mention-sources.ts (AGPL): `recentAmong`,
// `renameRecent`, 最近打开 offered with nothing typed.
import { keep, kept } from '../common/kept.ts';

const RECENT_KEY = 'retainnote.recentPages';
/** When each of them was opened last (ms), beside the list: one kept before there were times has none. */
const TIMES_KEY = 'retainnote.recentTimes';
const KEPT = 30;

export function recentPages(): string[] {
	return kept<unknown[]>(RECENT_KEY, [], Array.isArray).filter((slug): slug is string => typeof slug === 'string' && !!slug);
}

/** When the pages were opened last on this machine, by folder name (⌘K lists them by day). */
export function recentTimes(): Record<string, number> {
	const times = kept<Record<string, unknown>>(TIMES_KEY, {}, (value) => typeof value === 'object' && value !== null && !Array.isArray(value));
	return Object.fromEntries(Object.entries(times).filter((entry): entry is [string, number] => typeof entry[1] === 'number'));
}

/** `slug` opened: first now. */
export function rememberRecent(slug: string, now = Date.now()): void {
	// Storage refused (a private window): @ offers the pages changed last instead; ⌘K lists no 最近打开.
	const pages = [slug, ...recentPages().filter((recent) => recent !== slug)].slice(0, KEPT);
	const times = { ...recentTimes(), [slug]: now };
	keep(RECENT_KEY, pages);
	keep(TIMES_KEY, Object.fromEntries(pages.flatMap((page) => (times[page] === undefined ? [] : [[page, times[page]]]))));
}

/** A page given another folder name (published, its address read from its title): still recent, by its new name. */
export function renameRecent(from: string, to: string): void {
	const now = recentPages();
	if (!now.includes(from)) return;
	keep(RECENT_KEY, [...new Set(now.map((slug) => (slug === from ? to : slug)))]);
	const { [from]: opened, ...times } = recentTimes();
	if (opened !== undefined) keep(TIMES_KEY, { ...times, [to]: opened });
}

/**
 * Of the pages there are (`existing`), those opened last, the latest first, at most `count`: those deleted since left
 * out, and `except` (the page open: going there is going nowhere).
 */
export function recentAmong<T extends { slug: string }>(existing: readonly T[], { except = null, count = 8 }: { except?: string | null; count?: number } = {}): T[] {
	const bySlug = new Map(existing.map((entry) => [entry.slug, entry]));
	const found: T[] = [];
	for (const slug of recentPages()) {
		const entry = bySlug.get(slug);
		if (!entry || slug === except) continue;
		found.push(entry);
		if (found.length >= count) break;
	}
	return found;
}
