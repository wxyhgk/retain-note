import type { MenuItemConstructorOptions } from 'electron';

/** The tray menu's words. The page gives them in the language chosen (its t()); until it has loaded, the Chinese they are written in. */
export type TrayWords = { open: string; newPage: string; quit: string };
export const SOURCE_WORDS: TrayWords = { open: '打开 RetainNote', newPage: '新建页面', quit: '退出 RetainNote' };

export type TrayActions = { open(): void; newPage(): void; quit(): void };

/**
 * What the tray is on this system, or null where the app has none (Linux: many desktops show no tray at all).
 * `clickOpens`: Windows opens the app on a click and the menu on a right click; the macOS menu bar opens the menu on either.
 */
export function trayLook(platform: string): { icon: string; clickOpens: boolean } | null {
	// The .ico holds a picture per display scale, and Windows takes the one it needs.
	if (platform === 'win32') return { icon: 'tray.ico', clickOpens: true };
	// Electron reads "Template" and "@2x" in the file names: black and clear, recoloured by the menu bar.
	if (platform === 'darwin') return { icon: 'trayTemplate.png', clickOpens: false };
	return null;
}

/** The words the page said, each checked: one that is missing or is not a word stays as written here. */
export function trayWords(said: unknown): TrayWords {
	const given = (said && typeof said === 'object' ? said : {}) as Record<string, unknown>;
	const word = (key: keyof TrayWords) => {
		const value = given[key];
		return typeof value === 'string' && value.trim() ? value.trim().slice(0, 80) : SOURCE_WORDS[key];
	};
	return { open: word('open'), newPage: word('newPage'), quit: word('quit') };
}

export function trayMenu(words: TrayWords, canMakePage: boolean, act: TrayActions): MenuItemConstructorOptions[] {
	// In a menu label Windows takes a lone & for the letter to underline.
	const label = (word: string) => word.replaceAll('&', '&&');
	return [
		{ label: label(words.open), click: () => act.open() },
		{ label: label(words.newPage), enabled: canMakePage, click: () => act.newPage() },
		{ type: 'separator' },
		{ label: label(words.quit), click: () => act.quit() },
	];
}

export type RevealStep = 'create' | 'restore' | 'show' | 'focus' | 'activate';

/** How the main window comes to the front, whatever became of it: closed for good, minimized, hidden or behind others. */
export function revealSteps(state: { platform: string; started: boolean; quitting: boolean; window: 'none' | 'minimized' | 'other' }): RevealStep[] {
	// Starting, the window is on its way; quitting, a new one would start the server again.
	if (!state.started || state.quitting) return [];
	const steps: RevealStep[] = state.window === 'none' ? ['create'] : state.window === 'minimized' ? ['restore', 'show', 'focus'] : ['show', 'focus'];
	// A click in the macOS menu bar leaves the app that was in front active.
	return state.platform === 'darwin' ? [...steps, 'activate'] : steps;
}

/** The parts of Electron's Tray used here. */
export type TrayPort = {
	setToolTip(text: string): void;
	setContextMenu(menu: Electron.Menu): void;
	on(event: 'click', listener: () => void): unknown;
	isDestroyed(): boolean;
	destroy(): void;
};

export type DesktopTray = {
	/** The page is there and makes pages; its words from now on. */
	connected(words: unknown): void;
	/** The page went (reloading, the start page): no new page until it is back. */
	disconnected(): void;
	dispose(): void;
};

/** The tray, or null: none on this system, or the system refused it (the app goes on as it does without). */
export function createTray(platform: string, host: {
	make(icon: string): TrayPort;
	menu(template: MenuItemConstructorOptions[]): Electron.Menu;
	act: TrayActions;
	warn(error: unknown): void;
}): DesktopTray | null {
	const look = trayLook(platform);
	if (!look) return null;
	let tray: TrayPort | null = null;
	let words = SOURCE_WORDS;
	let canMakePage = false;
	const draw = () => {
		if (tray && !tray.isDestroyed()) tray.setContextMenu(host.menu(trayMenu(words, canMakePage, host.act)));
	};
	const dispose = () => {
		const gone = tray;
		tray = null;
		if (gone && !gone.isDestroyed()) gone.destroy();
	};
	try {
		tray = host.make(look.icon);
		tray.setToolTip('RetainNote');
		if (look.clickOpens) tray.on('click', () => host.act.open());
		draw();
	} catch (error) {
		// Half made, it would be an icon that answers nothing.
		try { dispose(); } catch { /* it is already gone */ }
		host.warn(error);
		return null;
	}
	return {
		connected(said) {
			words = trayWords(said);
			canMakePage = true;
			draw();
		},
		disconnected() {
			if (!canMakePage) return;
			canMakePage = false;
			draw();
		},
		dispose,
	};
}
