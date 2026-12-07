import { useSyncExternalStore } from 'react';

import { t } from '@blog/i18n/index.mjs';
import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';

/**
 * When something was said, by the side of Copy as the pointer is on it: 刚刚, 12 分钟前, 14:05 (today), 10月3日 14:05; the
 * whole date and time on hover. After Kettu's message actions (`Came`, src/renderer/src/features/session/entries/
 * message-actions.tsx; the idea, written for RetainNote's turns).
 *
 * Nothing said keeps a time of its own: a turn keeps when it began and ended (TurnRecord). What the author said is the
 * time its turn began (a word in between, 插话, the turn it was said in); an answer, when its turn ended if it ends it,
 * else when the turn began (an answer still coming, or a note between steps, none).
 */
export function messageTimes(items: readonly ConversationItem[]): Map<string, number> {
	const times = new Map<string, number>();
	let begun: number | null = null;
	let ended: number | null = null;
	// The answers of the turn going on, waiting for whether one of them ends it.
	let answers: string[] = [];
	const close = () => {
		const last = answers.at(-1);
		if (last && ended !== null) times.set(last, ended);
		if (begun !== null && ended !== null) for (const id of answers.slice(0, -1)) times.set(id, begun);
		answers = [];
	};
	for (const item of items) {
		if (item.kind === 'user') {
			if (!item.steer) {
				close();
				begun = item.turn?.startedAt ?? null;
				ended = item.turn?.endedAt ?? null;
			}
			const at = item.turn?.startedAt ?? begun;
			if (at !== null) times.set(item.id, at);
		} else if (item.kind === 'message') answers.push(item.id);
	}
	close();
	return times;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const clock = (when: Date) => `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;

/** When, short: 刚刚, 12 分钟前, 14:05 today, 10月3日 14:05 this year, 2025年10月3日 14:05 before. */
export function timeWords(at: number, now = Date.now()): string {
	const ago = Math.max(0, now - at);
	if (ago < MINUTE) return t('刚刚');
	if (ago < HOUR) return t('{n} 分钟前', { n: Math.floor(ago / MINUTE) });
	const when = new Date(at);
	const today = new Date(now);
	if (when.toDateString() === today.toDateString()) return clock(when);
	const day = t('{month}月{day}日 {time}', { month: when.getMonth() + 1, day: when.getDate(), time: clock(when) });
	return when.getFullYear() === today.getFullYear() ? day : t('{year}年{rest}', { year: when.getFullYear(), rest: day });
}

/** When, whole: 2026年10月3日 14:05:09. */
export function fullTime(at: number): string {
	const when = new Date(at);
	return t('{year}年{month}月{day}日 {time}', { year: when.getFullYear(), month: when.getMonth() + 1, day: when.getDate(), time: `${clock(when)}:${String(when.getSeconds()).padStart(2, '0')}` });
}

// One clock for every time shown, a tick each half minute while any is on the page (not one timer each).
// From Kettu: src/renderer/src/lib/use-now.ts (makeClock, adapted: no page-visibility pause).
let now = Date.now();
const listeners = new Set<() => void>();
let ticking: ReturnType<typeof setInterval> | undefined;
function subscribe(listener: () => void): () => void {
	if (!listeners.size) {
		now = Date.now();
		ticking = setInterval(() => {
			now = Date.now();
			for (const each of listeners) each();
		}, 30_000);
	}
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
		if (!listeners.size) clearInterval(ticking);
	};
}
const read = () => now;

/** The time now, again each half minute. */
export function useNow(): number {
	return useSyncExternalStore(subscribe, read, read);
}
