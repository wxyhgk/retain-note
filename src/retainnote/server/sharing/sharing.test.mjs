import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, rm, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { get } from 'node:https';
import { WebSocket } from 'ws';
import { ChangeSet } from '@codemirror/state';
import { ArticleRepository } from '../articles/article-repository.mjs';
import { ArticleHistory } from '../articles/article-history.mjs';
import { ShareHub } from './hub.mjs';

const prefix = '\uFEFF---\r\ntitle: 共同笔记\r\ntags: [私密信息]\r\n---\r\n';
async function setup(t) {
	const root = await mkdtemp(join(tmpdir(), 'rn-share-'));
	const articles = new ArticleRepository(root);
	const history = new ArticleHistory(root);
	const folder = join(root, '.cache');
	const client = join(root, 'assets');
	await mkdir(client);
	for (const name of ['guest.css', 'guest.js']) await writeFile(join(client, name), name);
	await mkdir(join(root, 'note'));
	const path = join(root, 'note', 'index.md');
	await writeFile(path, prefix + '一二三\r\n');
	const create = () => new ShareHub({ folder, client, articles, history, localOnly: true });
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

async function open(url, invite = {}, fields = {}) {
	const local = url.startsWith('http:');
	const ws = new WebSocket(url.replace(/^http/u, 'ws') + (local ? '/api/retainnote/page-share' : 'socket'), {
		origin: new URL(url).origin, rejectUnauthorized: false,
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
	for (const path of ['', 'guest.js', 'guest.css', 'api/retainnote/articles', 'guest.js?foo', 'note/index.md', 'socket']) {
		const status = await new Promise((resolve, reject) => get(link.url + path, { rejectUnauthorized: false }, response => {
			response.resume();
			resolve(response.statusCode);
		}).on('error', reject));
		assert.equal(status, ['', 'guest.js', 'guest.css'].includes(path) ? 200 : 404);
	}
	const forged = await open(link.url, { token: randomUUID(), role: 'owner' });
	assert.match((await forged.next('end')).error, /失效|过期/u);
	const guest = await open(link.url, { token: link.token, slug: 'other', role: 'owner' });
	const joined = await guest.next('join');
	assert.equal(joined.role, 'view');
	const info = await guest.next('room');
	assert.equal(info.title, '共同笔记');
	assert.doesNotMatch(JSON.stringify([info, joined]), /私密信息|token|urls|fingerprint|snapshots|links/u);
	for (const type of ['edit', 'access', 'comment', 'restore', 'preview']) {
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
	assert.equal((await articles.snapshot('note')).source, '新正文');
	assert.equal((await articles.snapshot('another')).source, '邻页');
});
