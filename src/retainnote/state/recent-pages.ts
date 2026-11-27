// The pages opened last on this machine, the latest first: what @ in the AI panel offers first (as Notion's 最近).
import { keep, kept } from '../common/kept';

const RECENT_KEY = 'retainnote.recentPages';
const KEPT = 30;

export function recentPages(): string[] {
	return kept<unknown[]>(RECENT_KEY, [], Array.isArray).filter((slug): slug is string => typeof slug === 'string' && !!slug);
}

/** `slug` opened: first now. */
export function rememberRecent(slug: string): void {
	// Storage refused (a private window): @ offers the pages changed last instead.
	keep(RECENT_KEY, [slug, ...recentPages().filter((recent) => recent !== slug)].slice(0, KEPT));
}
