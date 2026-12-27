import { randomBytes, createHmac, createHash } from 'node:crypto';
import { join } from 'node:path';
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { WebSocketServer } from 'ws';
import { t } from '@blog/i18n/index.mjs';
import { upgradeShare } from './upgrade.live.mjs';
import { SharedPage, memberName } from './room.mjs';
import { RoomError, check } from './room-error.mjs';
import { JOURNAL_FILE, ShareJournal } from './journal.mjs';
import { listenForGuests } from './network.mjs';
import { matchesTarget, publicConfig, publicTarget } from './public-endpoint.mjs';

const invalid = () => t('邀请链接无效或已过期，请联系页面所有者');
const fileName = slug => createHash('sha256').update(slug).digest('hex') + '.room';
const sign = (room, key) => createHmac('sha256', room.data.secret).update(key).digest('base64url');
const secret = value => typeof value === 'string' && /^[\w-]{24,80}$/u.test(value);
const valid = link => link.expires > Date.now();

// Local, trusted owner and untrusted guests deliberately have different listeners.
// Neither a name, a page identifier nor an owner flag on the wire grants access.
export class ShareHub {
	constructor({ articles, history, root, client, site, folder, localOnly, watcher, config = publicConfig(localOnly ? {} : process.env) }, previous, dispatch = () => this) {
		this.dispatch = dispatch;
		this.rooms = previous?.rooms ?? new Map();
		this.sockets = previous?.sockets ?? new WebSocketServer({ noServer: true, maxPayload: 4_100_000, perMessageDeflate: false });
		// Physical listeners, invitation state and the journal belong to the
		// workspace. Never bind the same endpoint or open the journal twice.
		if (previous) {
			for (const key of ['listener', 'publicListener', 'loading', 'openJournal', 'prepared', 'timer']) this[key] = previous[key];
		}
		Object.assign(this, { articles, history, root, client, site, folder, localOnly, config });
		this.unwatch = watcher?.subscribe(changes => {
			for (const { slug } of changes) {
				const room = this.rooms.get(slug);
				if (room && (room.pending || room.peers.size || room.data.links.length)) {
					void room.run(() => room.checkDisk()).catch(() => {});
				}
			}
		});
	}

	activate() {
		for (const room of this.rooms.values()) {
			room.hub = this;
			// SharedPage has only public state. Each socket holds the original
			// room object, including its queue and peers.
			Object.setPrototypeOf(room, SharedPage.prototype);
		}
	}

	empty() {
		return { secret: randomBytes(32).toString('hex'), links: [], snapshots: [], log: [], threads: [] };
	}

	async prepare() {
		await mkdir(this.folder, { recursive: true, mode: 0o700 });
		// This cache contains private TLS material and live invitations. Do not
		// add them to source control if the notebook itself is versioned.
		await writeFile(join(this.folder, '.gitignore'), '*\n', { flag: 'wx' }).catch(error => {
			if (error.code !== 'EEXIST') throw error;
		});
	}

	async journal() {
		await (this.prepared ??= this.prepare());
		return this.openJournal ??= ShareJournal.open(this.folder).catch(error => {
			this.openJournal = null;
			throw error;
		});
	}

	async persist(room) {
		await (this.prepared ??= this.prepare());
		const path = join(this.folder, fileName(room.slug));
		room.data.revision = room.revision;
		await writeFile(path + '.tmp', JSON.stringify({ slug: room.slug, data: room.data }), { mode: 0o600 });
		await rename(path + '.tmp', path);
	}

	async load() {
		const files = await readdir(this.folder).catch(error => {
			if (error.code === 'ENOENT') return [];
			throw error;
		});
		for (const file of files.filter(name => name.endsWith('.room'))) {
			const { slug, data } = JSON.parse(await readFile(join(this.folder, file), 'utf8'));
			if (file !== fileName(slug)) continue;
			data.links = data.links.filter(valid);
			this.rooms.set(slug, new SharedPage(this, slug, data));
		}
		// Recovery must complete before accepting visitors, even if no links
		// remain or the first owner never got as far as creating an invitation.
		if (!files.includes(JOURNAL_FILE)) return;
		const journal = await this.journal();
		for (const { slug, identity, base, doc } of journal.recover()) {
			const room = this.rooms.get(slug) ?? new SharedPage(this, slug, this.empty());
			if (room.data.identity && room.data.identity !== identity) {
				journal.detach(slug, identity, doc);
				continue;
			}
			this.rooms.set(slug, room);
			room.data.identity = identity;
			room.pending = base;
			room.doc = doc;
			room.relocate();
			await room.run(() => room.flush()).catch(() => {}); // A failed write is retried with the journal intact.
		}
	}

	ready() {
		return this.loading ??= this.load();
	}
	active(target) {
		return [...this.rooms.values()].some(room => room.data.links.some(link =>
			valid(link) && (target === undefined || matchesTarget(link, target))));
	}
	async resume() {
		await this.ready();
		if (this.closing) return;
		const jobs = [];
		if (this.active(null)) jobs.push(this.start());
		if (this.config.mode !== 'off') {
			for (const room of this.rooms.values()) {
				const link = room.data.links.find(link => valid(link) && link.publicUrl &&
					link.publicMode === this.config.mode && link.managed === !!this.config.url &&
					(!this.config.url || this.config.url === link.publicUrl));
				if (link) {
					jobs.push(this.start(publicTarget(this.config, link.publicUrl)));
					break;
				}
			}
		}
		await Promise.all(jobs);
	}
	async start(target = null) {
		const slot = target ? 'publicListener' : 'listener';
		const pending = target ? 'openingPublic' : 'openingLan';
		try {
			await (this.prepared ??= this.prepare());
			if (!this[slot]) this[slot] = await (this[pending] ??= listenForGuests(this.dispatch(), target));
			check(this[slot].target?.url === target?.url, t('此服务已有其他公网地址，请先撤销原地址的全部公网链接'));
			this.timer ??= setInterval(() => this.dispatch().expire(), 1000).unref();
		} catch (error) {
			if (error instanceof RoomError) throw error;
			if (target) throw new RoomError(t('公网共享启动失败，请检查监听端口 {port}、证书和访客资源', { port: target.port }));
			throw new RoomError(t('无法启动共享，请检查端口 4344 和访客页面资源'));
		} finally {
			this[pending] = undefined;
		}
	}

	async invite(message) {
		check(message.scope === undefined || ['public', 'lan'].includes(message.scope));
		if (message.scope === 'public') {
			const target = publicTarget(this.config, message.publicUrl);
			await this.start(target);
			return { publicUrl: target.url, publicMode: target.mode, managed: target.managed };
		}
		await this.start();
		return {};
	}

	expire() {
		for (const room of this.rooms.values()) {
			if (room.data.links.some(link => !valid(link))) void room.run(async () => {
				room.data.links = room.data.links.filter(valid);
				for (const peer of room.peers) {
					if (peer.linkId && !room.data.links.some(link => link.id === peer.linkId)) peer.end(invalid());
				}
				room.broadcast();
				await this.persist(room);
			}).catch(() => {});
		}
		this.stopUnused();
	}
	stopUnused(force = false) {
		for (const key of ['listener', 'publicListener']) {
			const listener = this[key];
			if (!listener || (!force && this.active(listener.target))) continue;
			listener.server.close();
			listener.server.closeAllConnections();
			this[key] = null;
		}
		if (this.listener || this.publicListener) return;
		clearInterval(this.timer);
		this.timer = undefined;
	}
	close() {
		return this.closing ??= this.shutdown();
	}

	async shutdown() {
		this.unwatch?.();
		clearInterval(this.timer);
		await this.loading?.catch(() => {});
		for (const ws of this.sockets.clients) ws.terminate();
		this.sockets.close();
		await Promise.all([...this.rooms.values()].map(room => room.run(() => room.finish())));
		this.stopUnused(true);
		(await this.openJournal)?.close();
	}
	network() {
		const { urls = [], fingerprint = '' } = this.listener || {};
		const { mode, url, port, error } = this.config;
		const activeUrl = this.publicListener?.target.url;
		return { urls, fingerprint, publicShare: {
			mode, error, port: this.publicListener?.server.address()?.port ?? port,
			url: url || activeUrl || '', activeUrl, fingerprint: this.publicListener?.fingerprint,
			customCert: !!this.config.cert, managed: !!url,
		} };
	}
	describe(room, link) {
		// The file manifest stays on the server, including on frequent room broadcasts.
		const { imageFiles, ...invitation } = link;
		return { ...invitation, token: sign(room, 'link/' + link.id) };
	}
	async refresh(room, openingAsOwner = false) {
		try {
			await room.refresh(openingAsOwner);
		} catch (error) {
			if (error.statusCode === 404 || error.code === 'ENOENT') await room.retire();
			throw error;
		}
	}
	async join(peer, message, owner) {
		await this.ready();
		check(!this.closing);
		check(message.type === 'join' && secret(message.client) && secret(message.identity));
		peer.name = memberName(message.name);
		let room;
		if (owner) {
			const { slug } = message;
			check(typeof slug === 'string' && slug && slug.length <= 255);
			room = this.rooms.get(slug);
			if (!room) {
				room = new SharedPage(this, slug, this.empty());
				this.rooms.set(slug, room);
			}
			peer.role = 'owner';
		} else {
			check(secret(message.token), invalid());
			for (const page of this.rooms.values()) {
				const link = page.data.links.find(link => valid(link) && matchesTarget(link, peer.target)
					&& sign(page, 'link/' + link.id) === message.token);
				if (!link) continue;
				room = page;
				peer.linkId = link.id;
				break;
			}
			check(room, invalid());
		}
		peer.room = room;
		await room.run(async () => {
			await this.refresh(room, owner);
			check(!peer.ended);
			const scope = peer.linkId || 'owner';
			peer.id = sign(room, scope + '/tab/' + message.client);
			peer.author = sign(room, scope + '/author/' + (owner ? '' : message.identity));
			for (const prior of room.peers) if (prior.id === peer.id) prior.end(t('此连接已在别处恢复'));
			peer.yText = message.format === 'y-text';
			room.join(peer, message.resume);
		});
	}

	upgrade(request, socket, head, handle = upgradeShare) {
		return handle(this, request, socket, head);
	}

	accept(request, socket, head, owner, target = null) {
		// Reserve slots for local owners to revoke a link even when the guest side is full.
		if (this.sockets.clients.size >= (owner ? 150 : target ? 120 : 140)) return socket.destroy();
		this.sockets.handleUpgrade(request, socket, head, ws => {
			const leave = () => {
				peer.ended = true;
				clearTimeout(timer);
				clearInterval(heartbeat);
				if (peer.room?.peers.delete(peer)) {
					const room = peer.room;
					room.presence();
					if (!room.peers.size && room.pending && !this.closing) {
						void room.run(() => room.flush()).catch(() => {});
					}
				}
			};
			const peer = {
				target,
				send(packet) {
					if (ws.bufferedAmount > 8_000_000) return ws.terminate();
					if (ws.readyState === 1) ws.send(JSON.stringify(packet));
				},
				end(error) {
					peer.send({ type: 'end', error });
					leave();
					ws.close(4001);
				},
			};
			const timer = setTimeout(() => ws.terminate(), 10000).unref();
			let alive = true;
			ws.on('pong', () => { alive = true; });
			const heartbeat = setInterval(() => {
				if (!alive) return ws.terminate();
				alive = false;
				ws.ping();
			}, 15000).unref();
			ws.on('close', leave);
			ws.on('error', leave);
			let queue = Promise.resolve(), pending = 0, bytes = 0, since = 0, count = 0;
			ws.on('message', (raw, binary) => {
				if (Date.now() - since > 1000) {
					since = Date.now();
					count = 0;
				}
				if (binary || (!peer.room && raw.length > 4096) || ++count > 100 || ++pending > 100 || (bytes += raw.length) > 8_000_000) return ws.terminate();
				queue = queue.then(async () => {
					if (peer.ended || this.closing) return;
					let message;
					try {
						message = JSON.parse(raw.toString());
						check(message && typeof message.type === 'string' && message.type.length <= 20);
						if (!peer.room) {
							await this.dispatch().join(peer, message, owner);
							clearTimeout(timer);
							return;
						}
						const room = peer.room;
						await room.run(async () => {
							room.requireAccess(peer);
							if (['edit', 'accept', 'restore', 'comment'].includes(message.type)) await room.checkDisk();
							await room.dispatch(peer, message);
						});
						if (!['edit', 'cursor', 'preview', 'image'].includes(message.type)) peer.send({ type: 'ok', action: message.type });
					} catch (error) {
						const text = error instanceof RoomError ? error.message : t('操作未完成，请确认页面仍存在并重试');
						if (!peer.room?.peers.has(peer)) return peer.end(text);
						if (error.statusCode === 409 && message.type === 'edit') {
							return ws.close(4010); // Rejoin, rebase the unacknowledged edits against disk.
						}
						peer.send({ type: 'error', action: message?.type, error: text });
					} finally {
						pending--;
						bytes -= raw.length;
					}
				});
			});
		});
	}
}
