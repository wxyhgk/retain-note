import { useEffect, useSyncExternalStore } from 'react';

/**
 * How long a step has been going, as far as this window has watched it (from the first render that saw it going),
 * kept by its key outside the rows (a row drawn anew keeps counting from where it began); one shared ticker of a second
 * for all of them, only while one goes on. And a running clock as it is written: 0:21, 12:04, 1:02:09.
 *
 * After codeg's src/components/message/activity/use-live-elapsed.ts (Apache-2.0; THIRD_PARTY_NOTICES.md).
 */
const MAX_TRACKED = 512;
const startedAt = new Map<string, number>();

let now = 0;
let timer: ReturnType<typeof setInterval> | null = null;
const tickers = new Set<() => void>();

function subscribeTick(listener: () => void): () => void {
	tickers.add(listener);
	if (timer === null) {
		now = Date.now();
		timer = setInterval(() => {
			now = Date.now();
			for (const tick of tickers) tick();
		}, 1000);
	}
	return () => {
		tickers.delete(listener);
		if (tickers.size === 0 && timer !== null) {
			clearInterval(timer);
			timer = null;
		}
	};
}

const noSubscription = () => () => {};

/** How long the step `key` has been going (ms), from `since` when it is known (when it began), else from first seen. */
export function useLiveElapsed(key: string, live: boolean, since?: number): number | null {
	useEffect(() => {
		if (!live || startedAt.has(key)) return;
		startedAt.set(key, since ?? Date.now());
		if (startedAt.size > MAX_TRACKED) {
			const oldest = startedAt.keys().next().value;
			if (oldest !== undefined) startedAt.delete(oldest);
		}
	}, [key, live, since]);
	// (The shared clock as it stands, the same between its ticks: a snapshot that changed at each read looped React.)
	const current = useSyncExternalStore(live ? subscribeTick : noSubscription, () => now, () => 0);
	if (!live) return null;
	const start = startedAt.get(key) ?? since;
	const at = Math.max(current, start ?? 0);
	return start !== undefined ? at - start : null;
}

export function formatClock(ms: number): string {
	const total = Math.floor(ms / 1000);
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const seconds = String(total % 60).padStart(2, '0');
	return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}

/** A running step shows its clock once it has gone on this long. */
export const LIVE_CLOCK_AFTER_MS = 10_000;
