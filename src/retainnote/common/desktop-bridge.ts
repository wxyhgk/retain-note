export type BrowserTab = { id: string; title: string; url: string; active: boolean };
export type BrowserBounds = { x: number; y: number; width: number; height: number };
export type BrowserAction = { type: 'click' | 'type' | 'fill'; ref: string; text?: string };
export type BrowserSnapshot = { snapshot: string; refs: number; revision: number; url: string; title: string };
export type BrowserScreenshot = { mediaType: 'image/png'; data: string };
export type BrowserApi = {
	listTabs(): Promise<BrowserTab[]>;
	createTab(url?: string): Promise<string>;
	selectTab(id: string): Promise<void>;
	navigate(id: string, url: string): Promise<void>;
	setBounds(id: string, bounds: BrowserBounds | null): Promise<void>;
	history(id: string, action: 'back' | 'forward' | 'reload'): Promise<void>;
	action(id: string, action: BrowserAction): Promise<unknown>;
	snapshot(id: string): Promise<BrowserSnapshot>;
	screenshot(id: string): Promise<BrowserScreenshot>;
	selection(id: string): Promise<string>;
	closeTab(id: string): Promise<void>;
};

export type ElectronDesktop = {
	platform: 'electron';
	reviewToken: string | null;
	window: {
		close(): Promise<void>;
		setZoom(value: 'in' | 'out' | 'reset' | number): Promise<number>;
		notify(notice: { title: string; body?: string }): Promise<void>;
		choose(action: 'rescue' | 'wait'): Promise<void>;
	};
	browser: BrowserApi;
};

type TauriInternals = {
	invoke(command: string, args?: Record<string, unknown>): Promise<unknown>;
};

declare global {
	interface Window {
		retainNoteDesktop?: ElectronDesktop;
		retainNoteReviewToken?: string | null;
		__TAURI_INTERNALS__?: TauriInternals;
	}
}

export type DesktopBridge =
	| { platform: 'electron'; electron: ElectronDesktop; reviewToken: string | null }
	| { platform: 'tauri'; invoke: TauriInternals['invoke']; reviewToken: string | null };

/** Platform detection stays here so RetainNote UI code does not depend on shell-specific globals. */
export function desktopBridge(): DesktopBridge | null {
	if (window.retainNoteDesktop) {
		return { platform: 'electron', electron: window.retainNoteDesktop, reviewToken: window.retainNoteDesktop.reviewToken };
	}
	const tauri = window.__TAURI_INTERNALS__;
	if (tauri) return { platform: 'tauri', invoke: tauri.invoke.bind(tauri), reviewToken: window.retainNoteReviewToken ?? null };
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
