import { Compartment, EditorState, StateEffect, Transaction } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import * as Y from 'yjs';
import { editBody, mergeBody } from './y-text';
import { t } from '@blog/i18n/index.mjs';
import { writable, type Connection, type Incoming, type Range } from './types';

function unpack(data: string) {
	return Uint8Array.from(atob(data), char => char.charCodeAt(0));
}
function pack(bytes: Uint8Array) {
	const chunks: string[] = [];
	for (let i = 0; i < bytes.length; i += 16384) chunks.push(String.fromCharCode(...bytes.subarray(i, i + 16384)));
	return btoa(chunks.join(''));
}

const identityKey = 'rn-share-identity';
export const nameKey = 'rn-share-name';
function identity() {
	const value = localStorage.getItem(identityKey) || crypto.randomUUID();
	localStorage.setItem(identityKey, value);
	return value;
}

export class PageChannel {
	private socket?: WebSocket;
	private attempt = 0;
	private epoch = '';
	private client = crypto.randomUUID();
	private identity = identity();
	private closed = false;
	private doc = new Y.Doc();
	private version = 0;
	private queue: Uint8Array[] = [];
	private outstanding?: { op: string; y: string };
	private sent = false;
	private editorFocus = false;
	get editorActive() { return this.editorFocus; }
	set editorActive(focused: boolean) {
		this.editorFocus = focused;
		this.moveSoon();
	}
	private retry?: number;
	private save?: number;
	private cursor?: number;
	private access = new Compartment();
	private listeners = new Set<() => void>();
	private pending = new Map<string, () => void>();
	private images = new Map<string, (url: string) => void>();
	private view?: EditorView;
	private info: Connection = {
		title: '', people: [], threads: [], log: [], links: [], urls: [], snapshots: [], fingerprint: '',
		role: 'view', name: '', author: '', id: '', online: false, ended: false, error: '', dirty: false,
	};

	constructor(readonly page: { slug: string } | { token: string }, name: string) {
		this.info.name = name;
		if ('token' in page) {
			window.addEventListener('offline', this.offline);
			window.addEventListener('online', this.online);
		}
	}

	state = () => this.info;
	editor = () => this.view;
	subscribe = (listener: () => void) => {
		this.listeners.add(listener);
		return () => { this.listeners.delete(listener); };
	};
	patch(next: Partial<Connection>) {
		this.info = { ...this.info, ...next };
		if (next.online === false) for (const finish of this.images.values()) finish('');
		for (const listener of this.listeners) listener();
	}

	// A browser may keep the old WebSocket in CLOSING for minutes after the network
	// disappears. Detach it immediately without losing unacknowledged operations.
	private offline = () => {
		if (this.closed || this.info.ended) return;
		const socket = this.socket;
		this.socket = undefined;
		socket?.close();
		window.clearTimeout(this.retry);
		this.sent = false;
		this.pending.clear();
		this.patch({ online: false, people: [], following: undefined });
		this.paint();
	};
	private online = () => {
		if (!this.info.online) this.connect();
	};

	connect = () => {
		if (this.closed || this.info.ended) return;
		window.clearTimeout(this.retry);
		const path = 'slug' in this.page ? '/api/retainnote/page-share' : '/socket';
		const socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + path);
		this.socket?.close();
		this.socket = socket;
		socket.onopen = () => this.socket === socket && this.send({
			type: 'join', format: 'y-text', ...this.page, name: this.info.name, client: this.client, identity: this.identity,
			resume: this.view && { epoch: this.epoch, version: this.version, vector: this.vector() },
		});
		socket.onmessage = event => {
			if (this.socket !== socket || this.closed || this.info.ended) return;
			try {
				this.receive(JSON.parse(event.data));
			} catch {
				this.end(t('同步中断，请保留本地修改后重新连接'));
			}
		};
		socket.onclose = () => {
			if (this.socket !== socket || this.closed || this.info.ended) return;
			this.sent = false;
			this.pending.clear();
			this.patch({ online: false, people: [], following: undefined,
				error: this.attempt >= 2 ? t('无法连接，请检查网络、邀请链接和所有者设备是否在线') : this.info.error });
			this.paint();
			this.retry = window.setTimeout(this.connect, Math.min(15000, 700 * 2 ** this.attempt++));
		};
	};

	private vector() {
		const vector = Y.encodeStateVector(this.doc);
		// Leave space for name, authentication and routing in the 4 KB join packet.
		return vector.length <= 1800 ? pack(vector) : undefined;
	}

	private send(packet: object) {
		if (this.socket?.readyState !== WebSocket.OPEN) return false;
		this.socket.send(JSON.stringify(packet));
		return true;
	}

	command(type: string, fields: object = {}, ok?: () => void) {
		if (this.pending.has(type)) return;
		if (!this.info.online || !this.send({ type, ...fields })) {
			this.patch({ error: t('连接恢复后请重试') });
			return;
		}
		if (ok) this.pending.set(type, ok);
	}

	/** Fetch media over the authenticated room only. The invitation never enters a URL or HTTP log. */
	image(src: string): Promise<string> {
		if (!('token' in this.page) || !this.info.online || this.closed || this.info.ended) return Promise.resolve('');
		const id = crypto.randomUUID();
		return new Promise(resolve => {
			const finish = (url: string) => {
				this.images.delete(id);
				window.clearTimeout(timeout);
				resolve(url);
			};
			const timeout = window.setTimeout(() => finish(''), 12000);
			this.images.set(id, finish);
			if (!this.send({ type: 'image', id, src })) finish('');
		});
	}

	private receive(message: Incoming) {
		switch (message.type) {
			case 'image': return this.images.get(message.id)?.(message.url);
			case 'end': return this.end(message.error);
			case 'error':
				this.pending.delete(message.action);
				if (message.action === 'edit') return this.end(message.error);
				return this.patch({ error: message.error });
			case 'ok':
				this.pending.get(message.action)?.();
				this.pending.delete(message.action);
				return;
			case 'preview': return this.patch({ preview: message });
			case 'name':
				localStorage.setItem(nameKey, message.name);
				return this.patch({ name: message.name });
			case 'join': {
				const { body, updates, id, name, author, epoch, version, role } = message;
				this.sent = false;
				this.attempt = 0;
				if (updates && this.view && id === this.info.id && epoch === this.epoch) this.apply(message);
				else if (!updates && !this.info.dirty) this.setup(body, version, id, message.y);
				else return this.end(t('协作版本已改变，请复制草稿后重新进入'));
				this.epoch = epoch;
				this.patch({ online: true, id, name, author, error: '' });
				this.setRole(role);
				this.flushSoon();
				break;
			}
			case 'role': return this.setRole(message.role);
			case 'room': {
				const { type, ...room } = message;
				this.patch(room);
				this.paint();
				break;
			}
			case 'updates':
				this.apply(message);
				this.flushSoon();
				break;
			case 'presence':
				this.patch({ people: message.people });
				this.paint();
				break;
		}
	}

	private setup(body: string | undefined, version: number, id: string, y: string) {
		this.view?.destroy();
		this.doc.destroy();
		this.version = version;
		this.doc = new Y.Doc();
		Y.applyUpdate(this.doc, unpack(y));
		const shared = this.doc.getText('body');
		const initial = shared.toString();
		if (body !== undefined && initial !== body) throw new Error('page mismatch');
		this.doc.on('update', (update: Uint8Array, origin: unknown) => {
			if (origin === 'input') this.queue.push(update);
		});
		this.view = new EditorView({ state: EditorState.create({ doc: initial }) });
		this.view.dispatch({ effects: StateEffect.appendConfig.of([
			this.access.of([]),
			EditorView.updateListener.of(update => {
				if (update.docChanged) {
					for (const tr of update.transactions) {
						if (tr.docChanged && !tr.annotation(Transaction.remote)) {
							this.doc.transact(() => editBody(shared, tr.changes), 'input');
						}
					}
					this.patch({ dirty: this.isDirty() });
					this.flushSoon();
				}
				if (update.selectionSet || update.focusChanged) this.moveSoon();
				if (this.info.following && update.transactions.some(tr => tr.isUserEvent('select') || (tr.docChanged && !tr.annotation(Transaction.remote)))) this.patch({ following: undefined });
			}),
		]) });
	}

	private setRole(role: Connection['role']) {
		const readonly = !writable(role);
		if (readonly && this.isDirty()) return this.end(t('编辑权限已变更，请先复制未同步的草稿'));
		this.patch({ role });
		this.view?.dispatch({ effects: this.access.reconfigure([
			EditorState.readOnly.of(readonly),
			EditorView.editable.of(!readonly),
			EditorView.contentAttributes.of({ 'aria-readonly': String(readonly), tabindex: '0' }),
		]) });
	}

	private apply(message: Extract<Incoming, { type: 'updates' | 'join' }>) {
		const { version, y } = message;
		if (version < this.version || (message.type === 'updates' && this.version + (message.count ?? message.updates.length) !== version)) throw new Error('version mismatch');
		this.version = version;
		if (y) {
			const changes = mergeBody(this.doc, unpack(y));
			if (!changes.empty) this.view!.dispatch({
				changes,
				annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)],
			});
		}
		if (message.type === 'updates' && message.by === this.info.id && this.outstanding?.op === message.op) {
			this.outstanding = undefined;
			this.sent = false;
		}
		this.patch({ dirty: this.isDirty() });
	}

	private isDirty() {
		return Boolean(this.outstanding || this.queue.length);
	}

	private flushSoon() {
		if (this.save || this.closed || this.info.ended) return;
		this.save = window.setTimeout(() => this.sendEdits(), 40);
	}

	private sendEdits() {
		window.clearTimeout(this.save);
		this.save = undefined;
		if (!this.view || this.sent || !this.info.online || this.info.ended) return;
		if (!this.outstanding && this.queue.length) {
			const update = Y.mergeUpdates(this.queue.splice(0, 100));
			this.outstanding = { op: crypto.randomUUID(), y: pack(update) };
		}
		if (this.outstanding) {
			this.sent = this.send({ type: 'edit', epoch: this.epoch, ...this.outstanding });
		} else {
			this.paint();
			this.moveSoon();
		}
	}

	/** Keep native title and property changes on the room's serialized write path. */
	saveProperties(previous: string, prefix: string): Promise<boolean> {
		if (!this.info.online || this.info.role !== 'owner' || this.pending.has('properties')) return Promise.resolve(false);
		return new Promise(resolve => {
			const finish = (saved: boolean) => {
				stop();
				window.clearTimeout(timeout);
				this.pending.delete('properties');
				resolve(saved);
			};
			const stop = this.subscribe(() => {
				if (!this.info.online || this.info.ended || !this.pending.has('properties')) finish(false);
			});
			const timeout = window.setTimeout(() => finish(false), 10000);
			this.command('properties', { previous, prefix }, () => finish(this.info.prefix === prefix));
		});
	}

	/** Wait for our own durable acknowledgement, then for the shared Markdown checkpoint. */
	private flushing?: Promise<boolean>;
	flush(): Promise<boolean> {
		if (this.flushing) return this.flushing;
		this.flushing = this.checkpoint().finally(() => { this.flushing = undefined; });
		return this.flushing;
	}
	private async checkpoint() {
		if (!this.info.online || this.info.ended || !writable(this.info.role)) return !this.isDirty() && this.info.writeback !== 'failed';
		const until = Date.now() + 10000;
		this.sendEdits();
		while (this.isDirty() && Date.now() < until && this.info.online && !this.info.ended) {
			await new Promise(resolve => window.setTimeout(resolve, 30));
		}
		if (this.isDirty() || !this.info.online || this.info.ended) return false;
		return new Promise<boolean>(resolve => {
			let done = false;
			const finish = (result: boolean) => {
				if (done) return;
				done = true;
				stop();
				window.clearTimeout(timer);
				this.pending.delete('flush');
				resolve(result && !this.isDirty());
			};
			const stop = this.subscribe(() => {
				if (!this.info.online || this.info.ended || !this.pending.has('flush')) finish(false);
			});
			const timer = window.setTimeout(() => finish(false), 10000);
			this.command('flush', {}, () => finish(true));
		});
	}

	private moveSoon() {
		if (this.cursor) return;
		this.cursor = window.setTimeout(() => {
			this.cursor = undefined;
			if (!this.view || !this.info.online || this.isDirty()) return;
			const { from, to } = this.view.state.selection.main;
			this.send({ type: 'cursor', from, to, active: this.view.hasFocus || this.editorActive, version: this.version });
		}, 70);
	}

	private paint() {
		const { people, following } = this.info;
		if (!this.view || this.isDirty()) return;
		if (!following) return;
		const member = people.find(peer => peer.id === following);
		if (!member) this.patch({ following: undefined });
		else if (member.range) this.jump(member.range);
	}

	follow(id?: string) {
		this.patch({ following: id });
		this.paint();
	}
	jump({ from, to }: Range, select = false) {
		if (!this.view || to > this.view.state.doc.length) return;
		if (select) this.view.dispatch({ selection: { anchor: from, head: to } });
		this.view.dom.dispatchEvent(new CustomEvent('rn-jump', { detail: { from, to, select } }));
	}

	selection() {
		const view = this.view;
		if (!view || this.isDirty()) return;
		view.dom.dispatchEvent(new Event('rn-capture'));
		const { from, to } = view.state.selection.main;
		if (from < to) return { from, to, quote: view.state.sliceDoc(from, to), version: this.version };
	}

	private end(error: string) {
		this.socket?.close();
		this.patch({ online: false, ended: true, error, people: [], links: [], threads: [], log: [], snapshots: [], preview: undefined });
		if (!this.isDirty()) {
			this.view?.destroy();
			this.view = undefined;
		}
	}

	close() {
		this.closed = true;
		for (const finish of this.images.values()) finish('');
		window.removeEventListener('offline', this.offline);
		window.removeEventListener('online', this.online);
		window.clearTimeout(this.retry);
		window.clearTimeout(this.save);
		window.clearTimeout(this.cursor);
		this.socket?.close();
		this.view?.destroy();
		this.doc.destroy();
		this.listeners.clear();
	}
}
