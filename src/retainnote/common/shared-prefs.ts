import { authorPrefs, setAuthorPref, type PrefKey } from '../api/prefs.ts';
import { watchPrefs, type PrefEvent } from './disk-events.ts';
import { keep, kept } from './kept.ts';

export type { PrefKey };

/**
 * The author's choices that follow them from device to device (其他设备访问: the Mac, an iPad, another browser), kept by
 * the server (server/author-prefs.mjs): the AI panel's starred models, the left column as customized. Each is kept in
 * this browser too, under the key it had before (the first paint reads it at once, and it is there offline): read from
 * here, changed here and on the server, and what the server says (at the start, as another device changes it) put here
 * and told to whoever listens. The first time, a value this browser has and the server does not is given to the server.
 */

/** Where each is kept in this browser (JSON). */
export const PREF_LOCAL: Record<PrefKey, string> = {
	favorites: 'retainnote.ai.favorites',
	sidebarLayout: 'retainnote.sidebar.layout',
	liveCollab: 'retainnote.live-collab',
};
const KEYS = Object.keys(PREF_LOCAL) as PrefKey[];

let device: string | null = null;
/** This page, as it names itself to the server (each change it makes says so; told back, it lets it pass). */
export function deviceId(): string {
	device ??= typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `page-${Math.random().toString(36).slice(2)}-${Date.now()}`;
	return device;
}

const listeners = new Map<PrefKey, Set<(value: unknown) => void>>();
let following = false;
/** Changed here and not yet taken by the server (what it says of them meanwhile is older). */
const unsent = new Map<PrefKey, number>();
let sending: Promise<unknown> = Promise.resolve();

/** The value kept in this browser, or `fallback`. */
export function prefValue<T>(key: PrefKey, fallback: T, check?: (value: unknown) => boolean): T {
	return kept<T>(PREF_LOCAL[key], fallback, check);
}

/** Told when another device (or the server, at the start) changes `key`; returns the function that stops. */
export function onPref(key: PrefKey, listener: (value: unknown) => void): () => void {
	const set = listeners.get(key) ?? new Set();
	listeners.set(key, set);
	set.add(listener);
	return () => set.delete(listener);
}

function taken(key: PrefKey, value: unknown): void {
	if (JSON.stringify(kept<unknown>(PREF_LOCAL[key], null)) === JSON.stringify(value)) return;
	keep(PREF_LOCAL[key], value);
	for (const listener of listeners.get(key) ?? []) listener(value);
}

function send(key: PrefKey, value: unknown): void {
	const round = (unsent.get(key) ?? 0) + 1;
	unsent.set(key, round);
	sending = sending
		.then(() => setAuthorPref(key, value, deviceId()))
		.then(() => {
			if (unsent.get(key) === round) unsent.delete(key);
		})
		// Not reached (the server restarting, offline): given again when the line to it is back.
		.catch(() => {});
}

/** `key` changed here: kept in this browser, and given to the server (every device then has it). */
export function setPref(key: PrefKey, value: unknown): void {
	keep(PREF_LOCAL[key], value);
	if (following) send(key, value);
}

/** What the server has, taken (or, the first time, what only this browser has, given to it); those changed here meanwhile given again. */
function load(): void {
	sending = sending
		.then(() => authorPrefs())
		.then(({ prefs }) => {
			for (const key of KEYS) {
				if (unsent.has(key)) send(key, kept<unknown>(PREF_LOCAL[key], null));
				else if (key in prefs) taken(key, prefs[key]);
				else {
					const own = kept<unknown>(PREF_LOCAL[key], null);
					if (own !== null) send(key, own);
				}
			}
		})
		.catch(() => {});
}

function heard({ key, value, from }: PrefEvent): void {
	if (from === deviceId() || !KEYS.includes(key as PrefKey) || unsent.has(key as PrefKey)) return;
	taken(key as PrefKey, value);
}

/** Follows the server's preferences from now on (the RetainNote's page and its windows, once). */
export function followPrefs(): void {
	if (following) return;
	following = true;
	watchPrefs(heard, load);
	load();
}
