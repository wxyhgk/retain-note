import { keep, kept } from '../../common/kept.ts';

/**
 * Where each conversation was being read when it was left (after t3code's useTimelinePositionRestore, the idea only):
 * the row at the top of the screen (by its key) and how far into it, and how many items it had then. Opened again
 * with nothing new since, there; with something new (or read at its end), at its end as before. Kept in this browser,
 * the latest PLACES_MAX.
 */

const KEY = 'retainnote.ai-reading';
const PLACES_MAX = 60;

export type ReadingPlace = { row: string; offset: number; count: number; at: number; block?: ReadingBlock };

// Kettu's features/session/reading-block.ts inspired the paragraph anchor. Both of our
// renderers give each block its original Markdown. Store only its numeric fingerprint,
// never the answer itself. The row key and offset remain the fallback for older places.
type ReadingBlock = { index: number; signature: number; before?: number; after?: number; width: number; height: number; into: number };
const BLOCKS = '.ai-message .ai-block[data-markdown]';

function signature(block: HTMLElement): number {
	const text = block.dataset.markdown ?? '';
	let value = text.length;
	for (let i = 0; i < Math.min(120, text.length); i++) value = Math.imul(value, 31) + text.charCodeAt(i);
	return value >>> 0;
}

/** The first readable block in this row. A negative inset keeps the gap before it. */
export function readingBlock(row: HTMLElement, top: number): ReadingBlock | undefined {
	const blocks = row.querySelectorAll<HTMLElement>(BLOCKS);
	for (let index = 0; index < blocks.length; index++) {
		const block = blocks[index]!;
		const box = block.getBoundingClientRect();
		if (box.height <= 0 || box.bottom <= top + 1) continue;
		if (box.top > top + 36) break;
		return {
			index, signature: signature(block),
			before: index > 0 ? signature(blocks[index - 1]!) : undefined,
			after: index + 1 < blocks.length ? signature(blocks[index + 1]!) : undefined,
			width: box.width, height: box.height, into: top - box.top,
		};
	}
	return undefined;
}

/** Offset into the row after a reflow. If a preview or a list was split differently,
 * prefer a repeated paragraph with the same neighbours, then the nearest occurrence. */
export function readingOffset(row: HTMLElement, saved: ReadingBlock | undefined): number | null {
	if (!saved || !Number.isSafeInteger(saved.index) || !(saved.height > 0) || !Number.isFinite(saved.into)) return null;
	const blocks = row.querySelectorAll<HTMLElement>(BLOCKS);
	const neighbours = (i: number) =>
		Number(saved.before === undefined || (i > 0 && signature(blocks[i - 1]!) === saved.before))
		+ Number(saved.after === undefined || (i + 1 < blocks.length && signature(blocks[i + 1]!) === saved.after));
	let match: HTMLElement | undefined = blocks[saved.index];
	if (!match || signature(match) !== saved.signature || neighbours(saved.index) !== 2) {
		let best = -1;
		let distance = Infinity;
		match = undefined;
		for (let i = 0; i < blocks.length; i++) {
			if (signature(blocks[i]!) !== saved.signature) continue;
			const score = neighbours(i);
			if (score > best || (score === best && Math.abs(i - saved.index) < distance)) {
				best = score;
				distance = Math.abs(i - saved.index);
				match = blocks[i];
			}
		}
	}
	if (!match) return null;
	const box = match.getBoundingClientRect();
	if (!box.width || !box.height) return null;
	const into = saved.into > 0 && Math.abs(box.width - saved.width) > 1 ? saved.into * box.height / saved.height : saved.into;
	return box.top - row.getBoundingClientRect().top + into;
}

let places: Record<string, ReadingPlace> | null = null;

function read(): Record<string, ReadingPlace> {
	places ??= kept<Record<string, ReadingPlace>>(KEY, {}, (value) => typeof value === 'object' && value !== null && !Array.isArray(value));
	return places;
}

/** The learned average row height of `id` (Transcript.tsx's row guess), kept per conversation. */
const GUESS_KEY = 'retainnote.ai-row-guess';
let guesses: Record<string, { guess: number; at: number }> | null = null;
function readGuesses(): Record<string, { guess: number; at: number }> {
	guesses ??= kept<Record<string, { guess: number; at: number }>>(GUESS_KEY, {}, (value) => typeof value === 'object' && value !== null && !Array.isArray(value));
	return guesses;
}
/** The row-height guess learned for `id` last time, if a sane one was kept. */
export function guessOf(id: string | null | undefined): number | null {
	if (!id) return null;
	const entry = readGuesses()[id];
	return entry && typeof entry.guess === 'number' && entry.guess >= 40 && entry.guess <= 2000 ? entry.guess : null;
}
/** Remember `id`'s learned row-height guess (the latest 60 conversations). */
export function keepGuess(id: string | null | undefined, guess: number): void {
	if (!id) return;
	guesses = Object.fromEntries(Object.entries({ ...readGuesses(), [id]: { guess, at: Date.now() } }).sort((a, b) => b[1].at - a[1].at).slice(0, 60));
	keep(GUESS_KEY, guesses);
}

/** Where `id` was left, if it was left away from its end. */
export function placeOf(id: string): ReadingPlace | null {
	const place = read()[id];
	return place && typeof place.row === 'string' && typeof place.offset === 'number' && typeof place.count === 'number' ? place : null;
}

/** `id` left at `place` (null: at its end, nothing to keep). */
export function keepPlace(id: string, place: Omit<ReadingPlace, 'at'> | null): void {
	const all = { ...read() };
	if (place) all[id] = { ...place, at: Date.now() };
	else if (all[id]) delete all[id];
	else return;
	places = Object.fromEntries(
		Object.entries(all)
			.sort((a, b) => b[1].at - a[1].at)
			.slice(0, PLACES_MAX),
	);
	keep(KEY, places);
}

/**
 * Where to open `id` with `keys` (its rows' keys) and `count` items: the row it was left at and how far into it, when
 * it is there and nothing came since; else null (at its end).
 */
export function openAt(place: ReadingPlace | null, keys: readonly string[], count: number): { index: number; offset: number } | null {
	if (!place || place.count !== count) return null;
	const index = keys.indexOf(place.row);
	return index < 0 ? null : { index, offset: Math.max(0, place.offset) };
}

/** The row at the top of `scroller` (Virtuoso's rows, `data-index`) and how far it is scrolled into it. */
export function topRowOf(scroller: HTMLElement): { index: number; offset: number } | null {
	const top = scroller.getBoundingClientRect().top;
	for (const row of scroller.querySelectorAll<HTMLElement>('[data-index]')) {
		const box = row.getBoundingClientRect();
		if (box.height > 0 && box.bottom > top + 1) return { index: Number(row.dataset.index), offset: Math.round(top - box.top) };
	}
	return null;
}

/**
 * The line being read kept where it is on the screen as the column's width changes (the words wrap anew): the browser
 * keeps a paragraph's start where it was, losing the line in a long one. Lifted from t3code
 * (apps/web/src/lib/preserveReadingPosition.ts, MIT; THIRD_PARTY_NOTICES.md). `enabled`: only while it is (away from
 * the end: at the end the list follows it). Returns the function that stops.
 */
export function preserveReadingPosition(scroller: HTMLElement, enabled: () => boolean = () => true): () => void {
	let width = scroller.clientWidth;
	let anchor: { range: Range; top: number } | null = null;
	let frame: number | null = null;
	const doc = scroller.ownerDocument;

	const capture = () => {
		if (frame !== null || scroller.clientWidth !== width) return;
		anchor = null;
		if (!enabled() || scroller.scrollTop === 0) return;
		const box = scroller.getBoundingClientRect();
		// A point near the top takes the words there rather than a paragraph's box; looked for in the first few lines.
		const x = box.left + box.width / 2;
		for (let inset = Math.min(24, box.height / 2); inset < Math.min(64, box.height); inset += 8) {
			const y = box.top + inset;
			const range = doc.createRange();
			const position = (doc as Document & { caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null }).caretPositionFromPoint?.(x, y);
			if (position) range.setStart(position.offsetNode, position.offset);
			else {
				const fallback = doc.caretRangeFromPoint?.(x, y);
				if (!fallback) continue;
				range.setStart(fallback.startContainer, fallback.startOffset);
			}
			range.collapse(true);
			if (!scroller.contains(range.startContainer) || range.startContainer.nodeType !== Node.TEXT_NODE) continue;
			const top = range.getBoundingClientRect().top - box.top;
			if (top >= 0 && top < scroller.clientHeight) {
				anchor = { range, top };
				break;
			}
		}
	};
	const restore = () => {
		if (!enabled() || !anchor || anchor.range.startContainer.nodeType !== Node.TEXT_NODE || !scroller.contains(anchor.range.startContainer)) return;
		const delta = anchor.range.getBoundingClientRect().top - scroller.getBoundingClientRect().top - anchor.top;
		if (Math.abs(delta) > 0.5) scroller.scrollTop += delta;
	};
	const observer = new ResizeObserver(() => {
		const next = scroller.clientWidth;
		if (next === width) return capture();
		width = next;
		restore();
		if (frame !== null) cancelAnimationFrame(frame);
		// The list's rows may be measured anew in the next frame: the same words kept there then too.
		frame = requestAnimationFrame(() => {
			restore();
			frame = null;
			capture();
		});
	});
	observer.observe(scroller);
	const interrupt = () => {
		if (frame !== null) cancelAnimationFrame(frame);
		anchor = null;
		// Scrolled by the reader: that wins over a correction waiting; the next frame takes where they are.
		frame = requestAnimationFrame(() => {
			frame = null;
			width = scroller.clientWidth;
			capture();
		});
	};
	// As it is scrolled: taken once a frame at most (where the words are is asked of the layout, a few times).
	let soon = 0;
	const captureSoon = () => {
		soon ||= requestAnimationFrame(() => {
			soon = 0;
			capture();
		});
	};
	scroller.addEventListener('scroll', captureSoon, { passive: true });
	scroller.addEventListener('wheel', interrupt, { passive: true });
	scroller.addEventListener('touchmove', interrupt, { passive: true });
	return () => {
		observer.disconnect();
		if (frame !== null) cancelAnimationFrame(frame);
		cancelAnimationFrame(soon);
		scroller.removeEventListener('scroll', captureSoon);
		scroller.removeEventListener('wheel', interrupt);
		scroller.removeEventListener('touchmove', interrupt);
	};
}
