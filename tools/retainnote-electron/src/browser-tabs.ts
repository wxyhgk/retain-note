import { randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { EventEmitter } from 'node:events';
import { isIP } from 'node:net';

import type { BaseWindow, Session, WebContentsView } from 'electron';

export const BROWSER_PARTITION = 'persist:retainnote-web';

export type BrowserTabSummary = {
	id: string;
	title: string;
	url: string;
	active: boolean;
};

export type BrowserBounds = { x: number; y: number; width: number; height: number };

type ViewLike = Pick<WebContentsView, 'webContents' | 'setBounds' | 'setVisible'>;
type WindowLike = Pick<BaseWindow, 'contentView'>;
type SessionLike = Pick<Session, 'webRequest'>;
type Address = { address: string; family: number };
type WebRequestDetails = { url: string };
type WebRequestCallback = (response: { cancel: boolean }) => void;
type ViewFactory = new (options: {
	webPreferences: {
		partition: string;
		nodeIntegration: false;
		contextIsolation: true;
		sandbox: true;
		webSecurity: true;
		allowRunningInsecureContent: false;
		backgroundThrottling: false;
	};
}) => ViewLike;

export type BrowserTabsDependencies = {
	WebContentsView: ViewFactory;
	session: { fromPartition(partition: string): SessionLike };
	resolve?: (hostname: string) => Promise<Address[]>;
};

type Tab = {
	id: string;
	view: ViewLike;
	title: string;
	url: string;
	removeListeners: Array<() => void>;
};

const PRIVATE_HOSTS = new Set(['localhost', 'localhost.localdomain']);

function publicAddress(address: string): boolean {
	const family = isIP(address);
	if (family === 4) {
		const [a, b] = address.split('.').map(Number);
		return a !== 0 && a !== 10 && a !== 127 && a < 224
			&& !(a === 100 && b >= 64 && b <= 127)
			&& !(a === 169 && b === 254)
			&& !(a === 172 && b >= 16 && b <= 31)
			&& !(a === 192 && b === 168)
			&& !(a === 192 && b === 0)
			&& !(a === 198 && (b === 18 || b === 19))
			&& !(a === 198 && b === 51 && address.split('.')[2] === '100')
			&& !(a === 203 && b === 0 && address.split('.')[2] === '113');
	}
	if (family !== 6) return false;
	const normalized = address.toLowerCase();
	if (normalized.startsWith('::ffff:')) {
		const tail = normalized.slice('::ffff:'.length);
		if (tail.includes('.')) return publicAddress(tail);
		const [high, low] = tail.split(':').map((part) => Number.parseInt(part, 16));
		if (!Number.isFinite(high) || !Number.isFinite(low)) return false;
		return publicAddress([high >> 8, high & 255, low >> 8, low & 255].join('.'));
	}
	const [first, second] = normalized.split(':').map((part) => Number.parseInt(part, 16) || 0);
	return first >= 0x2000 && first <= 0x3ffe && first !== 0x2002
		&& !(first === 0x2001 && (second <= 0x1ff || second === 0xdb8));
}

function parsedPublicWebUrl(raw: string): URL | null {
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		return null;
	}
	if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
	const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/gu, '').replace(/\.$/u, '');
	if (PRIVATE_HOSTS.has(hostname) || hostname.endsWith('.localhost') || hostname.endsWith('.local')) return null;
	const family = isIP(hostname);
	if (family) return publicAddress(hostname) ? url : null;
	if (!hostname.includes('.')) return null;
	return url;
}

function parsedPublicRequest(raw: string): URL | null {
	let url: URL;
	try { url = new URL(raw); } catch { return null; }
	if (!['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol) || url.username || url.password) return null;
	const normalized = new URL(url.href);
	if (normalized.protocol === 'ws:') normalized.protocol = 'http:';
	if (normalized.protocol === 'wss:') normalized.protocol = 'https:';
	return parsedPublicWebUrl(normalized.href);
}

function listen(target: { on(event: string, listener: (...args: never[]) => void): void; removeListener(event: string, listener: (...args: never[]) => void): void }, event: string, listener: (...args: never[]) => void): () => void {
	target.on(event, listener as never);
	return () => target.removeListener(event, listener as never);
}

/** Persistent browser tabs hosted inside the Electron window, with one visible view at a time. */
export class BrowserTabs extends EventEmitter {
	#tabs = new Map<string, Tab>();
	#activeId: string | null = null;
	#bounds: BrowserBounds | null = null;
	#removeNetworkGuard: (() => void) | null = null;
	#disposed = false;
	#resolve: (hostname: string) => Promise<Address[]>;

	#window: WindowLike;
	#dependencies: BrowserTabsDependencies;

	constructor(window: WindowLike, dependencies: BrowserTabsDependencies) {
		super();
		this.#window = window;
		this.#dependencies = dependencies;
		this.#resolve = dependencies.resolve ?? (async (hostname) => lookup(hostname, { all: true, verbatim: true }));
		this.#installNetworkGuard();
	}

	list(): BrowserTabSummary[] {
		return [...this.#tabs.values()].map((tab) => ({
			id: tab.id,
			title: tab.title,
			url: tab.url,
			active: tab.id === this.#activeId,
		}));
	}

	listTabs(): BrowserTabSummary[] {
		return this.list();
	}

	active(): WebContentsView | null {
		const tab = this.#activeId ? this.#tabs.get(this.#activeId) : null;
		return tab?.view as WebContentsView | undefined ?? null;
	}

	async create(initialUrl?: string): Promise<BrowserTabSummary> {
		this.#assertOpen();
		const url = initialUrl === undefined ? 'about:blank' : await this.#checkedUrl(initialUrl);
		const view = new this.#dependencies.WebContentsView({
			webPreferences: {
				partition: BROWSER_PARTITION,
				nodeIntegration: false,
				contextIsolation: true,
				sandbox: true,
				webSecurity: true,
				allowRunningInsecureContent: false,
				backgroundThrottling: false,
			},
		});
		const tab: Tab = { id: randomUUID(), view, title: '', url, removeListeners: [] };
		this.#tabs.set(tab.id, tab);
		this.#observe(tab);
		try {
			if (url !== 'about:blank') await view.webContents.loadURL(url);
			await this.select(tab.id);
			this.emit('created', this.#summary(tab));
			this.#publish();
			return this.#summary(tab);
		} catch (error) {
			this.close(tab.id);
			throw error;
		}
	}

	createTab(initialUrl?: string): Promise<BrowserTabSummary> {
		return this.create(initialUrl);
	}

	#attached = new Set<ViewLike>();

	/** Attach a tab view to the window (once). A view that is not attached makes no native window at all. */
	#attach(view: ViewLike): void {
		if (this.#attached.has(view)) return;
		try {
			this.#window.contentView.addChildView(view as never);
			this.#attached.add(view);
		} catch {}
	}

	/** Detach a tab view from the window. A hidden-but-attached extra HWND can disturb the main view's visibility settlement on Windows. */
	#detach(view: ViewLike): void {
		if (!this.#attached.delete(view)) return;
		try {
			this.#window.contentView.removeChildView(view as never);
		} catch {}
	}

	async select(id: string): Promise<void> {
		this.#assertOpen();
		const next = this.#tabs.get(id);
		if (!next) throw new Error('Unknown browser tab');
		if (id === this.#activeId) return;
		const previous = this.#activeId ? this.#tabs.get(this.#activeId) : null;
		if (previous) {
			previous.view.setVisible(false);
			this.#detach(previous.view);
		}
		this.#activeId = id;
		if (this.#bounds) {
			this.#attach(next.view);
			next.view.setVisible(true);
			next.view.setBounds(this.#bounds);
		} else {
			next.view.setVisible(false);
		}
		this.#publish();
	}

	selectTab(id: string): Promise<void> {
		return this.select(id);
	}

	async navigate(id: string, rawUrl: string): Promise<void> {
		this.#assertOpen();
		const tab = this.#tab(id);
		const url = await this.#checkedUrl(rawUrl);
		await tab.view.webContents.loadURL(url);
		this.#publish();
	}

	setBounds(id: string, bounds: BrowserBounds | null): void {
		this.#assertOpen();
		if (id !== this.#activeId) return;
		const tab = this.#tab(id);
		if (bounds === null) {
			this.#bounds = null;
			tab.view.setVisible(false);
			this.#detach(tab.view);
			return;
		}
		if (![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite) || bounds.width <= 0 || bounds.height <= 0) {
			throw new TypeError('Invalid browser view bounds');
		}
		this.#bounds = { ...bounds };
		this.#attach(tab.view);
		tab.view.setBounds(this.#bounds);
		tab.view.setVisible(true);
	}

	close(id: string): boolean {
		const tab = this.#tabs.get(id);
		if (!tab) return false;
		const wasActive = this.#activeId === id;
		for (const remove of tab.removeListeners) remove();
		this.emit('closed', { id });
		this.#tabs.delete(id);
		if (wasActive) {
			tab.view.setVisible(false);
			this.#detach(tab.view);
			this.#activeId = null;
		}
		tab.view.webContents.close({ waitForBeforeUnload: false });
		if (wasActive && !this.#disposed) {
			const replacement = [...this.#tabs.keys()].at(-1);
			if (replacement) void this.select(replacement);
		}
		this.#publish();
		return true;
	}

	dispose(): void {
		if (this.#disposed) return;
		this.#disposed = true;
		this.#removeNetworkGuard?.();
		this.#removeNetworkGuard = null;
		for (const id of [...this.#tabs.keys()]) this.close(id);
		this.#activeId = null;
		this.removeAllListeners();
	}

	#observe(tab: Tab): void {
		const { webContents } = tab.view;
		const update = () => {
			tab.url = webContents.getURL();
			tab.title = webContents.getTitle();
			this.#publish();
		};
		tab.removeListeners.push(listen(webContents, 'did-navigate', update));
		tab.removeListeners.push(listen(webContents, 'did-navigate-in-page', update));
		tab.removeListeners.push(listen(webContents, 'page-title-updated', update));
		tab.removeListeners.push(listen(webContents, 'will-navigate', ((event: { preventDefault(): void }, next: string) => {
			if (!parsedPublicWebUrl(next)) event.preventDefault();
		}) as never));
		tab.removeListeners.push(listen(webContents, 'will-redirect', ((event: { preventDefault(): void }, next: string) => {
			if (!parsedPublicWebUrl(next)) event.preventDefault();
		}) as never));
		webContents.setWindowOpenHandler((details: { url: string }) => {
			const { url } = details;
			if (parsedPublicWebUrl(url)) void this.create(url).catch(() => {});
			return { action: 'deny' };
		});
		tab.removeListeners.push(listen(webContents, 'destroyed', (() => {
			if (this.#tabs.has(tab.id)) this.close(tab.id);
		}) as never));
	}

	#installNetworkGuard(): void {
		const webSession = this.#dependencies.session.fromPartition(BROWSER_PARTITION);
		const handler = (details: WebRequestDetails, callback: WebRequestCallback) => {
			void this.#isPublicRequest(details.url).then((allowed) => callback({ cancel: !allowed }), () => callback({ cancel: true }));
		};
		webSession.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, handler as never);
		this.#removeNetworkGuard = () => webSession.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, null as never);
	}

	async #isPublicRequest(rawUrl: string): Promise<boolean> {
		const url = parsedPublicRequest(rawUrl);
		if (!url) return urlIsNonNetwork(rawUrl);
		const hostname = url.hostname.replace(/^\[|\]$/gu, '');
		if (isIP(hostname)) return publicAddress(hostname);
		try {
			const addresses = await this.#resolve(hostname);
			return addresses.length > 0 && addresses.every(({ address }) => publicAddress(address));
		} catch {
			return false;
		}
	}

	async #checkedUrl(rawUrl: string): Promise<string> {
		const url = parsedPublicWebUrl(rawUrl);
		if (!url || !(await this.#isPublicRequest(url.href))) throw new Error('Only public HTTP and HTTPS URLs are allowed');
		return url.href;
	}

	#summary(tab: Tab): BrowserTabSummary {
		return { id: tab.id, title: tab.title, url: tab.url, active: tab.id === this.#activeId };
	}

	#tab(id: string): Tab {
		const tab = this.#tabs.get(id);
		if (!tab) throw new Error('Unknown browser tab');
		return tab;
	}

	#assertOpen(): void {
		if (this.#disposed) throw new Error('Browser tabs are disposed');
	}

	#publish(): void {
		this.emit('changed', this.list());
	}
}

function urlIsNonNetwork(rawUrl: string): boolean {
	return ['about:blank', 'data:', 'blob:'].some((prefix) => rawUrl.startsWith(prefix));
}
