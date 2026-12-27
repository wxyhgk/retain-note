const { contextBridge, ipcRenderer }: typeof import('electron') = require('electron');

import type { BrowserAction, BrowserBounds, BrowserTab, ElectronDesktop } from './desktop-api.js';
export type { BrowserAction, BrowserBounds, BrowserTab } from './desktop-api.js';

// New shells always provide maximize. The renderer still accepts older shells.
export type RetainNoteDesktop = ElectronDesktop & { window: Required<ElectronDesktop['window']> };

const invoke = <T,>(channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args) as Promise<T>;
const reviewToken = ipcRenderer.sendSync('desktop:review-token') as string | null;

const desktop: RetainNoteDesktop = Object.freeze({
	platform: 'electron',
	reviewToken,
	window: Object.freeze({
		close: () => invoke<void>('desktop:window:close'),
		setZoom: (value: 'in' | 'out' | 'reset' | number) => invoke<number>('desktop:window:zoom', value),
		notify: (input: { title: string; body?: string }) => invoke<void>('desktop:window:notify', input),
		choose: (action: 'rescue' | 'wait') => invoke<void>('desktop:window:choose', action),
		toggleMaximize: () => invoke<void>('desktop:window:toggle-maximize'),
		onPrepareUpgrade: (save: () => Promise<boolean>) => {
			ipcRenderer.on('desktop:prepare-upgrade', async (_event, request: string) => {
				let saved = false;
				try { saved = await save() === true; } catch { /* keep the window open */ }
				ipcRenderer.send('desktop:upgrade-ready', request, saved);
			});
		},
		tellUnsaved: (unsaved: boolean) => ipcRenderer.send('desktop:unsaved', unsaved),
		connectTray: (words: { open: string; newPage: string; quit: string }, newPage: () => void) => {
			ipcRenderer.on('desktop:new-page', () => newPage());
			ipcRenderer.send('desktop:tray', words);
		},
	}),
	browser: Object.freeze({
		listTabs: () => invoke<BrowserTab[]>('desktop:browser:list'),
		createTab: (url?: string) => invoke<string>('desktop:browser:create', url),
		selectTab: (id: string) => invoke<void>('desktop:browser:select', id),
		navigate: (id: string, url: string) => invoke<void>('desktop:browser:navigate', id, url),
		setBounds: (id: string, bounds: BrowserBounds | null) => invoke<void>('desktop:browser:bounds', id, bounds),
		closeTab: (id: string) => invoke<void>('desktop:browser:close', id),
		history: (id: string, action: 'back' | 'forward' | 'reload') => invoke<void>('desktop:browser:history', id, action),
		action: (id: string, action: BrowserAction) => invoke<unknown>('desktop:browser:action', id, action),
		snapshot: (id: string) => invoke<{ snapshot: string; refs: number; revision: number; url: string; title: string }>('desktop:browser:snapshot', id),
		screenshot: (id: string) => invoke<{ mediaType: 'image/png'; data: string }>('desktop:browser:screenshot', id),
		selection: (id: string) => invoke<string>('desktop:browser:selection', id),
	}),
});

contextBridge.exposeInMainWorld('retainNoteDesktop', desktop);
contextBridge.exposeInMainWorld('retainNoteReviewToken', reviewToken);
window.dispatchEvent(new Event('retainnote-review-ready'));
