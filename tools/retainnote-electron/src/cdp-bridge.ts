import { BrowserCdp, type CdpWebContents } from './browser-cdp.ts';

export type TabSummary = { id: string; title: string; url: string; active: boolean };
export type CdpTab = { id: string; webContents: CdpWebContents };

export interface BrowserTabsPort {
	list(): TabSummary[];
	select(id: string): boolean | Promise<boolean>;
	navigate(id: string, url: string): unknown | Promise<unknown>;
	active(): CdpTab | null;
	on?(event: 'closed', listener: (tab: { id: string }) => void): unknown;
	off?(event: 'closed', listener: (tab: { id: string }) => void): unknown;
}

export type CdpBridgeRequest =
	| { action: 'tabs' }
	| { action: 'select'; tabId: string }
	| { action: 'navigate'; tabId: string; url: string }
	| { action: 'snapshot'; tabId?: string }
	| { action: 'screenshot'; tabId?: string }
	| { action: 'click'; tabId?: string; ref: string }
	| { action: 'type' | 'fill'; tabId?: string; ref: string; text: string };

const REF = /^@e[1-9][0-9]{0,5}$/u;

function record(value: unknown): Record<string, unknown> {
	if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Invalid browser bridge request');
	return value as Record<string, unknown>;
}

function exactKeys(value: Record<string, unknown>, required: string[], optional: string[] = []): void {
	const allowed = new Set([...required, ...optional]);
	for (const key of Object.keys(value)) if (!allowed.has(key)) throw new TypeError('Unknown browser bridge request field');
	for (const key of required) if (!(key in value)) throw new TypeError('Missing browser bridge request field: ' + key);
}

function tabId(value: unknown): string {
	if (typeof value !== 'string' || !/^[a-f0-9-]{1,80}$/iu.test(value)) throw new TypeError('Invalid browser tab ID');
	return value;
}

function targetUrl(value: unknown): string {
	if (typeof value !== 'string' || value.length > 2000) throw new TypeError('Invalid browser URL');
	let url: URL;
	try { url = new URL(value); } catch { throw new TypeError('Invalid browser URL'); }
	if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new TypeError('Only credential-free HTTP(S) URLs are allowed');
	return url.href;
}

function elementRef(value: unknown): string {
	if (typeof value !== 'string' || !REF.test(value)) throw new TypeError('Invalid browser element reference');
	return value;
}

/** A closed set of tab and page actions. It never forwards caller-provided CDP method names. */
export class CdpBridge {
	#tabs: BrowserTabsPort;
	#controllers = new Map<string, { contents: CdpWebContents; cdp: BrowserCdp }>();
	#tabClosed = ({ id }: { id: string }) => this.closeTab(id);

	constructor(tabs: BrowserTabsPort) {
		this.#tabs = tabs;
		this.#tabs.on?.('closed', this.#tabClosed);
	}

	closeTab(id: string): void {
		this.#controllers.get(id)?.cdp.dispose();
		this.#controllers.delete(id);
	}

	removeTab(id: string): void {
		this.closeTab(id);
	}

	tabs(): TabSummary[] {
		return this.#tabs.list();
	}

	snapshot(id: string): Promise<Awaited<ReturnType<BrowserCdp['snapshot']>>> {
		return this.#target(tabId(id)).then((cdp) => cdp.snapshot());
	}

	screenshot(id: string): Promise<Awaited<ReturnType<BrowserCdp['screenshot']>>> {
		return this.#target(tabId(id)).then((cdp) => cdp.screenshot());
	}

	selection(id: string): Promise<string> {
		return this.#target(tabId(id)).then((cdp) => cdp.selection());
	}

	async action(id: string, action: unknown): Promise<unknown> {
		const value = record(action);
		if (value.type === 'click') {
			exactKeys(value, ['type', 'ref']);
			return (await this.#target(tabId(id))).click(elementRef(value.ref));
		}
		if (value.type === 'type') {
			exactKeys(value, ['type', 'ref', 'text']);
			if (typeof value.text !== 'string' || value.text.length > 4000) throw new TypeError('Invalid browser text');
			return (await this.#target(tabId(id))).type(elementRef(value.ref), value.text);
		}
		if (value.type === 'fill') {
			exactKeys(value, ['type', 'ref', 'text']);
			if (typeof value.text !== 'string' || value.text.length > 4000) throw new TypeError('Invalid browser text');
			return (await this.#target(tabId(id))).fill(elementRef(value.ref), value.text);
		}
		throw new TypeError('Unsupported browser action');
	}

	async #target(id?: string): Promise<BrowserCdp> {
		if (id !== undefined && !(await this.#tabs.select(tabId(id)))) throw new Error('Browser tab not found');
		const active = this.#tabs.active();
		if (!active) throw new Error('No browser tab is active');
		const known = this.#controllers.get(active.id);
		if (known?.contents === active.webContents) return known.cdp;
		known?.cdp.dispose();
		const cdp = new BrowserCdp(active.webContents);
		this.#controllers.set(active.id, { contents: active.webContents, cdp });
		return cdp;
	}

	async handle(input: unknown): Promise<unknown> {
		const request = record(input);
		switch (request.action) {
			case 'tabs':
				exactKeys(request, ['action']);
				return this.#tabs.list();
			case 'select': {
				exactKeys(request, ['action', 'tabId']);
				const id = tabId(request.tabId);
				if (!(await this.#tabs.select(id))) throw new Error('Browser tab not found');
				return this.#tabs.list();
			}
			case 'navigate': {
				exactKeys(request, ['action', 'tabId', 'url']);
				const id = tabId(request.tabId);
				const url = targetUrl(request.url);
				await this.#tabs.navigate(id, url);
				return this.#tabs.list();
			}
			case 'snapshot':
				exactKeys(request, ['action'], ['tabId']);
				return (await this.#target(request.tabId === undefined ? undefined : tabId(request.tabId))).snapshot();
			case 'screenshot':
				exactKeys(request, ['action'], ['tabId']);
				return (await this.#target(request.tabId === undefined ? undefined : tabId(request.tabId))).screenshot();
			case 'click':
				exactKeys(request, ['action', 'ref'], ['tabId']);
				return (await this.#target(request.tabId === undefined ? undefined : tabId(request.tabId))).click(elementRef(request.ref));
			case 'type':
				exactKeys(request, ['action', 'ref', 'text'], ['tabId']);
				if (typeof request.text !== 'string' || request.text.length > 4000) throw new TypeError('Invalid browser text');
				return (await this.#target(request.tabId === undefined ? undefined : tabId(request.tabId))).type(elementRef(request.ref), request.text);
			case 'fill':
				exactKeys(request, ['action', 'ref', 'text'], ['tabId']);
				if (typeof request.text !== 'string' || request.text.length > 4000) throw new TypeError('Invalid browser text');
				return (await this.#target(request.tabId === undefined ? undefined : tabId(request.tabId))).fill(elementRef(request.ref), request.text);
			default:
				throw new TypeError('Unsupported browser bridge action');
		}
	}

	dispose(): void {
		this.#tabs.off?.('closed', this.#tabClosed);
		for (const { cdp } of this.#controllers.values()) cdp.dispose();
		this.#controllers.clear();
	}
}
