import { keep, kept } from './kept.ts';

/**
 * What is written to each conversation and not sent yet, by its id (after t3code's per-thread composer drafts,
 * apps/web/src/composerDraftStore.ts, MIT; the idea only): the words kept in this browser (they are there after a
 * reload), what goes with them (pictures, files, quotes, pastes) for this visit only. The AI panel keeps and takes them
 * (ai/panel/panel-drafts.ts); the chat list marks the conversations that have one (草稿).
 */

const KEY = 'retainnote.chat-drafts';
/** At most this many conversations' words kept (the latest written). */
const DRAFTS_MAX = 100;
/** How long a draft's words may be kept (characters): a whole article pasted in is not kept in the browser. */
const WORDS_MAX = 20_000;

type Kept = Record<string, { text: string; at: number }>;

const listeners = new Set<() => void>();
let words: Kept | null = null;
/** Those with something besides words (this visit only). */
const withMore = new Set<string>();

function read(): Kept {
	words ??= kept<Kept>(KEY, {}, (value) => typeof value === 'object' && value !== null && !Array.isArray(value));
	return words;
}

function told(): void {
	for (const listener of listeners) listener();
}

/** The words written to `id` and not sent ('' for none). */
export function draftWords(id: string): string {
	return read()[id]?.text ?? '';
}

/** Whether something is written to `id` and not sent (words, or what goes with them). */
export function hasDraft(id: string): boolean {
	return Boolean(read()[id]?.text.trim()) || withMore.has(id);
}

/** What is written to `id` now: its words (kept), whether anything goes with them. Nothing: forgotten. */
export function keepDraft(id: string, text: string, more = false): void {
	const all = read();
	const had = hasDraft(id);
	const same = (all[id]?.text ?? '') === text;
	if (more) withMore.add(id);
	else withMore.delete(id);
	if (!same) {
		const next = { ...all };
		if (text.trim() && text.length <= WORDS_MAX) next[id] = { text, at: Date.now() };
		else delete next[id];
		const entries = Object.entries(next)
			.sort((a, b) => b[1].at - a[1].at)
			.slice(0, DRAFTS_MAX);
		words = Object.fromEntries(entries);
		keep(KEY, words);
	}
	if (had !== hasDraft(id)) told();
}

/** Told when which conversations have a draft changes; returns the function that stops. */
export function onDrafts(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}
