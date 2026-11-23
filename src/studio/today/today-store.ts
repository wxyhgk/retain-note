import { useEffect, useState } from 'react';

import { readToday, readTodayLight, type TodayLight, type TodayShown } from '../api/today.ts';
import { watchToday } from '../common/disk-events.ts';
import { createStore, useStore } from '../shell/store.ts';

/**
 * 今天's data, followed while something shows it: the 今天 page (all of it) and the status line (its part only,
 * `?light=1`; all of it while the page is shown too, which has it). Read again when the server says what there is
 * today changed (`/api/studio/events`, `event: today`; the pages written only for the page), when the window is
 * looked at again, and every so often while it is (what the server cannot say: a brief made, proposals made).
 */
export type TodayState = {
	/** All of it (null: not read yet, or no page shows it). */
	full: TodayShown | null;
	/** The status line's part: all of it when that was read last. */
	light: TodayLight | null;
	/** Why it could not be read last (null: it was). */
	failed: string | null;
};

const store = createStore<TodayState>({ full: null, light: null, failed: null });
const EVERY = 30_000;
const AFTER_NEWS = 120;

let wantFull = 0;
let wantLight = 0;
let reading: Promise<void> | null = null;
let again = false;
let stopNews: (() => void) | null = null;
let poll = 0;
let soon = 0;

async function readOnce(): Promise<void> {
	try {
		if (wantFull > 0) {
			const full = await readToday();
			store.set({ full, light: full, failed: null });
		} else {
			store.set({ light: await readTodayLight(), failed: null });
		}
	} catch (error) {
		store.set({ failed: error instanceof Error ? error.message : String(error) });
	}
}

/** Read now: once at a time, once more after if asked meanwhile. */
export function refreshToday(): Promise<void> {
	if (reading) {
		again = true;
		return reading;
	}
	reading = (async () => {
		do {
			again = false;
			await readOnce();
		} while (again);
		reading = null;
	})();
	return reading;
}

const looked = () => {
	if (document.visibilityState === 'visible') void refreshToday();
};

function start(): void {
	stopNews = watchToday((parts) => {
		// A page written: only the page lists those.
		if (wantFull === 0 && parts.length && parts.every((part) => part === 'pages')) return;
		window.clearTimeout(soon);
		soon = window.setTimeout(() => void refreshToday(), AFTER_NEWS);
	});
	poll = window.setInterval(looked, EVERY);
	document.addEventListener('visibilitychange', looked);
}

function stop(): void {
	stopNews?.();
	stopNews = null;
	window.clearInterval(poll);
	window.clearTimeout(soon);
	document.removeEventListener('visibilitychange', looked);
}

/** Followed (`full`: all of it) while something shows it. Returns the function that stops. */
function follow(full: boolean): () => void {
	if (full) wantFull += 1;
	else wantLight += 1;
	if (wantFull + wantLight === 1) start();
	// All of it wanted now, and only a part read before: read at once.
	if (!full ? !store.get().light : !store.get().full || wantFull === 1) void refreshToday();
	return () => {
		if (full) wantFull -= 1;
		else wantLight -= 1;
		if (wantFull + wantLight === 0) stop();
	};
}

/** 今天's data, drawn again as it changes; followed while the component is there. */
export function useToday(full: boolean): TodayState {
	useEffect(() => follow(full), [full]);
	return useStore(store);
}

/** The time now, again every `every` ms while `ticking` (how long things have gone on, counted). */
export function useNow(ticking: boolean, every = 1000): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (!ticking) return;
		setNow(Date.now());
		const timer = window.setInterval(() => setNow(Date.now()), every);
		return () => window.clearInterval(timer);
	}, [ticking, every]);
	return now;
}
