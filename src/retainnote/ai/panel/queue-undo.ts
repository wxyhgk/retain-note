/**
 * A word taken out of the queue (× on it) held a few seconds, to be put back where it was (撤销 in the toast, or ⌘Z
 * outside a field) before it is let go for good: its pictures' object URLs revoked only then.
 */
// From Kettu: src/renderer/src/features/session/queue-undo.ts (adapted: RetainNote's queue lives in the panel, not on a
// host; no attachments to keep on a server, only what goes with the word).

/** How long it can be put back: as long as the toast with 撤销 stays (shell/Toast.tsx). */
export const QUEUE_UNDO_MS = 8000;

/** One taken out: it, and the ids queued before it then (put back after those of them still there). */
export type TakenOut<T> = { said: T; before: string[] };

/** `id` out of `queue`: what is left, and what was taken with where it stood. Null: not in it. */
export function takeOut<T extends { id: string }>(queue: readonly T[], id: string): { rest: T[]; taken: TakenOut<T> } | null {
	const at = queue.findIndex((entry) => entry.id === id);
	if (at < 0) return null;
	return { rest: queue.filter((_, index) => index !== at), taken: { said: queue[at]!, before: queue.slice(0, at).map((entry) => entry.id) } };
}

/**
 * `taken` back in `queue` where it was: after the words queued before it that are still there (those said meanwhile
 * gone from the front), before the rest, those after it and any queued since. Already back: the queue as it is.
 */
export function putBack<T extends { id: string }>(queue: readonly T[], taken: TakenOut<T>): T[] {
	if (queue.some((entry) => entry.id === taken.said.id)) return [...queue];
	const before = new Set(taken.before);
	const at = queue.findIndex((entry) => !before.has(entry.id));
	return at < 0 ? [...queue, taken.said] : [...queue.slice(0, at), taken.said, ...queue.slice(at)];
}

type Timers = { set(run: () => void, ms: number): unknown; clear(timer: unknown): void };
const realTimers: Timers = { set: (run, ms) => setTimeout(run, ms), clear: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>) };

/**
 * The one held at a time: `hold` lets go of one held before (`settle`), `undo` puts the held one back (`restore`),
 * `commit` lets it go now. A key listener (⌘Z, Ctrl+Z elsewhere) only while one is held.
 */
export function createQueueUndo<T extends { id: string }>({ restore, settle, timers = realTimers, keys }: { restore(taken: TakenOut<T>): void; settle(said: T): void; timers?: Timers; keys?: EventTarget | null }) {
	let held: { taken: TakenOut<T>; timer: unknown } | null = null;
	const onKey = (event: Event) => {
		if (held && undoKey(event as KeyboardEvent)) {
			event.preventDefault();
			undo();
		}
	};
	const release = (): { taken: TakenOut<T> } | null => {
		const was = held;
		if (!was) return null;
		held = null;
		timers.clear(was.timer);
		keys?.removeEventListener('keydown', onKey);
		return was;
	};
	function commit(): void {
		const was = release();
		if (was) settle(was.taken.said);
	}
	function undo(): boolean {
		const was = release();
		if (!was) return false;
		restore(was.taken);
		return true;
	}
	return {
		hold(taken: TakenOut<T>): void {
			commit();
			held = { taken, timer: timers.set(commit, QUEUE_UNDO_MS) };
			keys?.addEventListener('keydown', onKey);
		},
		undo,
		commit,
		/** The id of the one held (none: null). */
		held: (): string | null => held?.taken.said.id ?? null,
	};
}

/** ⌘Z (Ctrl+Z off a Mac) pressed outside anything typed in: there, it undoes what is typed. */
export function undoKey(event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'repeat' | 'isComposing' | 'defaultPrevented' | 'target'>): boolean {
	if (event.defaultPrevented || event.isComposing || event.repeat || event.shiftKey || event.altKey) return false;
	if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'z') return false;
	const target = event.target as { closest?(selector: string): unknown; isContentEditable?: boolean } | null;
	return !(target?.isContentEditable || target?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"], .xterm'));
}
