/** Shared type-only contract between the renderer and Electron's sandboxed preload. */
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
		/** Maximize/unmaximize the window (the Electron shell's title bar double-click; Tauri's goes by invoke). */
		toggleMaximize?: () => Promise<void>;
		/** What saves the page before the app goes: the installer's upgrade, a quit with edits not saved. */
		onPrepareUpgrade?: (save: () => Promise<boolean>) => void;
		/** Whether the page has edits not saved yet: with some, a quit has them saved first. */
		tellUnsaved?: (unsaved: boolean) => void;
		/** The tray's words in the page's language, and what its 新建页面 does here. Called once the page can make pages. */
		connectTray?: (words: { open: string; newPage: string; quit: string }, newPage: () => void) => void;
	};
	browser: BrowserApi;
};
