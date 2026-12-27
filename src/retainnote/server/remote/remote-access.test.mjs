import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { connect as tlsConnect } from 'node:tls';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';

import { AgentSessions } from '@blog/agents/agent-sessions.mjs';
import { ChatStore } from '@blog/agents/chat-store.mjs';
import { RetainNoteApi } from '../api.mjs';
import { BlogWatcher } from '../articles/blog-watcher.mjs';
import { atomicWriteText } from '../files/atomic-write.mjs';
import { eventRoutes } from '../routes/events.mjs';
import { conversationRoutes } from '../routes/conversations.mjs';
import { reachableAddresses, RemoteAccess } from './remote-access.mjs';

/** The RetainNote stand-in: says what it was asked (its headers), and answers a WebSocket's opening by echoing. */
async function retainnoteStandIn(t) {
	const server = createServer((request, response) => {
		if (request.url === '/big.js') {
			const code = 'export const x = 1;\n'.repeat(5000);
			response.writeHead(200, { 'Content-Type': 'text/javascript', 'Content-Length': Buffer.byteLength(code), ETag: '"abc"' });
			return response.end(code);
		}
		if (request.url === '/stream') {
			// Sent as it comes (no length), as the AI's answers are.
			response.writeHead(200, { 'Content-Type': 'text/plain' });
			response.write('x'.repeat(4000));
			return setTimeout(() => response.end('end'), 50);
		}
		if (request.url === '/go') {
			response.writeHead(302, { Location: `http://localhost:${server.address().port}/retainnote` });
			return response.end();
		}
		response.writeHead(200, { 'Content-Type': 'application/json' });
		response.end(JSON.stringify({ url: request.url, headers: request.headers }));
	});
	server.on('upgrade', (request, socket, head) => {
		socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nX-Seen-Host: ${request.headers.host}\r\n\r\n`);
		// What came with the opening (after its headers), and what comes after: back.
		if (head.length) socket.write(head);
		socket.on('data', (data) => socket.write(data));
	});
	// On ::1 only, as the RetainNote's own server is on macOS (`localhost`): the door must find it there.
	await new Promise((done) => server.listen(0, '::1', done));
	t.after(() => {
		server.closeAllConnections();
		server.close();
	});
	return server.address().port;
}

async function fixture(t, start = retainnoteStandIn) {
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-remote-'));
	// Never failing (something of the test's may still be writing there; node:test skips the cleanups after one
	// that throws, and what they close would keep the file's process going).
	t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch((error) => console.warn(`[test] ${error.message}`)));
	const retainnote = await start(t, folder);
	const remote = new RemoteAccess({ settingsFile: join(folder, 'settings.json'), folder: join(folder, 'remote'), target: () => retainnote, port: 0, listenHost: '127.0.0.1' });
	t.after(() => remote.stop());
	return { remote, retainnote };
}

/** A request to the door, its answer's bytes as they came. */
function askRaw(remote, { path, headers }) {
	return new Promise((done, failed) => {
		const request = httpsRequest({ host: '127.0.0.1', port: remote.server.address().port, path, headers, rejectUnauthorized: false }, (response) => {
			const chunks = [];
			response.on('data', (chunk) => chunks.push(chunk));
			response.on('end', () => done({ headers: response.headers, body: Buffer.concat(chunks) }));
		});
		request.on('error', failed);
		request.end();
	});
}

/** A request to the door (its certificate its own: not checked here, the app checks it by its fingerprint). */
function ask(remote, { method = 'GET', path = '/', headers = {}, body } = {}) {
	return new Promise((done, failed) => {
		const request = httpsRequest({ host: '127.0.0.1', port: remote.server.address().port, method, path, headers, rejectUnauthorized: false }, (response) => {
			let text = '';
			response.on('data', (chunk) => (text += chunk));
			response.on('end', () => done({ status: response.statusCode, headers: response.headers, text }));
		});
		request.on('error', failed);
		request.end(body);
	});
}

const pair = (remote, code) => ask(remote, { method: 'POST', path: '/pair', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, name: '我的 iPad' }) });

async function follow(t, remote, path, headers) {
	const response = await new Promise((resolve, reject) => {
		const request = httpsRequest({
			host: '127.0.0.1', port: remote.server.address().port, rejectUnauthorized: false, path, headers, signal: t.signal,
		}, resolve);
		request.on('error', reject);
		request.end();
	});
	t.after(() => response.destroy());
	assert.equal(response.statusCode, 200);
	const lines = createInterface({ input: response })[Symbol.asyncIterator]();
	return {
		close: () => response.destroy(),
		async next(matches) {
			let name = '';
			let id = '';
			for (let next = await lines.next(); !next.done; next = await lines.next()) {
				const line = next.value;
				if (line.startsWith('event: ')) name = line.slice(7);
				if (line.startsWith('id: ')) id = line.slice(4);
				if (line.startsWith('data: ')) {
					const data = JSON.parse(line.slice(6));
					if (matches(data, name, id)) return data;
					name = '';
					id = '';
				}
			}
			assert.fail('Event stream ended before the expected event');
		},
	};
}

test('paired devices share a conversation and catch up after reconnecting', { timeout: 15_000 }, async (t) => {
	let room;
	const { remote } = await fixture(t, async (t, folder) => {
		const conversations = new AgentSessions({ binFolder: folder, store: new ChatStore(join(folder, 'chats')) });
		const members = [{ id: 'pi', name: 'pi' }, { id: 'codex', name: 'Codex' }];
		room = await conversations.startGroupHost({ agent: members[0], cwd: folder, members, maxRounds: 1 });
		const api = new RetainNoteApi();
		const emptySource = { subscribe: () => () => {} };
		// The AI side's events among /events (ai/assemble.mjs's `events`): here only the conversation list's.
		const aiEvents = { subscribe: (listener) => conversations.subscribeList(() => listener({}, 'conversation-list')) };
		eventRoutes(api, { blogRoot: folder, articles: { list: async () => [] }, appChanges: emptySource, watcher: emptySource, aiEvents });
		conversationRoutes(api, {
			conversations, blogRoot: folder, panel: {},
			agentSettings: { config: async () => ({ listed: members }) },
			groupChats: {
				close() {},
				async say(id, text) {
					const session = await conversations.find(id);
					const suffix = session.items.length;
					session.addItem({ kind: 'user', id: `u-${suffix}`, text });
					session.addItem({ kind: 'message', id: `m-${suffix}`, text: `Reply to ${text}`, speaker: members[0] });
					await conversations.saveNow(session);
					return { running: Promise.resolve() };
				},
			},
		});
		const server = createServer((request, response) => void api.handle(request, response));
		await new Promise((done) => server.listen(0, '::1', done));
		t.after(() => {
			server.closeAllConnections();
			server.close();
			conversations.closeAll();
		});
		return server.address().port;
	});
	await remote.setEnabled(true);
	const device = async () => {
		const { code } = await remote.pairingCode();
		const { key } = JSON.parse((await pair(remote, code)).text);
		return { Cookie: `retainnote_device=${key}` };
	};
	const a = await device();
	const b = await device();
	const root = '/api/retainnote';
	const chat = `${root}/conversations/${room.id}`;
	const list = await follow(t, remote, `${root}/events`, b);
	const listChanged = (_data, name) => name === 'conversation-list';
	await list.next(listChanged);
	const aFeed = await follow(t, remote, `${chat}/events`, a);
	const bFeed = await follow(t, remote, `${chat}/events`, b);
	const all = (event) => event.type === 'all';
	assert.deepEqual((await aFeed.next(all)).items, []);
	assert.deepEqual((await bFeed.next(all)).items, []);

	const prompt = async (headers, text) => assert.equal((await ask(remote, {
		method: 'POST', path: `${chat}/prompt`, headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ text }),
	})).status, 202);
	const reply = (event) => event.type === 'item' && event.item.kind === 'message';
	await prompt(a, 'first');
	await list.next(listChanged);
	const listed = await ask(remote, { path: `${root}/conversations`, headers: b });
	assert.equal(JSON.parse(listed.text).conversations[0].id, room.id);
	assert.deepEqual(await aFeed.next(reply), await bFeed.next(reply));

	list.close();
	bFeed.close();
	await prompt(a, 'while disconnected');
	const renamed = await ask(remote, {
		method: 'POST', path: `${chat}/title`, headers: { ...a, 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Shared discussion' }),
	});
	assert.equal(renamed.status, 200);
	const reconnectedList = await follow(t, remote, `${root}/events`, b);
	await reconnectedList.next(listChanged);
	const reconnected = await follow(t, remote, `${chat}/events`, b);
	const snapshot = await reconnected.next(all);
	assert.equal(snapshot.session.title, 'Shared discussion');
	assert.deepEqual(snapshot.items.map(({ text }) => text), ['first', 'Reply to first', 'while disconnected', 'Reply to while disconnected']);
	await prompt(b, 'from the other device');
	assert.equal((await aFeed.next((event) => reply(event) && event.item.text.endsWith('other device'))).item.text, 'Reply to from the other device');
	const deleted = await ask(remote, {
		method: 'POST', path: `${chat}/delete`, headers: { ...a, 'Content-Type': 'application/json' }, body: '{}',
	});
	assert.equal(deleted.status, 200, deleted.text);
	await reconnectedList.next(listChanged);
	assert.deepEqual(JSON.parse((await ask(remote, { path: `${root}/conversations`, headers: b })).text).conversations, []);
});

test('the paired device stream replays missed article changes and resets an expired cursor', { timeout: 15_000 }, async (t) => {
	let blogRoot;
	const { remote } = await fixture(t, async (t, folder) => {
		blogRoot = join(folder, 'blog');
		await mkdir(join(blogRoot, 'note'), { recursive: true });
		await writeFile(join(blogRoot, 'note', 'index.md'), 'Before');
		const api = new RetainNoteApi();
		const watcher = new BlogWatcher(blogRoot);
		const stop = watcher.subscribe(() => {}); // The text index keeps watching when every device disconnects.
		eventRoutes(api, { blogRoot, articles: { list: async () => [] }, watcher, appChanges: { subscribe: () => () => {} } });
		const server = createServer((request, response) => void api.handle(request, response));
		await new Promise((done) => server.listen(0, '::1', done));
		t.after(() => {
			stop();
			server.closeAllConnections();
			server.close();
		});
		return server.address().port;
	});
	await remote.setEnabled(true);
	const { code } = await remote.pairingCode();
	const { key } = JSON.parse((await pair(remote, code)).text);
	const headers = { Cookie: `retainnote_device=${key}` };
	const path = '/api/retainnote/events';
	const device = await follow(t, remote, path, headers);
	let cursor;
	await device.next((_data, name, id) => {
		if (name !== 'disk-cursor') return false;
		cursor = id;
		return true;
	});
	assert.ok(cursor);
	device.close();

	const otherDevice = await follow(t, remote, path, headers);
	await atomicWriteText(join(blogRoot, 'note', 'index.md'), 'After');
	const changedNote = (event) => Array.isArray(event) && event.some(({ slug, paths }) => slug === 'note' && paths.includes('index.md'));
	const live = await otherDevice.next(changedNote);
	otherDevice.close();

	const reconnected = await follow(t, remote, path, { ...headers, 'Last-Event-ID': cursor });
	assert.deepEqual(await reconnected.next(changedNote), live);
	reconnected.close();
	const expired = await follow(t, remote, path, { ...headers, 'Last-Event-ID': 'previous-server:20' });
	await expired.next((_data, name, id) => name === 'disk-reset' && Boolean(id) && id !== cursor);
	expired.close();
});

test('off until turned on; on, it shows where it is, and its certificate’s fingerprint', async (t) => {
	const { remote } = await fixture(t);
	assert.equal((await remote.shown()).running, false);
	await assert.rejects(remote.pairingCode(), /先打开/u);
	const on = await remote.setEnabled(true);
	assert.equal(on.enabled, true);
	assert.equal(on.running, true);
	assert.match(on.fingerprint, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/u);
	const off = await remote.setEnabled(false);
	assert.equal(off.running, false);
	assert.equal(remote.server, null);
});

test('a device not paired is let in to nothing; paired by the code shown, once, it is', async (t) => {
	const { remote } = await fixture(t);
	await remote.setEnabled(true);
	assert.equal((await ask(remote, { path: '/retainnote' })).status, 401);
	const { code, pairing } = await remote.pairingCode();
	const told = JSON.parse(pairing);
	assert.equal(told.code, code);
	assert.equal(told.port, remote.server.address().port);
	assert.equal(told.fp, (await remote.shown()).fingerprint);

	assert.equal((await pair(remote, 'WRONGWRO')).status, 403);
	const paired = await pair(remote, code.toLowerCase());
	assert.equal(paired.status, 200);
	const { key } = JSON.parse(paired.text);
	assert.match(paired.headers['set-cookie'][0], /^retainnote_device=[\w-]+; Path=\/; Max-Age=\d+; HttpOnly; Secure; SameSite=Strict$/u);
	// The code is gone once used.
	assert.equal((await pair(remote, code)).status, 403);
	const devices = (await remote.shown()).devices;
	assert.deepEqual(devices.map((device) => [device.name, device.kind]), [['我的 iPad', 'app']]);
	assert.equal(Object.hasOwn(devices[0], 'keyHash'), false);

	// Its key, as a cookie: what it asks is the RetainNote's to answer, as asked by the RetainNote's own page, from another device.
	const answer = await ask(remote, { path: '/api/retainnote/articles?x=1', headers: { Cookie: `theme=dark; retainnote_device=${key}`, Origin: 'https://192.168.1.5:4343' } });
	assert.equal(answer.status, 200);
	const seen = JSON.parse(answer.text);
	assert.equal(seen.url, '/api/retainnote/articles?x=1');
	assert.match(seen.headers.host, /^localhost:\d+$/u);
	assert.equal(seen.headers.origin, `http://${seen.headers.host}`);
	assert.equal(seen.headers['x-retainnote-remote'], '1');
	// Which device, by its name as paired (who changed a page, said on the others); one it says itself is not taken.
	assert.equal(decodeURIComponent(seen.headers['x-retainnote-device']), '我的 iPad');
	const claimed = JSON.parse((await ask(remote, { path: '/api/retainnote/articles', headers: { Cookie: `retainnote_device=${key}`, 'x-retainnote-device': 'someone' } })).text);
	assert.equal(decodeURIComponent(claimed.headers['x-retainnote-device']), '我的 iPad');
	assert.equal(seen.headers.cookie, 'theme=dark');
	// Where the RetainNote sends itself (its own address in full): this door's.
	const moved = await ask(remote, { path: '/go', headers: { Cookie: `retainnote_device=${key}`, Host: 'mac.tail.ts.net:4343' } });
	assert.equal(moved.headers.location, 'https://mac.tail.ts.net:4343/retainnote');

	// Removed: out.
	await remote.removeDevice(devices[0].id);
	assert.equal((await ask(remote, { path: '/retainnote', headers: { Cookie: `retainnote_device=${key}` } })).status, 401);
});

test('a browser not paired is shown a page to type the code into; paired, it is a browser among the devices', async (t) => {
	const { remote } = await fixture(t);
	await remote.setEnabled(true);
	const page = await ask(remote, { path: '/retainnote?article=a', headers: { Accept: 'text/html,application/xhtml+xml' } });
	assert.equal(page.status, 401);
	assert.match(page.headers['content-type'], /^text\/html/u);
	assert.match(page.text, /<input id="code"/u);
	// Its script by its nonce only; no other site frames it.
	const nonce = /<script nonce="([^"]+)">/u.exec(page.text)?.[1];
	assert.ok(nonce);
	assert.ok(page.headers['content-security-policy'].includes(`script-src 'nonce-${nonce}'`));
	assert.match(page.headers['content-security-policy'], /frame-ancestors 'none'/u);
	// What is not a page (a script, a call): refused, no page.
	const call = await ask(remote, { path: '/api/retainnote/articles', headers: { Accept: '*/*' } });
	assert.equal(call.status, 401);
	assert.match(JSON.parse(call.text).error, /还没有配对/u);

	const { code } = await remote.pairingCode();
	const paired = await ask(remote, { method: 'POST', path: '/pair', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, name: 'Chrome（Windows）', kind: 'browser' }) });
	assert.equal(paired.status, 200);
	assert.deepEqual((await remote.shown()).devices.map((device) => [device.name, device.kind]), [['Chrome（Windows）', 'browser']]);
});

test('what the RetainNote sends goes on compressed, as the device takes it; what streams goes as it comes', async (t) => {
	const { remote } = await fixture(t);
	await remote.setEnabled(true);
	const { code } = await remote.pairingCode();
	const { key } = JSON.parse((await pair(remote, code)).text);
	const cookie = `retainnote_device=${key}`;
	const code5000 = 'export const x = 1;\n'.repeat(5000);

	const br = await askRaw(remote, { path: '/big.js', headers: { Cookie: cookie, 'Accept-Encoding': 'gzip, deflate, br' } });
	assert.equal(br.headers['content-encoding'], 'br');
	assert.equal(br.headers.vary, 'Accept-Encoding');
	assert.equal(br.headers.etag, 'W/"abc"');
	assert.equal(br.headers['content-length'], undefined);
	assert.ok(br.body.length < code5000.length / 10);
	assert.equal(brotliDecompressSync(br.body).toString(), code5000);
	const gzip = await askRaw(remote, { path: '/big.js', headers: { Cookie: cookie, 'Accept-Encoding': 'gzip' } });
	assert.equal(gzip.headers['content-encoding'], 'gzip');
	assert.equal(gunzipSync(gzip.body).toString(), code5000);
	const plain = await askRaw(remote, { path: '/big.js', headers: { Cookie: cookie } });
	assert.equal(plain.headers['content-encoding'], undefined);
	assert.equal(plain.body.toString(), code5000);

	const streamed = await askRaw(remote, { path: '/stream', headers: { Cookie: cookie, 'Accept-Encoding': 'br' } });
	assert.equal(streamed.headers['content-encoding'], undefined);
	assert.equal(streamed.body.toString(), `${'x'.repeat(4000)}end`);
});

test('a code tried too often is gone; one waited too long for is no good', async (t) => {
	const { remote } = await fixture(t);
	await remote.setEnabled(true);
	const { code } = await remote.pairingCode();
	for (let attempt = 0; attempt < 10; attempt += 1) await pair(remote, 'AAAAAAAA');
	assert.equal((await pair(remote, code)).status, 403);
	const again = await remote.pairingCode();
	remote.code.expires = Date.now() - 1;
	assert.match((await pair(remote, again.code)).text, /过期/u);
});

test('a WebSocket (the terminal, Vite’s) of a device paired is let through to the RetainNote; of one not, refused', async (t) => {
	const { remote } = await fixture(t);
	await remote.setEnabled(true);
	const { code } = await remote.pairingCode();
	const { key } = JSON.parse((await pair(remote, code)).text);
	const open = (cookie) =>
		new Promise((done, failed) => {
			const socket = tlsConnect({ host: '127.0.0.1', port: remote.server.address().port, rejectUnauthorized: false }, () => {
				socket.write(`GET /ws HTTP/1.1\r\nHost: 192.168.1.5:4343\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n${cookie ? `Cookie: retainnote_device=${cookie}\r\n` : ''}\r\nhello`);
			});
			let said = '';
			socket.on('data', (data) => {
				said += data;
				if (said.includes('hello') || said.includes('401')) {
					socket.destroy();
					done(said);
				}
			});
			socket.on('error', failed);
		});
	const through = await open(key);
	assert.match(through, /^HTTP\/1\.1 101/u);
	assert.match(through, /X-Seen-Host: localhost:\d+/u);
	assert.match(through, /hello$/u);
	assert.match(await open(null), /^HTTP\/1\.1 401/u);
});

test('the addresses another device may come by: the Wi-Fi’s and Tailscale’s, not this machine’s own', () => {
	const found = reachableAddresses({
		lo0: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
		en0: [{ address: '192.168.1.5', family: 'IPv4', internal: false }, { address: 'fe80::1', family: 'IPv6', internal: false }],
		utun4: [{ address: '100.101.102.103', family: 'IPv4', internal: false }],
		utun2: [{ address: '10.8.0.2', family: 'IPv4', internal: false }],
	}, 'darwin');
	assert.deepEqual(found, [{ kind: 'lan', host: '192.168.1.5' }, { kind: 'tailscale', host: '100.101.102.103' }]);
});

test('on Linux: the wire’s and the Wi-Fi’s by any of their names, not a container’s nor a VPN’s', () => {
	const at = (address) => [{ address, family: 'IPv4', internal: false }];
	const lan = ['eth0', 'ens5', 'ens5f0np0', 'enp3s0', 'enp0s31f6', 'enP4p65s0', 'eno1', 'end0', 'enx001122aabbcc', 'wlan0', 'wlp2s0', 'wlo1', 'wlx001122aabbcc'];
	for (const name of lan) assert.deepEqual(reachableAddresses({ [name]: at('192.168.1.5') }, 'linux'), [{ kind: 'lan', host: '192.168.1.5' }], name);
	for (const name of ['docker0', 'br-0123456789ab', 'veth1a2b3c4', 'virbr0', 'tun0', 'utun4', 'wg0', 'tailscale0']) assert.deepEqual(reachableAddresses({ [name]: at('172.17.0.1') }, 'linux'), [], name);
	assert.deepEqual(reachableAddresses({
		lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
		ens5: at('10.0.0.7'),
		docker0: at('172.17.0.1'),
		tailscale0: at('100.101.102.103'),
	}, 'linux'), [{ kind: 'lan', host: '10.0.0.7' }, { kind: 'tailscale', host: '100.101.102.103' }]);
});

test('on Windows: the wire’s and the Wi-Fi’s whatever they are named, not a virtual machine’s, a container’s nor a VPN’s', () => {
	const found = (name, mac, address = '192.168.1.5') => reachableAddresses({ [name]: [{ address, mac, family: 'IPv4', internal: false }] }, 'win32').map((entry) => entry.kind);
	const card = '3c:52:82:11:22:33';
	for (const name of ['Ethernet', 'Ethernet 2', '以太网', '以太网 2', 'Wi-Fi', 'WLAN', '本地连接', 'Conexión de red', '书房的网线']) assert.deepEqual(found(name, card), ['lan'], name);
	// Hyper-V's switch on the real card: the machine's own address is there; and a Windows in a virtual machine.
	assert.deepEqual(found('vEthernet (External)', card), ['lan']);
	assert.deepEqual(found('Ethernet', '00:15:5d:01:02:03'), ['lan']);
	for (const [name, mac] of [['vEthernet (WSL (Hyper-V firewall))', '00:15:5d:01:02:03'], ['vEthernet (Default Switch)', '00:15:5d:04:05:06'], ['VMware Network Adapter VMnet8', '00:50:56:c0:00:08'], ['VirtualBox Host-Only Network', '0a:00:27:00:00:0b'], ['以太网 3', '0a:00:27:00:00:0c'], ['OpenVPN TAP-Windows6', '00:ff:12:34:56:78'], ['wg-home', '00:00:00:00:00:00']]) assert.deepEqual(found(name, mac), [], name);
	assert.deepEqual(found('以太网', card, '169.254.10.20'), []);
	assert.deepEqual(found('Tailscale', '00:00:00:00:00:00', '100.101.102.103'), ['tailscale']);
});
