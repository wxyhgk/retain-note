import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { link as hardlink, mkdtemp, mkdir, readFile, rm, rename, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, get as httpGet } from 'node:http';
import { get } from 'node:https';
import { WebSocket } from 'ws';
import sharp from 'sharp';
import * as Y from 'yjs';
import { ChangeSet } from '@codemirror/state';
import { ArticleRepository } from '../articles/article-repository.mjs';
import { ArticleHistory } from '../articles/article-history.mjs';
import { ShareHub } from './hub.mjs';
import { pageIdentity } from './room.mjs';
import { publicConfig, publicTarget, publicUrl } from './public-endpoint.mjs';
import { acceptsGuest } from './network.mjs';
import { GUEST_FILES } from './guest-build.mjs';
import { localCertificate } from '../remote/certificate.mjs';

const prefix = '\uFEFF---\r\ntitle: 共同笔记\r\ntags: [私密信息]\r\n---\r\n';
async function setup(t, env = {}) {
	const root = await mkdtemp(join(tmpdir(), 'rn-share-'));
	const articles = new ArticleRepository(root);
	const history = new ArticleHistory(root);
	const folder = join(root, '.cache');
	const client = join(root, 'assets');
	await mkdir(client);
	for (const name of Object.keys(GUEST_FILES)) await writeFile(join(client, name), name);
	await mkdir(join(root, 'note'));
	const path = join(root, 'note', 'index.md');
	await writeFile(path, prefix + '一二三\r\n');
	const create = (options = env) => new ShareHub({ folder, client, articles, history, localOnly: true, config: publicConfig(options) });
	const hub = create();
	const server = createServer();
	server.on('upgrade', (...args) => hub.upgrade(...args));
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const url = 'http://127.0.0.1:' + server.address().port;
	t.after(async () => {
		await hub.close();
		server.close();
		await rm(root, { recursive: true, force: true });
	});
	return { hub, create, articles, history, path, root, url };
}

async function open(url, invite = {}, fields = {}, options = {}) {
	const local = url.startsWith('http:');
	const ws = new WebSocket(url.replace(/^http/u, 'ws') + (local ? '/api/retainnote/page-share' : 'socket'), {
		origin: new URL(url).origin, rejectUnauthorized: false, ...options,
	});
	const packets = [];
	ws.on('message', raw => packets.push(JSON.parse(raw.toString())));
	await once(ws, 'open');
	const send = (type, data = {}) => ws.send(JSON.stringify({ type, ...data }));
	const next = async (type, predicate = () => true) => {
		for (;;) {
			const at = packets.findIndex(item => item.type === type && predicate(item));
			if (at !== -1) return packets.splice(at, 1)[0];
			if (ws.readyState >= 2) throw new Error('Closed waiting for ' + type + JSON.stringify(packets).slice(-500));
			await Promise.race([once(ws, 'message'), new Promise((_, reject) => setTimeout(() =>
				reject(new Error('Missing ' + type + JSON.stringify(packets).slice(-500))), 3000).unref())]);
		}
	};
	const hello = { name: local ? '主持人' : '小王', client: randomUUID(), identity: randomUUID(), slug: 'note', ...invite, ...fields };
	send('join', hello);
	return { send, next, ws, hello };
}
async function invite(owner, role) {
	owner.send('access', { action: 'create', role, label: role, duration: 24 });
	const info = await owner.next('room', x => x.links.some(link => link.label === role));
	const link = info.links.find(link => link.label === role);
	return { url: info.urls[0], token: link.token, id: link.id, fingerprint: info.fingerprint };
}
const edit = (version, length, from, insert) => ({ version, changes: [ChangeSet.of({ from, insert }, length).toJSON()] });

async function flush(peer) {
	peer.send('flush');
	await peer.next('ok', packet => packet.action === 'flush');
}

test('concurrent edits, retry, reconnect, external edits and history preserve original attributes and CRLF', async t => {
	const { url, hub, articles, history, path } = await setup(t);
	const a = await open(url);
	const first = await a.next('join');
	assert.equal(first.body, '一二三\n');
	const b = await open(url);
	await b.next('join');
	a.send('edit', edit(0, 4, 1, 'A'));
	b.send('edit', edit(0, 4, 1, 'B'));
	await b.next('updates', m => m.version === 2);
	await flush(a);
	const both = (await articles.snapshot('note')).source;
	assert.ok([prefix + '一AB二三\r\n', prefix + '一BA二三\r\n'].includes(both));
	assert.equal((await history.list('note')).length, 1);
	b.ws.close();
	const c = await open(url, b.hello, { resume: { epoch: first.epoch, version: 0 } });
	assert.equal((await c.next('join')).updates.length, 2);
	c.send('edit', edit(0, 4, 1, 'B'));
	c.send('rename', { name: '新作者' });
	await c.next('name');
	assert.equal((await articles.snapshot('note')).source, both);
	await writeFile(path, both.replace('一', '零一'));
	a.send('edit', edit(2, 6, 5, '四'));
	await a.next('updates', m => m.version === 4);
	await flush(a);
	assert.equal((await articles.snapshot('note')).source, both.replace('一', '零一').replace('三', '三四'));
	const room = hub.rooms.get('note');
	assert.equal(room.version, 4);
	a.send('edit', { version: 4, changes: [[[9, 'bad']]] });
	assert.equal((await a.next('error')).action, 'edit');
});

test('guest HTTP has no other routes, no metadata or authority, role checks, requests, immediate revocation and expiry', async t => {
	const { url, hub } = await setup(t);
	const owner = await open(url);
	await owner.next('join');
	const link = await invite(owner, 'view');
	assert.match(link.fingerprint, /^(\w\w:){31}\w\w$/u);
	for (const path of ['', 'guest.js', 'guest.css', 'guest-mermaid.js', 'api/retainnote/articles', 'guest.js?foo', 'note/index.md', 'socket']) {
		const status = await new Promise((resolve, reject) => get(link.url + path, { rejectUnauthorized: false }, response => {
			response.resume();
			resolve(response.statusCode);
		}).on('error', reject));
		assert.equal(status, ['', ...Object.keys(GUEST_FILES)].includes(path) ? 200 : 404);
	}
	const forged = await open(link.url, { token: randomUUID(), role: 'owner' });
	assert.match((await forged.next('end')).error, /失效|过期/u);
	const guest = await open(link.url, { token: link.token, slug: 'other', role: 'owner' });
	const joined = await guest.next('join');
	assert.equal(joined.role, 'view');
	const info = await guest.next('room');
	assert.equal(info.title, '共同笔记');
	assert.doesNotMatch(JSON.stringify([info, joined]), /私密信息|token|urls|fingerprint|snapshots|links/u);
	for (const type of ['edit', 'access', 'comment', 'restore', 'preview', 'flush']) {
		guest.send(type, { ...edit(0, 4, 1, 'x'), action: 'stop', text: 'x' });
		assert.equal((await guest.next('error')).action, type);
	}
	guest.send('request');
	await owner.next('room', x => x.links[0]?.request);
	owner.send('access', { action: 'role', id: link.id, role: 'edit' });
	assert.equal((await guest.next('role')).role, 'edit');
	guest.send('edit', edit(0, 4, 1, 'x'));
	await guest.next('updates');
	owner.send('access', { action: 'role', id: link.id, role: 'view' });
	assert.equal((await guest.next('role')).role, 'view');
	guest.send('edit', edit(1, 5, 2, 'x'));
	await guest.next('error');
	owner.send('access', { action: 'revoke', id: link.id });
	await guest.next('end');
	const second = await invite(owner, 'comment');
	const reviewer = await open(second.url, { token: second.token });
	await reviewer.next('join');
	hub.rooms.get('note').data.links[0].expires = Date.now() - 1;
	hub.expire();
	await reviewer.next('end');
	assert.equal(hub.listener, null);
});

test('comments anchor through edits, suggestions check original text, and only a current preview can be restored', async t => {
	const { url, articles } = await setup(t);
	const owner = await open(url);
	await owner.next('join');
	const link = await invite(owner, 'comment');
	const guest = await open(link.url, { token: link.token });
	await guest.next('join');
	guest.send('edit', edit(0, 4, 0, 'x'));
	await guest.next('error');
	guest.send('comment', { text: '改为繁体', quote: '二三', from: 1, to: 3, version: 0, suggestion: '貳參' });
	const { id } = (await owner.next('room', info => info.threads.length === 1)).threads[0];
	owner.send('edit', edit(0, 4, 0, '零'));
	const shifted = await owner.next('room', info => info.threads[0]?.range.from === 2);
	assert.equal(shifted.threads[0].range.to, 4);
	const snapshot = shifted.snapshots[0].id;
	owner.send('preview', { id: snapshot });
	const preview = await owner.next('preview');
	assert.equal(preview.body, '一二三\n');
	owner.send('edit', edit(1, 5, 3, '十'));
	await owner.next('updates', info => info.version === 2);
	owner.send('accept', { id });
	assert.match((await owner.next('error')).error, /原文/u);
	owner.send('restore', { id: snapshot, version: preview.version });
	assert.match((await owner.next('error')).error, /预览/u);
	owner.send('restore', { id: snapshot, version: 2 });
	await guest.next('updates', info => info.version === 3);
	await flush(owner);
	assert.equal((await articles.snapshot('note')).source, prefix + '一二三\r\n');
});

test('restart resumes only live invitations, preserving comments. A replacement folder with the same slug cannot inherit one', async t => {
	const { url, hub, create, root } = await setup(t);
	const owner = await open(url);
	await owner.next('join');
	const link = await invite(owner, 'comment');
	owner.send('comment', { text: '保留讨论' });
	await owner.next('ok', packet => packet.action === 'comment');
	await hub.close();
	const next = create();
	try {
		await next.resume();
		assert.equal(next.network().fingerprint, link.fingerprint);
		const guest = await open(next.network().urls[0], { token: link.token });
		assert.equal((await guest.next('room')).threads[0].posts[0].text, '保留讨论');
		await rename(join(root, 'note'), join(root, 'old-note'));
		await mkdir(join(root, 'note'));
		await writeFile(join(root, 'note', 'index.md'), '这是另一篇笔记');
		const other = await open(next.network().urls[0], { token: link.token });
		await guest.next('end');
		await other.next('end');
		assert.equal(next.active(), false);
	} finally { await next.close(); }
});

test('owner connection refuses guests, missing or foreign origins, and cross-device requests', async t => {
	const { url } = await setup(t);
	for (const headers of [{}, { Origin: 'https://other.invalid' }, { Origin: url, 'x-retainnote-remote': '1' }]) {
		const ws = new WebSocket(url.replace('http:', 'ws:') + '/api/retainnote/page-share', { headers });
		const [error] = await once(ws, 'error');
		assert.match(error.message, /403/u);
	}
});

test('a guest may not introduce page properties or edit a different page through a valid token', async t => {
	const { url, path, root, articles } = await setup(t);
	await writeFile(path, '正文');
	await mkdir(join(root, 'another'));
	await writeFile(join(root, 'another', 'index.md'), '邻页');
	const owner = await open(url);
	await owner.next('join');
	const link = await invite(owner, 'edit');
	const guest = await open(link.url, { token: link.token, slug: 'another' });
	assert.equal((await guest.next('join')).body, '正文');
	guest.send('edit', edit(0, 2, 0, '---\ntitle: 不允许\n---\n'));
	assert.match((await guest.next('error')).error, /属性/u);
	guest.send('edit', { ...edit(0, 2, 0, '新'), slug: 'another', role: 'owner' });
	await guest.next('updates');
	await flush(guest);
	assert.equal((await articles.snapshot('note')).source, '新正文');
	assert.equal((await articles.snapshot('another')).source, '邻页');
});

test('five accepted batches reach another editor from SQLite before a single Markdown save', async t => {
	const { url, articles, path, hub } = await setup(t);
	const a = await open(url), b = await open(url);
	await a.next('join');
	await b.next('join');
	let snapshots = 0, writes = 0;
	const snapshot = articles.snapshot.bind(articles), save = articles.save.bind(articles);
	articles.snapshot = (...args) => { snapshots++; return snapshot(...args); };
	articles.save = (...args) => { writes++; return save(...args); };
	for (let i = 0; i < 5; i++) a.send('edit', edit(i, 4 + i, 1, '字'));
	await b.next('updates', data => data.version === 5);
	assert.equal(snapshots, 0);
	assert.equal(writes, 0);
	assert.equal(await readFile(path, 'utf8'), prefix + '一二三\r\n');
	const journal = await hub.journal();
	assert.equal(journal.db.prepare('SELECT count(*) n FROM batches').get().n, 5);
	assert.equal([...journal.recover()][0].doc.toString(), '一字字字字字二三\n');
	await b.next('room', data => data.writeback === 'pending');
	await b.next('room', data => data.writeback === 'saved' && data.snapshots.length);
	assert.equal(writes, 1);
	assert.equal(snapshots, 1);
	assert.equal(await readFile(path, 'utf8'), prefix + '一字字字字字二三\r\n');
	assert.deepEqual([...journal.recover()], []);
});

test('Yjs WebSocket edits share the journal with legacy editors, reject stale epochs and preserve emoji on external changes', async t => {
	const { url, hub, path } = await setup(t);
	const a = await open(url), b = await open(url);
	const initial = await a.next('join');
	await b.next('join');
	const view = new Y.Doc();
	Y.applyUpdate(view, Buffer.from(initial.y, 'base64'));
	const shared = view.getText('body');
	const vector = Y.encodeStateVector(view);
	shared.insert(0, '🍏');
	const update = { epoch: initial.epoch, y: Buffer.from(Y.encodeStateAsUpdate(view, vector)).toString('base64'), op: 'start' };
	a.send('edit', { ...update, epoch: 'old' });
	assert.match((await a.next('error')).error, /会话/u);
	a.send('edit', update);
	assert.equal((await b.next('updates')).by, initial.id);
	a.send('edit', update);
	await b.next('updates', data => data.version === 2);
	b.send('edit', edit(2, 6, 4, '乙'));
	const ack = await a.next('updates', packet => packet.version === 3);
	Y.applyUpdate(view, Buffer.from(ack.y, 'base64'));
	assert.equal(shared.toString(), '🍏一二乙三\n');
	assert.equal([...(await hub.journal()).recover()][0].doc.toString(), shared.toString());
	await flush(a);
	await writeFile(path, prefix + '🍎一二乙三\r\n');
	await hub.rooms.get('note').run(() => hub.rooms.get('note').checkDisk());
	const external = await a.next('updates', packet => packet.version === 4);
	Y.applyUpdate(view, Buffer.from(external.y, 'base64'));
	assert.equal(shared.toString(), '🍎一二乙三\n');
	view.destroy();
});

test('a failed journal transaction cannot publish edits or advance the client version', async t => {
	const { url, path, hub } = await setup(t);
	const a = await open(url);
	await a.next('join');
	const journal = await hub.journal();
	journal.db.exec("CREATE TRIGGER fail BEFORE INSERT ON batches BEGIN SELECT RAISE(ABORT, 'test failure'); END");
	a.send('edit', edit(0, 4, 0, '新'));
	await a.next('error', data => data.action === 'edit');
	assert.equal(hub.rooms.get('note').version, 0);
	assert.deepEqual([...journal.recover()], []);
	assert.equal(await readFile(path, 'utf8'), prefix + '一二三\r\n');
	journal.db.exec('DROP TRIGGER fail');
	a.send('edit', edit(0, 4, 0, '新'));
	await a.next('updates', data => data.version === 1);
	await flush(a);
	assert.equal(await readFile(path, 'utf8'), prefix + '新一二三\r\n');
});

test('if Markdown stays unwritable, acknowledged changes survive shutdown and replay without any active invitation', async t => {
	const { url, articles, path, hub, create } = await setup(t);
	const a = await open(url);
	await a.next('join');
	const save = articles.save.bind(articles);
	articles.save = async () => { throw new Error('simulated disk failure'); };
	a.send('edit', edit(0, 4, 0, '保留'));
	await a.next('updates');
	a.send('flush');
	const failed = await a.next('room', data => data.writeback === 'failed');
	assert.match(failed.writebackError, /重试/u);
	assert.match((await a.next('error', data => data.action === 'flush')).error, /重试/u);
	await hub.close();
	assert.equal(await readFile(path, 'utf8'), prefix + '一二三\r\n');
	articles.save = save;
	for (let i = 0; i < 2; i++) {
		const resumed = create();
		try {
			await resumed.resume();
			assert.deepEqual([...(await resumed.journal()).recover()], []);
			assert.equal(await readFile(path, 'utf8'), prefix + '保留一二三\r\n');
		} finally { await resumed.close(); }
	}
});

test('an interrupted process leaves committed SQLite WAL entries recoverable without an orderly shutdown', async t => {
	const { articles, hub, root, path } = await setup(t);
	await hub.prepare();
	const identity = await pageIdentity(await articles.snapshot('note'));
	// The child deliberately skips close(), so recovery does not depend on
	// either the WebSocket disconnect handler or the graceful shutdown path.
	const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
		import { ShareJournal } from ${JSON.stringify(new URL('./journal.mjs', import.meta.url).href)};
		import { Text, ChangeSet } from '@codemirror/state';
		const journal = await ShareJournal.open(process.argv[1]);
		const base = Text.of(['一二三', '']);
		const changes = ChangeSet.of({ from: 1, insert: '已记入日志' }, base.length);
		journal.append('note', process.argv[2], base, [{ changes }]);
		process.exit(0);
	`, join(root, '.cache'), identity], { windowsHide: true, encoding: 'utf8', timeout: 15000 });
	assert.equal(child.status, 0, child.stderr);
	assert.equal(await readFile(path, 'utf8'), prefix + '一二三\r\n');
	await hub.resume();
	assert.equal(await readFile(path, 'utf8'), prefix + '一已记入日志二三\r\n');
	assert.deepEqual([...(await hub.journal()).recover()], []);
});

test('external file edit in the pending interval preserves unrelated characters and the new frontmatter', async t => {
	const { url, path } = await setup(t);
	const a = await open(url);
	await a.next('join');
	a.send('edit', edit(0, 4, 0, '甲'));
	await a.next('updates');
	const external = prefix.replace('共同笔记', '本机改名');
	await writeFile(path, external + '一二三乙\r\n');
	await flush(a);
	assert.equal(await readFile(path, 'utf8'), external + '甲一二三乙\r\n');
	await a.next('updates', data => data.version === 2 && data.updates[0].clientID === 'disk');
});

test('a conflicting external replacement wins on disk and keeps the shared draft in owner-only history', async t => {
	const { url, path, hub } = await setup(t);
	const owner = await open(url);
	await owner.next('join');
	owner.send('edit', { version: 0, changes: [ChangeSet.of({ from: 0, to: 3, insert: '协作修改' }, 4).toJSON()] });
	await owner.next('updates');
	await writeFile(path, prefix + '外部修改\r\n');
	await flush(owner);
	const conflict = await owner.next('room', data => data.writeback === 'conflict');
	assert.equal(await readFile(path, 'utf8'), prefix + '外部修改\r\n');
	assert.equal(hub.rooms.get('note').doc.toString(), '外部修改\n');
	assert.deepEqual([...(await hub.journal()).recover()], []);
	owner.send('preview', { id: conflict.snapshots[0].id });
	const preview = await owner.next('preview');
	assert.equal(preview.body, '协作修改\n');
	owner.send('restore', { id: preview.id, version: preview.version });
	await owner.next('ok', data => data.action === 'restore');
	await flush(owner);
	assert.equal(await readFile(path, 'utf8'), prefix + '协作修改\r\n');
});

test('a replacement folder cannot inherit unflushed edits, even with the exact same original contents', async t => {
	const { url, root, path, hub } = await setup(t);
	const owner = await open(url);
	await owner.next('join');
	owner.send('edit', edit(0, 4, 0, '旧页'));
	await owner.next('updates');
	await rename(join(root, 'note'), join(root, 'old-note'));
	await mkdir(join(root, 'note'));
	await writeFile(path, prefix + '一二三\r\n');
	owner.send('flush');
	await owner.next('end');
	const journal = await hub.journal();
	assert.equal(journal.db.prepare('SELECT draft FROM detached').get().draft, '旧页一二三\n');
	assert.deepEqual([...journal.recover()], []);
	const next = await open(url);
	assert.equal((await next.next('join')).body, '一二三\n');
	assert.equal(await readFile(path, 'utf8'), prefix + '一二三\r\n');
});

const advertised = 'https://203.0.113.27:8443/';
const createPublic = (owner, publicUrl = advertised) => owner.send('access', {
	action: 'create', role: 'edit', label: '外部', scope: 'public', duration: 24, publicUrl,
});
const publicRoom = owner => owner.next('room', x => x.links.some(link => link.publicUrl));
function route(hub) {
	const gateway = hub.publicListener;
	const url = new URL(gateway.target.url);
	const proxy = gateway.target.mode === 'proxy';
	const port = gateway.server.address().port;
	assert.equal(gateway.server.address().address, '127.0.0.1');
	return {
		root: (proxy ? 'http://' : 'https://') + '127.0.0.1:' + port + '/',
		headers: { Host: url.host, ...(proxy ? { 'X-Forwarded-Proto': 'https' } : {}) },
		origin: url.origin, proxy,
	};
}
function visitor(hub, token, overrides = {}) {
	const { root, origin, headers } = route(hub);
	return open(root.replace(/^http/u, 'ws'), { token }, {}, { origin, headers, ...overrides });
}
function request(hub, path, overrides = {}) {
	const { root, proxy, headers } = route(hub);
	return new Promise((resolve, reject) => (proxy ? httpGet : get)(root + path, {
		rejectUnauthorized: false, headers, ...overrides,
	}, res => {
		res.resume();
		resolve({ status: res.statusCode, csp: res.headers['content-security-policy'], cert: res.socket.getPeerCertificate?.() });
	}).on('error', reject));
}

test('external origins are unambiguous and cannot include credentials, insecure schemes or hidden paths', () => {
	assert.equal(publicUrl('203.0.113.27'), 'https://203.0.113.27:4345/');
	assert.equal(publicUrl('203.0.113.27:8443'), advertised);
	assert.equal(publicUrl('SHARE.example.test:443'), 'https://share.example.test/');
	assert.equal(publicUrl('https://share.example.test'), 'https://share.example.test/');
	assert.equal(publicUrl('[2001:db8::10]:8080'), 'https://[2001:db8::10]:8080/');
	assert.equal(publicUrl('2001:db8::10'), 'https://[2001:db8::10]:4345/');
	for (const input of ['', 'http://example.test', 'localhost', '127.0.0.1', '::1', '[::ffff:127.0.0.1]',
		'192.168.1.4', '10.2.1.3', '100.64.1.1', '0.0.0.0', '169.254.1.1', '203.0.113.5:0',
		'example.test:66000', 'https://user@example.test', 'example.test/#secret', 'https://example.test/a/..',
		'example.test?x', 'example.test//', 'example.test\\other', '0x08080808', '203.0.113.27\r\nX: 1']) {
		assert.throws(() => publicUrl(input), /HTTPS/u, input);
	}
	for (const env of [
		{ RETAINNOTE_SHARE_PUBLIC_URL: 'http://share.example.test' }, { RETAINNOTE_SHARE_PUBLIC_MODE: 'proxy' },
		{ RETAINNOTE_SHARE_PUBLIC_MODE: 'unexpected' }, { RETAINNOTE_SHARE_TLS_KEY: 'key' },
		{ RETAINNOTE_SHARE_PUBLIC_PORT: '4321' }, { RETAINNOTE_SHARE_PUBLIC_PORT: '4344' },
	]) assert.equal(publicConfig(env).mode, 'off');
});

test('LAN requests stay private and forwarded headers never turn a public connection into a private one', () => {
	const target = publicTarget(publicConfig({ RETAINNOTE_SHARE_PUBLIC_PORT: '5445' }), '203.0.113.27:8443');
	assert.equal(target.bind, '0.0.0.0');
	assert.equal(target.port, 5445);
	const req = { socket: { remoteAddress: '198.51.100.80', localPort: 4344 },
		headers: { host: '192.168.1.50:4344', 'x-forwarded-for': '127.0.0.1', 'x-forwarded-host': '203.0.113.27:8443' } };
	assert.equal(acceptsGuest(req, null, ['192.168.1.50']), false);
	assert.equal(acceptsGuest(req, target), false);
	req.headers.host = '203.0.113.27:8443';
	assert.equal(acceptsGuest(req, target), true);
	assert.equal(acceptsGuest(req, { ...target, mode: 'proxy' }), false);
});

test('public TLS, external port mapping, isolated tokens, revoke, independent listeners, and TLS renewal for a new IP', async t => {
	const { url, hub } = await setup(t);
	const owner = await open(url);
	await owner.next('join');
	const lan = await invite(owner, 'view');
	assert.ok(!hub.publicListener);
	createPublic(owner);
	const info = await publicRoom(owner);
	const link = info.links.find(item => item.publicUrl);
	assert.equal(link.publicUrl, advertised);
	assert.notEqual(info.fingerprint, info.publicShare.fingerprint);
	const { status, cert, csp } = await request(hub, '');
	assert.equal(status, 200);
	assert.equal(cert.fingerprint256, info.publicShare.fingerprint);
	assert.match(cert.subjectaltname, /IP Address:203\.0\.113\.27/u);
	assert.match(csp, /wss:\/\/203\.0\.113\.27:8443/u);
	assert.equal((await request(hub, '', { headers: { Host: 'unexpected.test', 'X-Forwarded-Host': '203.0.113.27:8443' } })).status, 404);
	assert.equal((await request(hub, 'api/retainnote/articles')).status, 404);
	await assert.rejects(visitor(hub, link.token, { origin: 'https://other.test' }));
	const wrongDoor = await visitor(hub, lan.token);
	await wrongDoor.next('end');
	const privateGuest = await open(lan.url, { token: link.token });
	await privateGuest.next('end');
	const guest = await visitor(hub, link.token);
	assert.equal((await guest.next('join')).role, 'edit');
	assert.ok(!('publicShare' in await guest.next('room')));
	createPublic(owner, '203.0.113.28');
	assert.match((await owner.next('error')).error, /已有其他公网地址/u);
	owner.send('access', { action: 'revoke', id: link.id });
	await guest.next('end');
	await owner.next('room', x => !x.publicShare.activeUrl && x.links.length === 1);
	assert.ok(!hub.publicListener && hub.listener);
	const privateReader = await open(lan.url, { token: lan.token });
	assert.equal((await privateReader.next('join')).role, 'view');
	createPublic(owner, '203.0.113.28');
	const other = await owner.next('room', x => x.publicShare.activeUrl === 'https://203.0.113.28:4345/');
	assert.notEqual(other.publicShare.fingerprint, info.publicShare.fingerprint);
	assert.match((await request(hub, '')).cert.subjectaltname, /IP Address:203\.0\.113\.28/u);
});

test('server reverse proxy accepts only the configured TLS authority on loopback and resumes without opening a LAN door', async t => {
	const env = { RETAINNOTE_SHARE_PUBLIC_URL: 'https://share.example.test', RETAINNOTE_SHARE_PUBLIC_MODE: 'proxy' };
	const { url, hub, create } = await setup(t, env);
	const owner = await open(url);
	await owner.next('join');
	createPublic(owner);
	assert.match((await owner.next('error')).error, /服务器指定/u);
	assert.ok(!hub.publicListener);
	createPublic(owner, '');
	const info = await publicRoom(owner);
	assert.equal(info.publicShare.mode, 'proxy');
	assert.equal(info.publicShare.fingerprint, '');
	assert.equal(info.publicShare.activeUrl, 'https://share.example.test/');
	assert.ok(!hub.listener);
	const { token } = info.links[0];
	assert.equal((await request(hub, 'guest.js')).status, 200);
	assert.equal((await request(hub, '', { headers: { Host: 'share.example.test' } })).status, 404);
	assert.equal((await request(hub, '', { headers: { Host: 'localhost', 'X-Forwarded-Host': 'share.example.test', 'X-Forwarded-Proto': 'https' } })).status, 404);
	await assert.rejects(visitor(hub, token, { headers: { Host: 'share.example.test', 'X-Forwarded-Proto': 'http' } }));
	const guest = await visitor(hub, token);
	await guest.next('join');
	guest.send('edit', edit(0, 4, 1, '二'));
	await guest.next('updates');
	await hub.close();
	for (const other of [{}, { ...env, RETAINNOTE_SHARE_PUBLIC_MODE: 'direct' }, { ...env, RETAINNOTE_SHARE_PUBLIC_URL: 'https://elsewhere.example.test' }]) {
		const next = create(other);
		await next.resume();
		assert.ok(!next.publicListener && !next.listener);
		await next.close();
	}
	const next = create();
	try {
		await next.resume();
		const resumed = await visitor(next, token);
		assert.equal((await resumed.next('join')).body, '一二二三\n');
		next.rooms.get('note').data.links[0].expires = Date.now() - 1;
		next.expire();
		await resumed.next('end');
		assert.ok(!next.publicListener);
	} finally { await next.close(); }
});

test('public certificate files are checked for the exact address, values stay off the wire, bad certificates fail closed', async t => {
	const { url, hub, root } = await setup(t);
	const env = { RETAINNOTE_SHARE_PUBLIC_URL: advertised, RETAINNOTE_SHARE_TLS_CERT: join(root, 'chain.pem'), RETAINNOTE_SHARE_TLS_KEY: join(root, 'key.pem') };
	hub.config = publicConfig(env);
	const owner = await open(url);
	await owner.next('join');
	const pair = await localCertificate(['203.0.113.26'], 'Wrong address', 2);
	await writeFile(env.RETAINNOTE_SHARE_TLS_CERT, pair.cert);
	await writeFile(env.RETAINNOTE_SHARE_TLS_KEY, pair.key);
	createPublic(owner);
	assert.match((await owner.next('error')).error, /证书/u);
	assert.ok(!hub.publicListener);
	const valid = await localCertificate(['203.0.113.27'], 'Correct address', 2);
	await writeFile(env.RETAINNOTE_SHARE_TLS_CERT, valid.cert);
	await writeFile(env.RETAINNOTE_SHARE_TLS_KEY, valid.key);
	createPublic(owner);
	const info = await publicRoom(owner);
	assert.equal(info.publicShare.customCert, true);
	assert.equal(info.links.length, 1);
	assert.doesNotMatch(JSON.stringify(info), /key\.pem|chain\.pem|PRIVATE KEY/u);
	assert.equal((await request(hub, '')).cert.subject.CN, 'Correct address');
});

test('direct DNS and IPv6 addresses produce the appropriate certificate name and a disabled server still supports LAN links', async t => {
	const { url, hub } = await setup(t, { RETAINNOTE_SHARE_PUBLIC_MODE: 'off' });
	const owner = await open(url);
	await owner.next('join');
	createPublic(owner);
	await owner.next('error');
	assert.ok(!hub.publicListener);
	await invite(owner, 'view');
	hub.config = publicConfig({});
	for (const [host, match] of [['https://share.example.test', /DNS:share\.example\.test/u], ['[2001:db8::10]', /IP Address:2001:DB8/iu]]) {
		createPublic(owner, host);
		const info = await publicRoom(owner);
		assert.match((await request(hub, '')).cert.subjectaltname, match);
		owner.send('access', { action: 'revoke', id: info.links.find(link => link.publicUrl).id });
		await owner.next('room', x => !x.publicShare.activeUrl && x.links.length === 1);
	}
});

test('native page properties stay private and cannot clobber concurrent edits or the shared body', async t => {
	const { url, articles } = await setup(t);
	const owner = await open(url);
	await owner.next('join');
	assert.equal((await owner.next('room')).prefix, prefix);
	const link = await invite(owner, 'edit');
	const guest = await open(link.url, { token: link.token });
	await guest.next('join');
	guest.send('edit', edit(0, 4, 1, '同写'));
	await owner.next('updates');
	const next = prefix.replace('共同笔记', '新标题');
	guest.send('properties', { previous: prefix, prefix: next });
	assert.equal((await guest.next('error')).action, 'properties');
	owner.send('properties', { previous: prefix, prefix: next });
	await owner.next('ok', m => m.action === 'properties');
	const other = await guest.next('room', m => m.title === '新标题');
	for (const key of ['prefix', 'revision', 'properties']) assert.ok(!(key in other));
	const updated = await owner.next('room', m => m.title === '新标题');
	assert.equal(updated.prefix, next);
	assert.equal(updated.properties.title, '新标题');
	assert.equal(updated.revision, (await articles.snapshot('note')).revision);
	for (const [previous, invalid] of [[prefix, prefix], [next, next + '额外正文']]) {
		owner.send('properties', { previous, prefix: invalid });
		await owner.next('error', m => m.action === 'properties');
	}
	assert.equal((await articles.snapshot('note')).source, next + '一同写二三\r\n');
});

const fixtureImage = (color = '#197460') => sharp({
	create: { width: 5, height: 7, channels: 3, background: color },
}).png().toBuffer();

async function requestImage(peer, src) {
	const id = randomUUID();
	peer.send('image', { src, id });
	return (await peer.next('image', packet => packet.id === id)).url;
}

test('an image invitation sends only referenced raster previews and the public appearance, never frontmatter or file metadata', async t => {
	const { url, root, path } = await setup(t);
	const image = await fixtureImage();
	await mkdir(join(root, 'note', 'img', '目录'), { recursive: true });
	await mkdir(join(root, 'note', 'assets'));
	await writeFile(join(root, 'note', 'img', '目录', '一 张.png'), Buffer.concat([image, Buffer.from('PRIVATE_SUFFIX')]));
	await writeFile(join(root, 'note', 'assets', 'ref.jpg'), await sharp(image).jpeg().toBuffer());
	const appearance = prefix.replace('tags:', 'icon: "🧭"\r\nwide: true\r\nnumbered: true\r\ndescription: PRIVATE_DESCRIPTION\r\ntags:');
	await writeFile(path, appearance + '![照片](./img/目录/一%20张.png "alt")\n\n![图][ref]\n\n[ref]: assets/ref.jpg\n');
	const owner = await open(url);
	await owner.next('join');
	const invitation = await invite(owner, 'view');
	const guest = await open(invitation.url, { token: invitation.token });
	const info = await guest.next('room');
	assert.deepEqual(info.appearance, { icon: '🧭', wide: true, numbered: true });
	assert.equal(info.images, true);
	assert.doesNotMatch(JSON.stringify(info), /私密信息|PRIVATE_DESCRIPTION|imageFiles|imageCeiling|directory|prefix|properties/u);
	for (const src of ['./img/目录/一%20张.png', 'assets/ref.jpg']) {
		const preview = await requestImage(guest, src);
		assert.match(preview, /^data:image\/webp;base64,/u);
		const bytes = Buffer.from(preview.split(',')[1], 'base64');
		assert.ok(!bytes.includes('PRIVATE_SUFFIX'));
		const details = await sharp(bytes).metadata();
		assert.equal(details.width, 5);
		assert.equal(details.height, 7);
		assert.equal(details.format, 'webp');
		assert.equal(details.exif, undefined);
	}
	assert.ok(await requestImage(guest, 'img/目录/一 张.png'));
	assert.equal(await requestImage(guest, './img/目录/一%20张.png'), '', 'per-file limit includes encoded aliases');
	owner.send('properties', { previous: appearance, prefix: prefix.replace('tags:', 'icon: PRIVATE_ICON\r\ntags:') });
	const updated = await guest.next('room', next => !next.appearance.wide);
	assert.deepEqual(updated.appearance, { wide: false, numbered: false });
	assert.doesNotMatch(JSON.stringify(updated), /PRIVATE_ICON|私密信息/u);
});

test('an image grant rejects private paths, unreferenced Markdown, links, directories, oversized or invalid images and symlinks', async t => {
	const { root, path, url } = await setup(t);
	const page = join(root, 'note');
	await mkdir(join(page, 'img'));
	await mkdir(join(page, 'ai'));
	await mkdir(join(root, 'outside'));
	const png = await fixtureImage();
	for (const name of ['img/link.png', 'img/code.png', 'img/html.png', 'img/unused.png', 'img/plain.png', 'img/mismatch.jpg', 'ai/person.png']) {
		await writeFile(join(page, name), png);
	}
	await writeFile(join(root, 'outside', 'secret.png'), png);
	await hardlink(join(root, 'outside', 'secret.png'), join(page, 'img', 'hard.png'));
	await symlink(join(root, 'outside'), join(page, 'img', 'outside'), process.platform === 'win32' ? 'junction' : 'dir');
	await writeFile(join(page, 'img', 'broken.png'), png.subarray(0, 30));
	await writeFile(join(page, 'img', 'script.png'), '<svg><script>alert(1)</script></svg>');
	await writeFile(join(page, 'img', 'script.svg'), '<svg width="1" height="1"/>');
	await writeFile(join(page, 'img', 'large.png'), Buffer.alloc(8 * 1024 * 1024 + 1));
	const denied = [
		'img/hard.png', 'img/outside/secret.png', 'img/broken.png', 'img/script.png', 'img/script.svg',
		'img/large.png', 'img/mismatch.jpg', 'ai/person.png', 'img/../ai/person.png', 'img/%2e%2e/ai/person.png',
		'../outside/secret.png', 'img/%2foutside/secret.png', 'img/%5coutside/secret.png', 'img/plain.png:alt.png',
		'/img/plain.png', 'C:/img/plain.png', 'file:///img/plain.png', 'https://external.invalid/test.png', '//external.invalid/img/plain.png',
	];
	await writeFile(path, prefix + denied.map(src => '![](' + src + ')').join('\n\n') +
		'\n\n[link](./img/link.png)\n\n    ![](img/code.png)\n\n<img src="img/html.png">\n\n[unused]: img/unused.png\n');
	const owner = await open(url);
	await owner.next('join');
	const invitation = await invite(owner, 'comment');
	const guest = await open(invitation.url, { token: invitation.token });
	await guest.next('join');
	for (const src of [...denied, 'img/link.png', 'img/code.png', 'img/html.png', 'img/unused.png', 'img/plain.png', {}, null]) {
		assert.equal(await requestImage(guest, src), '', JSON.stringify(src));
	}
});

test('editing the note cannot expand an image grant, even through a later invitation, changed bytes or a restart', async t => {
	const { url, root, path, hub, create } = await setup(t);
	const dir = join(root, 'note', 'img');
	await mkdir(dir);
	const initial = await fixtureImage();
	await writeFile(join(dir, 'photo.png'), initial);
	await writeFile(join(dir, 'other.png'), initial);
	const body = '![](./img/photo.png)\n\n![](img/not-created.png)\n';
	await writeFile(path, prefix + body);
	const owner = await open(url);
	await owner.next('join');
	const first = await invite(owner, 'edit');
	const editor = await open(first.url, { token: first.token });
	await editor.next('join');
	await writeFile(join(dir, 'not-created.png'), initial);
	editor.send('edit', edit(0, body.length, 0, '![](img/other.png)\n\n'));
	await editor.next('updates');
	await flush(editor);
	assert.equal(await requestImage(editor, 'img/other.png'), '');
	assert.equal(await requestImage(editor, 'img/not-created.png'), '');
	const second = await invite(owner, 'view');
	const viewer = await open(second.url, { token: second.token });
	await viewer.next('join');
	assert.equal(await requestImage(viewer, 'img/other.png'), '');
	assert.ok(await requestImage(viewer, 'img/photo.png'));
	await hub.close();
	const restarted = create();
	try {
		await restarted.resume();
		const guest = await open(restarted.network().urls[0], { token: second.token });
		await guest.next('join');
		assert.ok(await requestImage(guest, 'img/photo.png'));
		await writeFile(join(dir, 'photo.png'), await fixtureImage('#ff8800'));
		assert.equal(await requestImage(guest, 'img/photo.png'), '');
		assert.equal(await requestImage(guest, 'img/other.png'), '');
	} finally { await restarted.close(); }
});

test('a legacy invite never gains image access and removing a reference or revoking a link cuts off future requests', async t => {
	const { url, root, path, hub } = await setup(t);
	await mkdir(join(root, 'note', 'img'));
	await writeFile(join(root, 'note', 'img', 'photo.png'), await fixtureImage());
	const body = '![](img/photo.png)';
	await writeFile(path, prefix + body);
	const owner = await open(url);
	await owner.next('join');
	const old = await invite(owner, 'view');
	const link = hub.rooms.get('note').data.links[0];
	delete link.images;
	delete link.imageFiles;
	const legacy = await open(old.url, { token: old.token });
	assert.equal((await legacy.next('room')).images, false);
	assert.equal(await requestImage(legacy, 'img/photo.png'), '');
	const fresh = await invite(owner, 'comment');
	const guest = await open(fresh.url, { token: fresh.token });
	await guest.next('join');
	assert.ok(await requestImage(guest, 'img/photo.png'));
	assert.equal(await requestImage(legacy, 'img/photo.png'), '');
	owner.send('edit', { version: 0, changes: [ChangeSet.of({ from: 0, to: body.length }, body.length).toJSON()] });
	await guest.next('updates');
	assert.equal(await requestImage(guest, 'img/photo.png'), '');
	owner.send('access', { action: 'revoke', id: fresh.id });
	await guest.next('end');
	const invalid = await open(old.url, { token: fresh.token });
	assert.match((await invalid.next('end')).error, /失效|过期/u);
});

test('a link expiring during image decoding cannot receive the already prepared pixels', async t => {
	const { url, root, path, hub, articles } = await setup(t);
	await mkdir(join(root, 'note', 'img'));
	await writeFile(join(root, 'note', 'img', 'photo.png'), await fixtureImage());
	await writeFile(path, prefix + '![](img/photo.png)');
	const owner = await open(url);
	await owner.next('join');
	const invitee = await invite(owner, 'view');
	const guest = await open(invitee.url, { token: invitee.token });
	await guest.next('join');
	const link = hub.rooms.get('note').data.links[0];
	const read = articles.bodyVersion.bind(articles);
	articles.bodyVersion = async slug => {
		const result = await read(slug);
		link.expires = Date.now() - 1;
		return result;
	};
	assert.equal(await requestImage(guest, 'img/photo.png'), '');
	assert.ok(link.expires <= Date.now());
});
