import { randomUUID } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { ChangeSet, Text } from '@codemirror/state';
import { rebaseUpdates } from '@codemirror/collab';
import { parseRetainNoteDocument } from '@blog/document/parse.ts';
import { articleProperties } from '../../../articles/schemas.mjs';
import { t } from '@blog/i18n/index.mjs';

const MAX_SIZE = 1_000_000;
const LIMIT = 1500;
const roles = new Set(['view', 'comment', 'edit']);
const canWrite = peer => peer.role === 'edit' || peer.role === 'owner';
const plain = value => typeof value === 'string' ? value.trim() : '';
const now = () => Date.now();
const textOf = body => Text.of(body.split(/\r\n?|\n/u));
const asUpdate = ({ changes, clientID }) => ({ changes: changes.toJSON(), clientID });

export class RoomError extends Error {}
export function check(ok, message = t('操作无效，请重新打开共享页面')) {
	if (!ok) throw new RoomError(message);
}
export function memberName(value) {
	const name = plain(value).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu, '').trim();
	check(name && name.length <= 32, t('请填写 1 到 32 个字符的显示名称'));
	return name;
}
function mapRange(range, changes) {
	if (!range || range.detached) return;
	if (range.from === range.to) {
		range.to = range.from = changes.mapPos(range.from);
	} else {
		range.from = changes.mapPos(range.from, 1);
		range.to = changes.mapPos(range.to, -1);
		if (range.to <= range.from) {
			range.to = range.from;
			if (range.quote) range.detached = true;
		}
	}
}

function assertRange({ from, to }, length) {
	check(Number.isSafeInteger(from) && Number.isSafeInteger(to) && 0 <= from && from <= to && to <= length);
}

// A change sent to the authority may describe only the Markdown body. Keep its
// prefix and original newline convention, including an existing UTF-8 BOM.
function split(source) {
	const { body } = parseRetainNoteDocument(source);
	const newline = source.includes('\r\n') ? '\r\n' : '\n';
	let prefix = source.slice(0, body.start);
	if (prefix.length > 1 && !/[\r\n]$/u.test(prefix)) prefix += newline;
	return { prefix, newline, doc: textOf(body.raw) };
}

export async function pageIdentity(snapshot) {
	const folder = await stat(snapshot.paths.directory, { bigint: true });
	return [folder.dev, folder.ino, folder.birthtimeNs].join('-');
}

function decode(change, length) {
	check(Array.isArray(change) && change.length > 0 && change.length < 8192);
	let total = 0;
	for (const section of change) {
		const n = Array.isArray(section) ? section[0] : section;
		check(Number.isSafeInteger(n) && n >= 0 && n <= length);
		total += n;
		if (Array.isArray(section)) check(section.slice(1).every(line => typeof line === 'string' && !/[\r\n\0]/u.test(line)));
	}
	check(total === length);
	const changes = ChangeSet.fromJSON(change);
	check(changes.newLength <= MAX_SIZE, t('协作正文已超过长度限制'));
	return changes;
}

// Keep unchanged parts in place on disk edits, preserving anchors outside the change.
function diskChange(doc, next) {
	const a = doc.toString(), b = next.toString();
	let from = 0, end = 0;
	while (from < Math.min(a.length, b.length) && a[from] === b[from]) from++;
	while (end < Math.min(a.length, b.length) - from && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
	return ChangeSet.of({ from, to: a.length - end, insert: b.slice(from, b.length - end) }, a.length);
}

export class SharedPage {
	peers = new Set();
	epoch = randomUUID();
	version = 0;
	updates = [];
	retained = 0;
	queue = Promise.resolve();

	constructor(hub, slug, data) {
		this.hub = hub;
		this.slug = slug;
		this.data = data;
	}

	run(fn) {
		const task = this.queue.then(fn);
		this.queue = task.catch(() => {});
		return task;
	}

	async refresh(openingAsOwner = false) {
		const snapshot = await this.hub.articles.snapshot(this.slug);
		const identity = await pageIdentity(snapshot);
		if (this.data.identity && this.data.identity !== identity) {
			await this.retire();
			if (!openingAsOwner) throw new RoomError(t('页面已更换，原分享链接失效'));
		}
		this.data.identity = identity;
		if (this.revision === snapshot.revision) return;
		const { prefix, newline, doc } = split(snapshot.source);
		check(doc.length <= MAX_SIZE, t('此页超过协作长度限制，请拆分为较短的笔记'));
		this.title = articleProperties(snapshot.source, '').title || t('无标题');
		this.revision = snapshot.revision;
		this.prefix = prefix;
		this.newline = newline;
		if (!this.doc) {
			this.doc = doc;
			if (this.data.revision !== this.revision) this.relocate();
		} else {
			if (!doc.eq(this.doc)) {
				const changes = diskChange(this.doc, doc);
				this.advance([{ changes, clientID: 'disk' }], doc);
				this.activity(t('本机'), t('更新了正文'));
			}
			this.broadcast();
			await this.hub.persist(this);
		}
	}

	relocate() {
		const text = this.doc.toString();
		for (const { range } of this.data.threads) {
			if (!range || range.detached || text.slice(range.from, range.to) === range.quote) continue;
			const at = text.indexOf(range.quote);
			if (at === -1 || at !== text.lastIndexOf(range.quote)) range.detached = true;
			else Object.assign(range, { from: at, to: at + range.quote.length });
		}
	}

	async retire() {
		for (const peer of this.peers) peer.end(t('共享页面已移除'));
		this.data = this.hub.empty();
		this.doc = null;
		this.revision = null;
		this.epoch = randomUUID();
		this.updates = [];
		this.retained = 0;
		this.version = 0;
		await this.hub.persist(this);
	}

	activity(name, action, detail = '') {
		const log = this.data.log, last = log[0];
		if (last && last.name === name && last.action === action && now() - last.at < 30000 && detail) {
			Object.assign(last, { detail, at: now() });
		} else log.unshift({ name, action, detail, at: now() });
		log.splice(100);
	}

	roster() {
		return Array.from(this.peers, ({ id, name, role, range, active }) => ({ id, name, role, range, active }));
	}
	presence() {
		const people = this.roster();
		for (const peer of this.peers) peer.send({ type: 'presence', people });
	}
	broadcast() {
		const { threads, log, links, snapshots } = this.data;
		const common = { type: 'room', title: this.title, threads, log, people: this.roster() };
		for (const peer of this.peers) {
			const extra = peer.role === 'owner' ? {
				links: links.map(link => this.hub.describe(this, link)),
				snapshots: snapshots.map(({ body, ...info }) => info),
				...this.hub.network(),
			} : {};
			peer.send({ ...common, ...extra, role: peer.role });
		}
	}

	requireAccess(peer) {
		check(this.peers.has(peer), t('已离开协作'));
		if (!peer.linkId) return check(peer.role === 'owner');
		const link = this.data.links.find(x => x.id === peer.linkId);
		if (!link || link.expires <= now()) {
			peer.end(t('链接已失效，请联系页面所有者'));
			throw new RoomError(t('链接已失效'));
		}
		peer.role = link.role;
	}

	over(version) {
		const offset = this.version - version;
		check(Number.isSafeInteger(version) && offset >= 0 && offset <= this.updates.length, t('离线时间较长，请先保留草稿，再重新连接'));
		return this.updates.slice(this.updates.length - offset);
	}

	join(peer, resume) {
		check(this.peers.size < 50, t('当前页面在线人数已满'));
		this.peers.add(peer);
		this.requireAccess(peer);
		const version = resume?.version;
		const canResume = resume?.epoch === this.epoch && Number.isSafeInteger(version) && version >= this.version - this.updates.length && version <= this.version;
		peer.send({
			type: 'join', epoch: this.epoch, version: this.version, id: peer.id, author: peer.author, role: peer.role, name: peer.name,
			...(canResume ? { updates: this.over(version).map(asUpdate) } : { body: this.doc.toString() }),
		});
		this.broadcast();
	}

	advance(updates, next) {
		this.doc = next;
		for (const { changes } of updates) {
			for (const thread of this.data.threads) mapRange(thread.range, changes);
			for (const peer of this.peers) mapRange(peer.range, changes);
		}
		this.version += updates.length;
		// Bound retained text too, e.g. when a collaborator repeatedly pastes a large block.
		for (const update of updates) {
			let size = 0;
			update.changes.iterChanges((from, to, start, end) => { size += end - start; });
			this.updates.push({ ...update, size });
			this.retained += size;
		}
		while (this.retained > 4 * MAX_SIZE || this.updates.length > LIMIT) {
			this.retained -= this.updates.shift().size;
		}
		const packet = { type: 'updates', updates: updates.map(asUpdate), version: this.version };
		for (const peer of this.peers) peer.send(packet);
	}

	async edit(peer, message) {
		check(canWrite(peer), t('当前权限不能编辑正文'));
		const { changes, version } = message;
		const over = this.over(version);
		let length = over[0]?.changes.length ?? this.doc.length;
		check(Array.isArray(changes) && changes.length > 0 && changes.length <= 100);
		const incoming = changes.map(raw => {
			const parsed = decode(raw, length);
			length = parsed.newLength;
			return { changes: parsed, clientID: peer.id };
		});
		const updates = rebaseUpdates(incoming, over);
		if (!updates.length) return;
		await this.write(peer, updates);
	}

	async write(peer, updates, action = t('编辑了正文')) {
		let next = this.doc;
		for (const { changes } of updates) {
			check(changes.length === next.length && changes.newLength <= MAX_SIZE);
			next = changes.apply(next);
		}
		const source = this.prefix + next.sliceString(0, next.length, this.newline);
		check(split(source).prefix === this.prefix && source.isWellFormed(), t('协作只能修改正文，不能修改页面属性'));
		const before = this.doc.toString();
		this.requireAccess(peer);
		const saved = await this.hub.articles.save(this.slug, { source, expectedRevision: this.revision }, {
			site: this.hub.site, before: original => this.hub.history.keepWritten(this.slug, original),
		});
		const snapshots = this.data.snapshots;
		if (!snapshots.length || snapshots[0].name !== peer.name || now() - snapshots[0].at > 120000 || action !== t('编辑了正文')) {
			snapshots.unshift({ id: randomUUID(), at: now(), name: peer.name, body: before });
			let size = 0;
			const full = snapshots.findIndex(item => (size += item.body.length) > 2 * MAX_SIZE);
			snapshots.splice(full === -1 ? 16 : Math.min(16, full));
		}
		this.revision = saved.revision;
		this.advance(updates, next);
		const delta = next.length - before.length;
		this.activity(peer.name, action, (delta > 0 ? '+' : '') + delta);
	}

	rangeOf(message) {
		const over = this.over(message.version);
		const range = { from: message.from, to: message.to };
		assertRange(range, over[0]?.changes.length ?? this.doc.length);
		for (const { changes } of over) mapRange(range, changes);
		assertRange(range, this.doc.length);
		return range;
	}

	async dispatch(peer, message) {
		this.requireAccess(peer);
		const { type } = message;
		if (type === 'cursor') {
			peer.active = message.active === true;
			peer.range = this.rangeOf(message);
			this.presence();
			return;
		}
		if (type === 'access') {
			check(peer.role === 'owner');
			await this.manage(message);
			return;
		}
		if (type === 'request') {
			check(peer.linkId && peer.role !== 'edit');
			const link = this.data.links.find(item => item.id === peer.linkId);
			if (!link.request) link.request = { name: peer.name, at: now() };
		} else if (type === 'rename') {
			peer.name = memberName(message.name);
			peer.send({ type: 'name', name: peer.name });
		} else if (type === 'restore' || type === 'preview') {
			check(peer.role === 'owner');
			const item = this.data.snapshots.find(item => item.id === message.id);
			check(item, t('该版本已不在列表中'));
			if (type === 'preview') return peer.send({ type: 'preview', id: item.id, body: item.body, version: this.version });
			check(message.version === this.version, t('正文有新修改，请重新预览再恢复'));
			await this.write(peer, [{ changes: diskChange(this.doc, textOf(item.body)), clientID: 'restore' }], t('恢复了一个版本'));
		} else if (type === 'edit') {
			await this.edit(peer, message);
		} else {
			check(peer.role !== 'view', t('当前权限仅可查看'));
			await this.discuss(peer, message);
		}
		await this.hub.persist(this);
		this.broadcast();
	}

	async manage(message) {
		const { action, id, role, duration } = message;
		const links = this.data.links;
		if (action === 'create') {
			check(roles.has(role) && [1, 24, 168, 720].includes(duration));
			check(links.length < 30, t('请先移除不再使用的分享链接'));
			const label = memberName(message.label);
			const endpoint = await this.hub.invite(message);
			links.push({ id: randomUUID(), label, role, expires: now() + duration * 3600000, ...endpoint });
		} else if (action === 'stop') {
			links.length = 0;
		} else {
			const link = links.find(link => link.id === id);
			check(link, t('此链接已移除'));
			if (action === 'revoke') links.splice(links.indexOf(link), 1);
			else if (action === 'role') {
				check(roles.has(role));
				link.role = role;
				delete link.request;
			} else if (action === 'decline') delete link.request;
			else check(false);
		}
		for (const peer of this.peers) {
			if (!peer.linkId) continue;
			const link = links.find(link => link.id === peer.linkId);
			if (!link || link.expires <= now()) peer.end(t('所有者已停止共享'));
			else if (peer.role !== link.role) {
				peer.role = link.role;
				peer.send({ type: 'role', role: peer.role });
			}
		}
		this.hub.stopUnused();
		try {
			await this.hub.persist(this);
		} catch (error) {
			if (action === 'create') links.pop();
			this.hub.stopUnused();
			throw error;
		}
		this.broadcast();
	}

	async discuss(peer, message) {
		const { type, id } = message;
		const text = plain(message.text);
		const threads = this.data.threads;
		if (['comment', 'reply', 'react'].includes(type)) check(JSON.stringify(threads).length < 800000, t('讨论已满，请先清理已解决的讨论'));
		const post = () => {
			check(text && text.length <= 2000, t('请填写 1 到 2000 个字符'));
			return { id: randomUUID(), name: peer.name, text, at: now(), author: peer.author, reactions: [] };
		};
		if (type === 'comment') {
			check(threads.length < 300, t('讨论过多，请先清理已解决的讨论'));
			const range = message.quote ? this.rangeOf(message) : null;
			if (range) {
				check(range.to - range.from <= 4000 && this.doc.sliceString(range.from, range.to) === message.quote, t('选中的正文已改变，请重新选择'));
				range.quote = message.quote;
			}
			const suggestion = message.suggestion;
			if (suggestion !== undefined) check(range && typeof suggestion === 'string' && suggestion.length <= 4000 && !/[\r\0]/u.test(suggestion));
			threads.unshift({ id: randomUUID(), range, suggestion, posts: [post()], resolved: false });
			this.activity(peer.name, suggestion !== undefined ? t('提出了修改建议') : t('发表了评论'));
			return;
		}
		const thread = threads.find(item => item.id === id);
		check(thread, t('这条讨论已不存在'));
		if (type === 'reply') {
			check(!thread.resolved && thread.posts.length < 100, t('当前讨论不能继续回复'));
			thread.posts.push(post());
			this.activity(peer.name, t('回复了评论'));
		} else if (type === 'resolve') {
			check(canWrite(peer) || thread.posts[0].author === peer.author, t('仅评论作者和编辑者可以更改状态'));
			thread.resolved = Boolean(message.resolved);
			this.activity(peer.name, thread.resolved ? t('解决了讨论') : t('重新打开了讨论'));
		} else if (type === 'accept') {
			check(canWrite(peer) && !thread.resolved && !thread.accepted && thread.suggestion !== undefined);
			const range = thread.range;
			check(!range.detached && this.doc.sliceString(range.from, range.to) === range.quote, t('原文已改动，不能直接采纳建议'));
			const changes = ChangeSet.of({ from: range.from, to: range.to, insert: thread.suggestion }, this.doc.length);
			await this.write(peer, [{ changes, clientID: 'suggestion' }], t('采纳了修改建议'));
			thread.resolved = thread.accepted = true;
		} else if (type === 'remove') {
			check(peer.role === 'owner' || (thread.posts.length === 1 && thread.posts[0].author === peer.author));
			threads.splice(threads.indexOf(thread), 1);
		} else if (type === 'react') {
			const post = thread.posts.find(item => item.id === message.post);
			check(post);
			const reactions = post.reactions;
			const index = reactions.findIndex(r => r.author === peer.author);
			if (index >= 0) reactions.splice(index, 1);
			else if (reactions.length < 100) reactions.push({ author: peer.author, name: peer.name });
		} else check(false);
	}
}
