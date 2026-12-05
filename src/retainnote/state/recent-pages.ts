// The pages opened last on this machine, the latest first: what @ in the AI panel offers first (as Notion's 最近), and
// what ⌘K, `@` and `[[` in the editor list first, under 最近打开, before anything is typed. Kept in this browser only.
// From Ramet: packages/web/src/recent-pages.ts, packages/web/src/editor/mention-sources.ts (AGPL): `recentAmong`,
// `renameRecent`, 最近打开 offered with nothing typed.
import { keep, kept } from '../common/kept.ts';

const RECENT_KEY = 'retainnote.recentPages';
const KEPT = 30;

export function recentPages(): string[] {
	return kept<unknown[]>(RECENT_KEY, [], Array.isArray).filter((slug): slug is string => typeof slug === 'string' && !!slug);
}

/** `slug` opened: first now. */
export function rememberRecent(slug: string): void {
	// Storage refused (a private window): @ offers the pages changed last instead; ⌘K lists no 最近打开.
	keep(RECENT_KEY, [slug, ...recentPages().filter((recent) => recent !== slug)].slice(0, KEPT));
}

/** A page given another folder name (published, its address read from its title): still recent, by its new name. */
export function renameRecent(from: string, to: string): void {
	const now = recentPages();
	if (!now.includes(from)) return;
	keep(RECENT_KEY, [...new Set(now.map((slug) => (slug === from ? to : slug)))]);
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
