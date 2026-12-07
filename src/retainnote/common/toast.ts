import { createStore } from './store.ts';

export type ToastOptions = {
	error?: boolean;
	/** A button in the message (撤销), which closes it. */
	action?: { label: string; run: () => void };
	/** Work still going on (发送到 Notion…): stays until another message, and one with the same name changes it in place. */
	ongoing?: string;
	/** What the message names, each a button going to it (the conversations that finished together); each closes it. */
	links?: Array<{ label: string; run: () => void }>;
	/** One that gathers (the AI's notices): while one with the same name shows, changed in place, its time counted again. */
	merge?: string;
};

/** The message shown (shell/Toast.tsx draws it): one at a time, the latest. */
export type ToastShown = { round: number; message: string; error: boolean; action?: ToastOptions['action']; ongoing?: string; links?: ToastOptions['links']; merge?: string; /** Changed in place this many times: its time counted from the last. */ version?: number };

export const toasts = createStore<{ shown: ToastShown | null }>({ shown: null });
let round = 0;
let queued: Omit<ToastShown, 'round'> | null = null;

/** A short message at the bottom of the window, for what happens away from where the author is looking. */
export function showToast(message: string, options: boolean | ToastOptions = false): void {
	const { error = false, action, ongoing, links, merge } = typeof options === 'boolean' ? { error: options } : options;
	const now = toasts.get().shown;
	if ((now?.action || now?.links?.length) && !action && !links?.length && !error) {
		queued = { message, error, ongoing };
		return;
	}
	if (error) queued = null;
	const inPlace = Boolean((ongoing && now?.ongoing === ongoing) || (merge && now?.merge === merge));
	// One with a button put aside by another with a button (整理好了… 打开, then the page open merged with what the AI
	// wrote in it, 查看): shown again after it, not lost.
	if (!error && !inPlace && (action || links?.length) && (now?.action || now?.links?.length)) {
		const { round: _round, version: _version, ...aside } = now;
		queued = aside;
	}
	toasts.set({ shown: { round: inPlace ? now!.round : ++round, message, error, action, ongoing, ...(links?.length ? { links } : {}), ...(merge ? { merge, version: inPlace ? (now!.version ?? 0) + 1 : 0 } : {}) } });
}

/** The toast showing, if it is one that gathers under `merge` (still there to be added to). */
export function gathering(merge: string): ToastShown | null {
	const now = toasts.get().shown;
	return now?.merge === merge ? now : null;
}

/** Closes a toast only if it is still the one whose timer or action fired. */
export function dismissToast(expectedRound: number): void {
	if (toasts.get().shown?.round !== expectedRound) return;
	const next = queued;
	queued = null;
	toasts.set({ shown: next ? { ...next, round: ++round } : null });
}
