// 实时协同（试验）: one page's line to its shared document on the RetainNote's server (server/collab/live-articles.mjs).
// Adapted from Ramet packages/web/src/editor/editor-session.ts (commit abdad24): the provider's lifecycle, the race
// between being synced and being told what to do, the close and refusal handling, and the order things are let go in,
// with y-prosemirror 1.3.7's awareness silenced first (~lines 519-545).
// No IndexedDB here (Ramet's y-indexeddb): the server keeps the document; a page offline is not written in phase 1.
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import type { Awareness } from 'y-protocols/awareness';
import type * as Y from 'yjs';

import { t } from '@blog/i18n/index.mjs';
import { THIS_PAGE } from '../api/articles';
import type { CollabBind } from '../editor/collab-binding';
import { collabUrl } from './collab-url';

/** The shared body's fragment (server/collab/live-articles.mjs BODY). */
const BODY = 'prosemirror';
/** How the body's blocks are put in it (the server's `BODY_FORMAT`: live-articles.mjs): a page of another way is refused. */
const BODY_FORMAT = 2;
/** How long joining may take before the page is written as it is without it (the server not answering). */
const JOIN_WITHIN = 4000;

/** The others' carets: a colour each (6-digit, as y-prosemirror wants), by the page's id. */
const COLOURS = ['#1971c2', '#d9480f', '#2f9e44', '#9c36b5', '#c2255c', '#0c8599', '#e67700', '#5f3dc4'];
export function colourOf(client: string): string {
	let hash = 0;
	for (const char of client) hash = (hash * 31 + char.charCodeAt(0)) | 0;
	return COLOURS[Math.abs(hash) % COLOURS.length]!;
}

type Message = { t?: string; you?: boolean; epoch?: string; device?: string | null; host?: string | null };
type Events = { scribe: (scribe: boolean) => void; store: () => void; stale: () => void };

/**
 * A page's shared document joined: synced with the server's, and told either to fill it from the file (`seeding`: the
 * first page there, Ramet collab.ts's seeding) or that it is ready. Then the server says which page writes it back
 * (`scribe`) and when (`store`); a page that comes back to a document seeded anew meanwhile (another epoch) is refused
 * (`stale`), to join afresh.
 */
export class LivePage {
	readonly slug: string;
	readonly doc: Y.Doc;
	readonly fragment: Y.XmlFragment;
	readonly awareness: Awareness;
	/** This page fills the document from the file (it was asked to: the first one there with nothing kept). */
	seeding = false;
	scribe = false;
	#provider: HocuspocusProvider;
	#socket: HocuspocusProviderWebsocket;
	#epoch: string | null = null;
	/** Who this page is, as the server knows it: another device's name; this machine's name when it is on another device. */
	#device: string | null = null;
	#host: string | null = null;
	#listeners: { [K in keyof Events]: Set<Events[K]> } = { scribe: new Set(), store: new Set(), stale: new Set() };
	#destroyed = false;
	#stopActive = () => {};

	private constructor(slug: string) {
		this.slug = slug;
		this.#socket = new HocuspocusProviderWebsocket({ url: collabUrl(), parameters: { client: THIS_PAGE } });
		this.#provider = new HocuspocusProvider({
			websocketProvider: this.#socket,
			name: `article:${slug}`,
			// The epoch of the document this page holds, once it has one: one seeded anew meanwhile refuses it.
			token: () => JSON.stringify({ format: BODY_FORMAT, ...(this.#epoch ? { epoch: this.#epoch } : {}) }),
			// The server is the one place the pages meet (another window here too): what it keeps is what they share.
			broadcast: false,
		});
		this.doc = this.#provider.document;
		this.fragment = this.doc.getXmlFragment(BODY);
		this.awareness = this.#provider.awareness!;
	}

	/** Joins `slug`'s document; null when it cannot be (the server refused or did not answer in time). */
	static join(slug: string): Promise<LivePage | null> {
		const page = new LivePage(slug);
		return page.#joined();
	}

	#joined(): Promise<LivePage | null> {
		const provider = this.#provider;
		return new Promise((resolve) => {
			let told: 'seed' | 'ready' | null = null;
			let synced = false;
			let settled = false;
			const settle = (page: LivePage | null) => {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				if (!page) this.destroy();
				resolve(page);
			};
			const timer = setTimeout(() => settle(null), JOIN_WITHIN);
			const ready = () => {
				if (synced && told) settle(this);
			};
			provider.on('synced', () => {
				synced = true;
				ready();
			});
			provider.on('stateless', ({ payload }: { payload: string }) => {
				let message: Message;
				try {
					message = JSON.parse(payload) as Message;
				} catch {
					return;
				}
				if (message.t === 'hello') {
					this.#device = message.device ?? null;
					this.#host = message.host ?? null;
					provider.setAwarenessField('user', { client: THIS_PAGE, device: this.#device, color: colourOf(THIS_PAGE) });
				} else if (message.t === 'seed' || message.t === 'ready') {
					if (message.epoch) this.#epoch = message.epoch;
					if (!told) {
						told = message.t;
						this.seeding = message.t === 'seed';
						ready();
					}
				} else if (message.t === 'scribe') {
					this.scribe = message.you === true;
					for (const listener of this.#listeners.scribe) listener(this.scribe);
				} else if (message.t === 'store') {
					for (const listener of this.#listeners.store) listener();
				}
			});
			provider.on('authenticationFailed', ({ reason }: { reason: string }) => {
				if (!settled) settle(null);
				else if (reason === 'stale') for (const listener of this.#listeners.stale) listener();
			});
		});
	}

	/**
	 * What the editor binds its body with: this document, and the others' carets as this page names them. Seeding, the
	 * file it is filled from is `revision` (told to the server once it is).
	 */
	bind(revision: string): CollabBind {
		return {
			fragment: this.fragment,
			awareness: this.awareness,
			seed: this.seeding,
			bound: () => this.seeded(revision),
			cursor: (user) => cursorElement(this.labelOf(user), String(user.color ?? COLOURS[0])),
			selection: (user) => ({ style: `background-color: ${String(user.color ?? COLOURS[0])}33`, class: 'ProseMirror-yjs-selection' }),
		};
	}

	/**
	 * Another page on the document, as this one names it (as 其他设备在看什么 does, wiring/devices-here.ts): another device
	 * by its name; one of the machine the RetainNote runs on by that machine's name when this page is on another device,
	 * else 另一个窗口 (also another window of the same device).
	 */
	labelOf(user: Record<string, unknown>): string {
		const device = typeof user.device === 'string' && user.device ? user.device : null;
		if (device && device !== this.#device) return device;
		if (!device && this.#host) return this.#host;
		return t('另一个窗口');
	}

	/** Filled from the file at `revision` (as the editor bound it): the server keeps it, and tells the others it is ready. */
	seeded(revision: string): void {
		if (!this.seeding) return;
		this.seeding = false;
		this.#provider.sendStateless(JSON.stringify({ t: 'seeded', revision }));
	}

	/** The author is using this page: the server makes it the scribe (the one that writes the page back). */
	active(): void {
		if (!this.#destroyed) this.#provider.sendStateless(JSON.stringify({ t: 'active' }));
	}

	/** Says so as the author uses this page (its window in front, a key, a click), at most every two seconds. */
	followUse(): void {
		this.#stopActive();
		let said = 0;
		const used = () => {
			if (document.visibilityState !== 'visible' || !document.hasFocus() || Date.now() - said < 2000) return;
			said = Date.now();
			this.active();
		};
		const events = ['focus', 'keydown', 'pointerdown'] as const;
		for (const event of events) window.addEventListener(event, used, true);
		document.addEventListener('visibilitychange', used);
		this.#stopActive = () => {
			for (const event of events) window.removeEventListener(event, used, true);
			document.removeEventListener('visibilitychange', used);
		};
		used();
	}

	/** Whether what this page changed has reached the server; waits a while for it. */
	async sent(within = 3000): Promise<boolean> {
		for (let waited = 0; this.#provider.hasUnsyncedChanges && waited < within; waited += 50) await new Promise((done) => setTimeout(done, 50));
		return !this.#provider.hasUnsyncedChanges;
	}

	on<K extends keyof Events>(event: K, listener: Events[K]): () => void {
		this.#listeners[event].add(listener);
		return () => this.#listeners[event].delete(listener);
	}

	/**
	 * Let go: after the editor's body is no longer bound to it (the caller unbinds first). y-prosemirror 1.3.7 dispatches
	 * the awareness's changes a moment later (timeout 0) into whatever view it was bound to, whose binding never says
	 * it is gone: the awareness is silenced first (Ramet editor-session.ts), nobody needs it any more.
	 */
	destroy(): void {
		if (this.#destroyed) return;
		this.#destroyed = true;
		this.#stopActive();
		for (const set of Object.values(this.#listeners)) set.clear();
		const awareness = this.awareness as unknown as { emit?: (...args: unknown[]) => void };
		if (awareness.emit) awareness.emit = () => {};
		this.#provider.destroy();
		// The provider keeps its line (preserveConnection): it is this page's own, closed with it.
		this.#socket.destroy();
	}
}

/** Another page's caret: a thin bar in its colour, its name above it. */
function cursorElement(name: string, colour: string): HTMLElement {
	const cursor = document.createElement('span');
	cursor.className = 'ProseMirror-yjs-cursor';
	cursor.style.borderColor = colour;
	const label = document.createElement('span');
	label.className = 'retainnote-peer-name';
	label.style.backgroundColor = colour;
	label.textContent = name;
	cursor.append('⁠', label, '⁠');
	return cursor;
}
