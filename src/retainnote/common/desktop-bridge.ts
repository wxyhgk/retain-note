import type { ElectronDesktop } from '../../../tools/retainnote-electron/src/desktop-api';
export type { BrowserTab, BrowserBounds, BrowserAction, BrowserSnapshot, BrowserScreenshot, BrowserApi, ElectronDesktop } from '../../../tools/retainnote-electron/src/desktop-api';

type TauriInternals = {
	invoke?(command: string, args?: Record<string, unknown>): Promise<unknown>;
};
type TauriInvoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

declare global {
	interface Window {
		retainNoteDesktop?: ElectronDesktop;
		retainNoteReviewToken?: string | null;
		__TAURI_INTERNALS__?: TauriInternals;
	}
}

export type DesktopBridge =
	| { platform: 'electron'; electron: ElectronDesktop; reviewToken: string | null }
	// invoke null: RetainNote.app's page without Tauri's commands (an older app; a test's stand-in). It is still the
	// app's (notices, closing its window go by retainnote-action://); only what needs a command (the browser pane) is not there.
	| { platform: 'tauri'; invoke: TauriInvoke | null; reviewToken: string | null };

/** Platform detection stays here so RetainNote UI code does not depend on shell-specific globals. */
export function desktopBridge(): DesktopBridge | null {
	if (window.retainNoteDesktop) {
		return { platform: 'electron', electron: window.retainNoteDesktop, reviewToken: window.retainNoteDesktop.reviewToken };
	}
	const tauri = window.__TAURI_INTERNALS__;
	// invoke looked for, not assumed: `undefined.bind` here stopped the whole page from starting.
	if (tauri) return { platform: 'tauri', invoke: typeof tauri.invoke === 'function' ? tauri.invoke.bind(tauri) : null, reviewToken: window.retainNoteReviewToken ?? null };
	return null;
}

/** The old Tauri notification URL stays behind this adapter while both shells are supported. */
export function notifyDesktop(title: string, body = ''): void {
	const bridge = desktopBridge();
	if (bridge?.platform === 'electron') {
		void bridge.electron.window.notify({ title, body });
		return;
	}
	if (bridge?.platform !== 'tauri') return;
	const frame = document.createElement('iframe');
	frame.hidden = true;
	frame.dataset.notice = '';
	frame.src = 'retainnote-action://notify?' + new URLSearchParams({ title, body });
	document.body.append(frame);
	setTimeout(() => frame.remove(), 2000);
}
