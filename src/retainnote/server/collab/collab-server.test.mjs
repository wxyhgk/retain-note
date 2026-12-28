import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { request } from 'node:https';
import { appendFile, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import WebSocket from 'ws';
import * as Y from 'yjs';

import { RemoteAccess } from '../remote/remote-access.mjs';
import { BODY, BODY_FORMAT, COLLAB_PATH, LiveArticles, bodyOf } from './live-articles.mjs';

// 实时协同's server (live-articles.mjs): pages (Hocuspocus providers, as the RetainNote's page has them) sharing a
// page's document over the RetainNote's port; who fills it, who writes it back, what is kept and when it is let go.

const SLUG = 'shared-note';
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function until(check, what, within = 5000) {
	for (let waited = 0; waited < within; waited += 20) {
		if (await check()) return;
		await sleep(20);
	}
	assert.fail(`timed out waiting for ${what}`);
}

/** The page's file, as articles.snapshot gives it: changed by the test as the disk would be. */
function file(source = '---\ntitle: 共享\n---\n第一段\n') {
	const state = { source, revision: 'r1' };
	return {
		state,
		snapshot: async (slug) => {
			if (slug !== SLUG) throw new Error('no such page');
			return { source: state.source, revision: state.revision };
		},
		write(source, revision) {
			state.source = source;
			state.revision = revision;
		},
	};
}

/** The blog's watcher, told by hand. */
function watcher() {
	const listeners = new Set();
	return {
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		tell(changes) {
			for (const listener of listeners) listener(changes);
		},
	};
}

let folder;
let servers = [];
let pages = [];

beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), 'retainnote-collab-'));
});

afterEach(async () => {
	for (const page of pages) page.destroy();
	pages = [];
	// The last page gone, its document is kept a moment after (the store on unload).
	await sleep(150);
	for (const { http, live } of servers) {
		await live.close();
		http.closeAllConnections?.();
		await new Promise((done) => http.close(done));
	}
	servers = [];
	await rm(folder, { recursive: true, force: true, maxRetries: 5 });
});

/** The RetainNote's server as far as the collaboration goes: its port, the upgrade taken by LiveArticles. */
async function start(disk, options = {}) {
	const live = new LiveArticles({ folder: join(folder, '.retainnote-cache', 'collab'), snapshot: disk.snapshot, debounce: 30, maxDebounce: 200, timeout: 1000, host: 'the-mac', log: () => {}, ...options });
	const http = createServer((_request, response) => response.end());
	http.on('upgrade', (request, socket, head) => {
		if (!live.upgrade(request, socket, head)) socket.destroy();
	});
	await new Promise((done) => http.listen(0, '127.0.0.1', done));
	const server = { http, live, port: http.address().port };
	servers.push(server);
	return server;
}

/** A page joining the document: what the server tells it gathered (`told`), its body's fragment. */
function page(server, { client = `page-${Math.random().toString(36).slice(2, 10)}`, epoch = null, format = BODY_FORMAT } = {}) {
	const told = [];
	const socket = new HocuspocusProviderWebsocket({ url: `ws://127.0.0.1:${server.port}${COLLAB_PATH}`, parameters: { client }, WebSocketPolyfill: WebSocket });
	const provider = new HocuspocusProvider({
		websocketProvider: socket,
		name: `article:${SLUG}`,
		token: () => JSON.stringify({ format, ...(epoch ? { epoch } : {}) }),
		broadcast: false,
	});
	const failed = [];
	provider.on('stateless', ({ payload }) => told.push(JSON.parse(payload)));
	provider.on('authenticationFailed', ({ reason }) => failed.push(reason));
	const fragment = provider.document.getXmlFragment(BODY);
	const one = {
		client,
		provider,
		told,
		failed,
		fragment,
		said: (kind) => told.filter((message) => message.t === kind),
		text: () => fragment.toArray().map((paragraph) => paragraph.toArray().map((text) => text.toString()).join('')).join('\n'),
		/** Fills the body as the page's editor would, from the file's paragraphs. */
		seed(revision, lines) {
			provider.document.transact(() => {
				for (const line of lines) {
					const paragraph = new Y.XmlElement('paragraph');
					paragraph.insert(0, [new Y.XmlText(line)]);
					fragment.push([paragraph]);
				}
			});
			provider.sendStateless(JSON.stringify({ t: 'seeded', revision }));
		},
		type(text) {
			fragment.get(0).get(0).insert(0, text);
		},
		destroy() {
			provider.destroy();
			socket.destroy();
		},
	};
	pages.push(one);
	return one;
}

const synced = (one) => until(() => one.provider.isSynced, 'synced');

test('two pages share one document: the first fills it from the file, the other sees it, and each sees what the other types', async () => {
	const disk = file();
	const server = await start(disk);
	const mac = page(server);
	await until(() => mac.said('seed').length, 'the seed asked');
	await synced(mac);
	mac.seed('r1', ['第一段']);
	await until(() => mac.said('ready').length, 'ready');
	const ipad = page(server);
	await until(() => ipad.said('ready').length && ipad.provider.isSynced, 'the second page ready');
	assert.equal(ipad.said('seed').length, 0);
	await until(() => ipad.text() === '第一段', 'the seeded text on the other page');
	ipad.type('平板');
	await until(() => mac.text() === '平板第一段', 'the other page’s typing');
	mac.type('Mac');
	await until(() => ipad.text() === 'Mac平板第一段', 'and back');
	// The two named as the server knows them: neither from another device here.
	assert.deepEqual(ipad.said('hello')[0], { t: 'hello', device: null, host: null });
});

test('a page of another site, or one asking by another name for this machine, is refused before any document', async () => {
	const server = await start(file());
	const refused = (headers) =>
		new Promise((resolve) => {
			const socket = new WebSocket(`ws://127.0.0.1:${server.port}${COLLAB_PATH}`, { headers });
			socket.on('unexpected-response', (_request, response) => resolve(response.statusCode));
			socket.on('open', () => {
				socket.close();
				resolve('open');
			});
			socket.on('error', () => resolve('error'));
		});
	assert.equal(await refused({ Origin: 'https://evil.example' }), 403);
	assert.equal(await refused({ Origin: `http://127.0.0.1:${server.port}`, 'Sec-Fetch-Site': 'cross-site' }), 403);
	// DNS rebinding: a name pointed at this machine, its Origin its own.
	assert.equal(await refused({ Host: `evil.example:${server.port}`, Origin: `http://evil.example:${server.port}` }), 403);
	// The RetainNote's own page (its Origin is this server) and programs here (no Origin) are let in.
	assert.equal(await refused({ Origin: `http://127.0.0.1:${server.port}` }), 'open');
	assert.equal(await refused({}), 'open');
	// Not the collaboration's path: left to the server's other listeners.
	assert.equal(server.live.upgrade({ url: '/other', headers: {}, socket: {} }, null, null), false);
});

test('two pages joining at once: only one is asked to fill the document', async () => {
	const server = await start(file());
	const one = page(server);
	const two = page(server);
	await until(() => one.said('seed').length + two.said('seed').length === 1 && one.provider.isSynced && two.provider.isSynced, 'one seed asked');
	await sleep(100);
	const [seeder, other] = one.said('seed').length ? [one, two] : [two, one];
	assert.equal(other.said('seed').length, 0);
	assert.equal(other.said('ready').length, 0);
	seeder.seed('r1', ['第一段']);
	await until(() => other.said('ready').length, 'the other told it is ready');
	await until(() => other.text() === '第一段', 'the text there, once');
	assert.equal(seeder.said('seed').length + other.said('seed').length, 1);
});

test('the seeder gone before it filled the document: the next page is asked', async () => {
	const server = await start(file());
	const one = page(server);
	await until(() => one.said('seed').length, 'the first asked');
	const two = page(server);
	await synced(two);
	one.destroy();
	await until(() => two.said('seed').length, 'the second asked');
});

test('the scribe gone, another page becomes it, and is told to write what was not written', async () => {
	const server = await start(file());
	const mac = page(server);
	await until(() => mac.said('seed').length, 'seed');
	await synced(mac);
	mac.seed('r1', ['第一段']);
	await until(() => mac.said('scribe').some((message) => message.you), 'the seeder is the scribe');
	const ipad = page(server);
	await until(() => ipad.said('ready').length, 'ready');
	assert.equal(ipad.said('scribe').length, 0);
	// Asked to write a while after the edits stop.
	ipad.type('改');
	await until(() => mac.said('store').length, 'the scribe told to write');
	ipad.type('再');
	mac.destroy();
	await until(() => ipad.said('scribe').some((message) => message.you), 'the other page is the scribe now');
	await until(() => ipad.said('store').length, 'and writes what was not written');
	// The author uses another page: it becomes the scribe.
	const third = page(server);
	await until(() => third.said('ready').length, 'ready');
	third.provider.sendStateless(JSON.stringify({ t: 'active' }));
	await until(() => third.said('scribe').some((message) => message.you), 'the page in use is the scribe');
	await until(() => ipad.said('scribe').some((message) => message.you === false), 'the one before told');
	assert.deepEqual((await server.live.members(SLUG)).map((member) => member.scribe).sort(), [false, true]);
});

test('unflushed CRDT increments recover from the append log when a server starts again', async () => {
	const disk = file();
	const first = await start(disk, { debounce: 60_000, maxDebounce: 60_000 });
	const mac = page(first);
	await until(() => mac.said('seed').length, 'seed');
	await synced(mac);
	mac.seed('r1', ['第一段']);
	await until(() => mac.said('ready').length, 'ready');
	const kept = join(folder, '.retainnote-cache', 'collab');
	const updatesPath = join(kept, `${SLUG}.updates`);
	// The seed's base snapshot exists before any later increment.
	const meta = JSON.parse(await readFile(join(kept, `${SLUG}.json`), 'utf8'));
	assert.equal(meta.revision, 'r1');
	assert.equal(meta.body, '第一段\n');
	assert.ok((await stat(join(kept, `${SLUG}.yjs`))).size > 0);
	assert.equal(await readFile(join(folder, '.retainnote-cache', '.gitignore'), 'utf8'), '*\n');
	mac.type('没写回的');
	await until(async () => (await stat(updatesPath).catch(() => ({ size: 0 }))).size > 0, 'the increment appended');
	// A crash can leave only the start of the last frame; recovery keeps complete preceding updates.
	const validBytes = (await stat(updatesPath)).size;
	await appendFile(updatesPath, Buffer.from([0, 0]));
	// The next instance has no memory of the first. It rebuilds the document from the full snapshot and the update log.
	const second = await start(disk);
	const back = page(second, { epoch: meta.epoch });
	await until(() => back.said('ready').length && back.provider.isSynced, 'ready from what was kept');
	assert.equal(back.said('seed').length, 0);
	assert.equal(back.said('ready')[0].epoch, meta.epoch);
	await until(() => back.text() === '没写回的第一段', 'the text kept');
	assert.equal((await stat(updatesPath)).size, validBytes, 'recovery drops the incomplete trailing frame');
	back.type('恢复后继续');
	await until(async () => (await stat(updatesPath)).size === 0, 'the next snapshot compacts the replayed log');
});

test('what was kept for a file changed since is let go: seeded again from the file, another epoch; a page holding the old one is refused', async () => {
	const disk = file();
	const first = await start(disk);
	const mac = page(first);
	await until(() => mac.said('seed').length, 'seed');
	await synced(mac);
	mac.seed('r1', ['第一段']);
	await until(() => mac.said('ready').length, 'ready');
	const { epoch } = mac.said('ready')[0];
	mac.destroy();
	// The last page gone, the first server keeps the document as it lets it go (the store on unload): done before the
	// file is changed and another server opens it, or what it keeps comes after that one let the old go (a fixed wait was
	// too short for a busy machine, the whole suite at once).
	await until(() => first.live.hocuspocus.getDocumentsCount() === 0, 'the first server letting the document go');
	await first.live.drainWrites();
	// An AI changed the file meanwhile.
	disk.write('---\ntitle: 共享\n---\nAI 改的\n', 'r2');
	const second = await start(disk);
	const old = page(second, { epoch });
	await until(() => old.failed.length, 'the old epoch refused');
	assert.deepEqual(old.failed, ['stale']);
	const fresh = page(second);
	await until(() => fresh.said('seed').length, 'seeded anew');
	assert.notEqual(fresh.said('seed')[0].epoch, epoch);
	const kept = join(folder, '.retainnote-cache', 'collab');
	await assert.rejects(stat(join(kept, `${SLUG}.json`)));
});

test('a window left open since before a toggle’s title was a line is not let in: its editor would delete the titles', async () => {
	const server = await start(file());
	const old = page(server, { format: null });
	await until(() => old.failed.length, 'refused');
	assert.deepEqual(old.failed, ['stale']);
	const now = page(server);
	await until(() => now.said('seed').length, 'let in');
});

test('the scribe’s own write is not a change from outside; a write by anything else is (and, not open, lets go what was kept)', async () => {
	const disk = file();
	const changes = watcher();
	const server = await start(disk, { watcher: changes });
	const outside = [];
	server.live.onOutside((change) => outside.push(change));
	const mac = page(server);
	await until(() => mac.said('seed').length, 'seed');
	await synced(mac);
	mac.seed('r1', ['第一段']);
	await until(() => mac.said('ready').length, 'ready');
	mac.type('写回');
	// The scribe writes the page (PUT … x-retainnote-collab): the route tells written(); then the watcher sees the file.
	const source = '---\ntitle: 共享\n---\n写回第一段\n';
	disk.write(source, 'r2');
	await server.live.written(SLUG, 'r2', source);
	changes.tell([{ slug: SLUG, paths: ['index.md'] }]);
	await sleep(100);
	assert.deepEqual(outside, []);
	const meta = JSON.parse(await readFile(join(folder, '.retainnote-cache', 'collab', `${SLUG}.json`), 'utf8'));
	assert.equal(meta.revision, 'r2');
	assert.equal(meta.body, bodyOf(source));
	// The terminal writes it: from outside.
	disk.write('---\ntitle: 共享\n---\n终端改的\n', 'r3');
	changes.tell([{ slug: SLUG, paths: ['index.md'] }]);
	await until(() => outside.length === 1, 'told from outside');
	assert.deepEqual(outside[0], { slug: SLUG, revision: 'r3' });
	// Nobody merged it before the page left: what was kept stands on the revision before, and is let go as it is opened.
	mac.destroy();
	await server.live.drainWrites();
	await sleep(100);
	const again = page(server);
	await until(() => again.said('seed').length, 'seeded anew from the file');
	await until(async () => !(await stat(join(folder, '.retainnote-cache', 'collab', `${SLUG}.json`)).catch(() => null)), 'what was kept let go');
});

test('the disk is followed only while a document is open', async () => {
	const changes = watcher();
	let listening = 0;
	const counted = { subscribe: (listener) => { listening += 1; const stop = changes.subscribe(listener); return () => { listening -= 1; stop(); }; } };
	const server = await start(file(), { watcher: counted });
	assert.equal(listening, 0);
	const mac = page(server);
	await until(() => mac.said('seed').length, 'seed');
	assert.equal(listening, 1);
	mac.destroy();
	await until(() => listening === 0, 'let go once nothing is open');
});

test('a page through 其他设备访问 is named by its device; this machine is named to it', async () => {
	const server = await start(file());
	const told = await new Promise((resolve, reject) => {
		const socket = new WebSocket(`ws://127.0.0.1:${server.port}${COLLAB_PATH}?client=ipad-page-1`, { headers: { 'x-retainnote-remote': '1', 'x-retainnote-device': encodeURIComponent('我的 iPad') } });
		socket.on('error', reject);
		socket.on('open', () => {
			socket.close();
			resolve(true);
		});
	});
	assert.equal(told, true);
	const ipadSocket = new HocuspocusProviderWebsocket({ url: `ws://127.0.0.1:${server.port}${COLLAB_PATH}`, parameters: { client: 'ipad-page-2' }, WebSocketPolyfill: class extends WebSocket {
		constructor(url, protocols) {
			super(url, protocols, { headers: { 'x-retainnote-remote': '1', 'x-retainnote-device': encodeURIComponent('我的 iPad') } });
		}
	} });
	const ipad = new HocuspocusProvider({ websocketProvider: ipadSocket, name: `article:${SLUG}`, token: () => JSON.stringify({ format: BODY_FORMAT }), broadcast: false });
	const said = [];
	ipad.on('stateless', ({ payload }) => said.push(JSON.parse(payload)));
	pages.push({ destroy: () => { ipad.destroy(); ipadSocket.destroy(); } });
	await until(() => said.some((message) => message.t === 'hello'), 'hello');
	assert.deepEqual(said.find((message) => message.t === 'hello'), { t: 'hello', device: '我的 iPad', host: 'the-mac' });
	await until(async () => (await server.live.members(SLUG)).some((member) => member.device === '我的 iPad'), 'listed by its name');
});

test('another device paired by 其他设备访问 comes through its door to the document, named by its pairing name', async (t) => {
	const server = await start(file());
	const remote = new RemoteAccess({ settingsFile: join(folder, 'settings.json'), folder: join(folder, 'remote'), target: () => server.port, port: 0, listenHost: '127.0.0.1' });
	t.after(() => remote.stop());
	await remote.setEnabled(true);
	const { code } = await remote.pairingCode();
	const key = await pairByHttps(remote.server.address().port, code);
	const door = `wss://127.0.0.1:${remote.server.address().port}${COLLAB_PATH}`;
	const through = class extends WebSocket {
		constructor(url, protocols) {
			super(url, protocols, { rejectUnauthorized: false, headers: { Cookie: `retainnote_device=${key}`, Origin: `https://192.168.1.5:${remote.server.address().port}` } });
		}
	};
	const socket = new HocuspocusProviderWebsocket({ url: door, parameters: { client: 'ipad-page-3' }, WebSocketPolyfill: through });
	const ipad = new HocuspocusProvider({ websocketProvider: socket, name: `article:${SLUG}`, token: () => JSON.stringify({ format: BODY_FORMAT }), broadcast: false });
	pages.push({ destroy: () => { ipad.destroy(); socket.destroy(); } });
	const said = [];
	ipad.on('stateless', ({ payload }) => said.push(JSON.parse(payload)));
	await until(() => said.some((message) => message.t === 'hello'), 'hello through the door');
	assert.deepEqual(said.find((message) => message.t === 'hello'), { t: 'hello', device: '我的 iPad', host: 'the-mac' });
	// Not paired: refused at the door.
	const refused = await new Promise((resolve) => {
		const stranger = new WebSocket(door, { rejectUnauthorized: false });
		stranger.on('unexpected-response', (_request, response) => resolve(response.statusCode));
		stranger.on('error', () => resolve('error'));
	});
	assert.ok(refused === 401 || refused === 'error');
});

/** Paired at the door (its certificate its own: not checked here, as remote-access.test.mjs); the device's key. */
function pairByHttps(port, code) {
	return new Promise((resolve, reject) => {
		const asked = request({ host: '127.0.0.1', port, method: 'POST', path: '/pair', headers: { 'Content-Type': 'application/json' }, rejectUnauthorized: false }, (response) => {
			let text = '';
			response.on('data', (chunk) => (text += chunk));
			response.on('end', () => resolve(JSON.parse(text).key));
		});
		asked.on('error', reject);
		asked.end(JSON.stringify({ code, name: '我的 iPad' }));
	});
}
