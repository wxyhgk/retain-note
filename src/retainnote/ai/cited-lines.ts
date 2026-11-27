import { citedLines } from '../api/articles.ts';
import { RetainNoteApiError } from '../api/http.ts';

/**
 * The lines an AI's citations name (note-citations.ts), as the server reads them from the article's file: asked once
 * for a while however many chips name them (an answer streaming in draws its chips again at each word), for the chip
 * to be checked and its card to show them.
 */

export type LinesFound = Awaited<ReturnType<typeof citedLines>>;

/** How long what was read is used: the article may be edited meanwhile. */
const KEPT_FOR = 20_000;
const kept = new Map<string, { at: number; found: Promise<LinesFound | null> }>();

/** Lines `from`–`to` of the article `slug`; null when there is no such article. A failure of another kind, thrown. */
export function linesCited(slug: string, from: number, to: number): Promise<LinesFound | null> {
	const key = `${slug}#${from}-${to}`;
	const now = Date.now();
	const known = kept.get(key);
	if (known && now - known.at < KEPT_FOR) return known.found;
	const found = citedLines(slug, from, to).catch((error: unknown) => {
		if (error instanceof RetainNoteApiError && (error.status === 404 || error.status === 400)) return null;
		kept.delete(key);
		throw error;
	});
	kept.set(key, { at: now, found });
	if (kept.size > 400) kept.delete(kept.keys().next().value!);
	return found;
}

/** Whether the article has those lines (true when it cannot be told now: the chip kept, not taken for wrong). */
export async function checkCited(slug: string, from: number, to: number): Promise<boolean> {
	try {
		const found = await linesCited(slug, from, to);
		return Boolean(found?.lines);
	} catch {
		return true;
	}
}
