import { ChangeSet, Compartment, EditorState, StateEffect, Transaction } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { getSyncedVersion, receiveUpdates, sendableUpdates } from '@codemirror/collab';
import { t } from '@blog/i18n/index.mjs';
import { decorate, editorState } from './editor';
import { writable, type Connection, type Incoming, type Range, type WireChange } from './types';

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
	private inflight = false;
	private retry?: number;
	private save?: number;
	private cursor?: number;
	private access = new Compartment();
	private listeners = new Set<() => void>();
	private pending = new Map<string, () => void>();
	private view?: EditorView;
	private info: Connection = {
		title: '', people: [], threads: [], log: [], links: [], urls: [], snapshots: [], fingerprint: '',
		role: 'view', name: '', author: '', id: '', online: false, ended: false, error: '', dirty: false,
	};

	constructor(readonly page: { slug: string } | { token: string }, name: string) {
		this.info.name = name;
	}

	state = () => this.info;
	editor = () => this.view;
	subscribe = (listener: () => void) => {
		this.listeners.add(listener);
		return () => { this.listeners.delete(listener); };
	};
	patch(next: Partial<Connection>) {
		this.info = { ...this.info, ...next };
		for (const listener of this.listeners) listener();
	}

	connect = () => {
		if (this.closed || this.info.ended) return;
		window.clearTimeout(this.retry);
		const path = 'slug' in this.page ? '/api/retainnote/page-share' : '/socket';
		const socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + path);
		this.socket?.close();
		this.socket = socket;
		socket.onopen = () => this.socket === socket && this.send({
			type: 'join', ...this.page, name: this.info.name, client: this.client, identity: this.identity,
			resume: this.view && { epoch: this.epoch, version: getSyncedVersion(this.view.state) },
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
			this.inflight = false;
			this.pending.clear();
			this.patch({ online: false, people: [], following: undefined,
				error: this.attempt >= 2 ? t('无法连接，请检查网络、邀请链接和所有者设备是否在线') : this.info.error });
			this.paint();
			this.retry = window.setTimeout(this.connect, Math.min(15000, 700 * 2 ** this.attempt++));
		};
	};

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

	private receive(message: Incoming) {
		switch (message.type) {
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
				this.inflight = false;
				this.attempt = 0;
				if (updates && this.view && id === this.info.id) this.apply(updates, version);
				else if (body !== undefined && !this.info.dirty) this.setup(body, version, id);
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
				this.apply(message.updates, message.version);
				this.flushSoon();
				break;
			case 'presence':
				this.patch({ people: message.people });
				this.paint();
				break;
		}
	}

	private setup(body: string, version: number, id: string) {
		this.view?.destroy();
		this.view = new EditorView({ state: editorState(body, version, id) });
		this.view.dispatch({ effects: StateEffect.appendConfig.of([
			this.access.of([]),
			EditorView.updateListener.of(update => {
				if (update.docChanged) {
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

	private apply(updates: WireChange[], version: number) {
		const view = this.view!;
		if (updates.length) {
			const decoded = updates.map(({ changes, clientID }) => ({ changes: ChangeSet.fromJSON(changes), clientID }));
			view.dispatch(receiveUpdates(view.state, decoded));
			if (decoded.some(update => update.clientID === this.info.id)) this.inflight = false;
		}
		if (getSyncedVersion(view.state) !== version) throw new Error('version mismatch');
		this.patch({ dirty: this.isDirty() });
	}
	private isDirty() {
		return !!this.view && sendableUpdates(this.view.state).length > 0;
	}

	private flushSoon() {
		if (this.save || this.closed || this.info.ended) return;
		this.save = window.setTimeout(() => {
			this.save = undefined;
			const view = this.view;
			if (!view || this.inflight || !this.info.online) return;
			const edits = sendableUpdates(view.state).slice(0, 100);
			if (!edits.length) {
				this.paint();
				this.moveSoon();
				return;
			}
			this.inflight = this.send({ type: 'edit', version: getSyncedVersion(view.state), changes: edits.map(item => item.changes.toJSON()) });
		}, 110);
	}

	private moveSoon() {
		if (this.cursor) return;
		this.cursor = window.setTimeout(() => {
			this.cursor = undefined;
			if (!this.view || !this.info.online || this.isDirty()) return;
			const { from, to } = this.view.state.selection.main;
			this.send({ type: 'cursor', from, to, active: this.view.hasFocus, version: getSyncedVersion(this.view.state) });
		}, 70);
	}

	private paint() {
		const { people, id, threads, following } = this.info;
		if (!this.view || this.isDirty()) return;
		this.view.dispatch({ effects: decorate(this.view.state.doc, threads, people, id) });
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
		this.view.dispatch({ effects: EditorView.scrollIntoView(from, { y: 'center' }),
			selection: select ? { anchor: from, head: to } : undefined });
	}

	selection() {
		const view = this.view;
		if (!view || this.isDirty()) return;
		const { from, to } = view.state.selection.main;
		if (from < to) return { from, to, quote: view.state.sliceDoc(from, to), version: getSyncedVersion(view.state) };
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
		window.clearTimeout(this.retry);
		window.clearTimeout(this.save);
		window.clearTimeout(this.cursor);
		this.socket?.close();
		this.view?.destroy();
		this.listeners.clear();
	}
}
