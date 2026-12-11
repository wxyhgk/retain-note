import { contextBridge, ipcRenderer } from 'electron';

export type BrowserTab = {
	id: string;
	title: string;
	url: string;
	active: boolean;
};

export type BrowserAction =
	| { type: 'click' | 'type' | 'fill'; ref: string; text?: string };

export type BrowserBounds = { x: number; y: number; width: number; height: number };

export type RetainNoteDesktop = {
	platform: 'electron';
	reviewToken: string | null;
	window: {
		close(): Promise<void>;
		setZoom(value: 'in' | 'out' | 'reset' | number): Promise<number>;
		notify(input: { title: string; body?: string }): Promise<void>;
		choose(action: 'rescue' | 'wait'): Promise<void>;
		toggleMaximize(): Promise<void>;
	};
	browser: {
		listTabs(): Promise<BrowserTab[]>;
		createTab(url?: string): Promise<string>;
		selectTab(id: string): Promise<void>;
		navigate(id: string, url: string): Promise<void>;
		setBounds(id: string, bounds: BrowserBounds | null): Promise<void>;
		closeTab(id: string): Promise<void>;
		history(id: string, action: 'back' | 'forward' | 'reload'): Promise<void>;
		action(id: string, action: BrowserAction): Promise<unknown>;
		snapshot(id: string): Promise<{ snapshot: string; refs: number; revision: number; url: string; title: string }>;
		screenshot(id: string): Promise<{ mediaType: 'image/png'; data: string }>;
		selection(id: string): Promise<string>;
	};
};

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

declare global {
	interface Window {
		retainNoteDesktop?: RetainNoteDesktop;
		retainNoteReviewToken?: string | null;
	}
}
