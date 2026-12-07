import { keep, kept } from '../common/kept.ts';

/**
 * When each conversation was last looked at (shown in the AI panel), in this browser: what chat-status.ts dates a turn
 * done or failed by (做完了没看). Before this was first kept, all is taken as seen (`since`): old conversations are not
 * all marked at once. At most SEEN_MAX remembered, the latest kept.
 */

const KEY = 'retainnote.chat-seen';
const SEEN_MAX = 400;

type Seen = { since: number; at: Record<string, number> };

const listeners = new Set<() => void>();
let memory: Seen | null = null;

function read(): Seen {
	if (memory) return memory;
	const stored = kept<Seen | null>(KEY, null, (value) => typeof value === 'object' && value !== null && typeof (value as Seen).since === 'number' && typeof (value as Seen).at === 'object');
	memory = stored ?? { since: Date.now(), at: {} };
	if (!stored) keep(KEY, memory);
	return memory;
}

/** When `id` was last looked at (ms): when it was, or when this began to be kept. */
export function seenAt(id: string): number {
	const seen = read();
	return seen.at[id] ?? seen.since;
}

/** `id` looked at now (or at `at`): what it did before then is seen. */
export function markSeen(id: string, at = Date.now()): void {
	const seen = read();
	if ((seen.at[id] ?? 0) >= at) return;
	const entries = Object.entries({ ...seen.at, [id]: at })
		.sort((a, b) => b[1] - a[1])
		.slice(0, SEEN_MAX);
	memory = { since: seen.since, at: Object.fromEntries(entries) };
	keep(KEY, memory);
	for (const listener of listeners) listener();
}

/**
 * `id` taken as not looked at since `before` (ms; its last turn's end): 做完了没看 again, as OpenChamber's 「标为未读」
 * (components/session/SessionReadMenuItem.tsx). Kept as a time just before it, so that the next look settles it.
 */
export function markUnseen(id: string, before: number): void {
	const seen = read();
	const at = Math.max(0, before - 1);
	if ((seen.at[id] ?? seen.since) <= at) return;
	memory = { since: seen.since, at: { ...seen.at, [id]: at } };
	keep(KEY, memory);
	for (const listener of listeners) listener();
}

/** Told when what was seen changes; returns the function that stops. */
export function onSeen(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}
