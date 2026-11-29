import { createStore } from './store.ts';

export type ToastOptions = {
	error?: boolean;
	/** A button in the message (撤销), which closes it. */
	action?: { label: string; run: () => void };
	/** Work still going on (发送到 Notion…): stays until another message, and one with the same name changes it in place. */
	ongoing?: string;
};

/** The message shown (shell/Toast.tsx draws it): one at a time, the latest. */
export type ToastShown = { round: number; message: string; error: boolean; action?: ToastOptions['action']; ongoing?: string };

export const toasts = createStore<{ shown: ToastShown | null }>({ shown: null });
let round = 0;
let queued: Omit<ToastShown, 'round'> | null = null;

/** A short message at the bottom of the window, for what happens away from where the author is looking. */
export function showToast(message: string, options: boolean | ToastOptions = false): void {
	const { error = false, action, ongoing } = typeof options === 'boolean' ? { error: options } : options;
	const now = toasts.get().shown;
	if (now?.action && !action && !error) {
		queued = { message, error, ongoing };
		return;
	}
	if (error) queued = null;
	toasts.set({ shown: { round: ongoing && now?.ongoing === ongoing ? now.round : ++round, message, error, action, ongoing } });
}

/** Closes a toast only if it is still the one whose timer or action fired. */
export function dismissToast(expectedRound: number): void {
	if (toasts.get().shown?.round !== expectedRound) return;
	const next = queued;
	queued = null;
	toasts.set({ shown: next ? { ...next, round: ++round } : null });
}
