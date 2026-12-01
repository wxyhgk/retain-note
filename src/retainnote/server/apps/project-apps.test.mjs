import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { forwardUpgrade, proxyToApp } from './app-proxy.mjs';
import { MiniApps } from './mini-apps.mjs';
import { ProjectApps } from './project-apps.mjs';

// A development server of a few lines: it answers under its base, says what it was asked, and ends when told to.
const SERVER = `
import { createServer } from 'node:http';
const [port, base] = process.argv.slice(2);
console.log('listening on', port, base);
createServer((request, response) => {
	if (request.url === base + 'quit') process.exit(3);
	response.setHeader('content-type', request.url.endsWith('.js') ? 'text/javascript' : 'text/html');
	response.end(request.url.endsWith('.js') ? 'export const x = 1' : '<html><head><title>app</title></head><body>' + request.url + '</body></html>');
}).listen(Number(port), 'localhost');
`;

// Each test given a time: a program left running, or a wait never answered, is a failure saying which, not a run of
// the server's tests that never ends (each program's output is open to this process till it ends).
const LIMIT = { timeout: 30_000 };

async function project(t, options = {}) {
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-project-'));
	t.after(() => rm(folder, { recursive: true, force: true }));
	await writeFile(join(folder, 'server.mjs'), SERVER);
	const apps = new ProjectApps({ shell: '/bin/sh', patience: 15_000, ...options });
	t.after(() => apps.closeAll());
	return { apps, dev: { cwd: folder, command: [process.execPath, 'server.mjs', '{port}', '{base}'], backend: null } };
}

const get = (port, path) => fetch(`http://localhost:${port}${path}`).then((response) => response.text());

test('a project app is started once on a port of its own, under its base; it stops, and one that ends by itself has stopped', LIMIT, async (t) => {
	const { apps, dev } = await project(t);
	const changes = [];
	apps.subscribe((id) => changes.push(`${id}:${apps.status(id).state}`));
	const [port, again] = await Promise.all([apps.start('demo', dev), apps.start('demo', dev)]);
	assert.equal(port, again);
	assert.equal(apps.port('demo'), port);
	assert.deepEqual(apps.status('demo'), { state: 'running', port, error: null });
	assert.match(await get(port, '/retainnote-apps/demo/x'), /\/retainnote-apps\/demo\/x/u);
	assert.match(apps.log('demo'), /listening on \d+ \/retainnote-apps\/demo\//u);
	assert.deepEqual(changes, ['demo:starting', 'demo:running']);

	// It ends by itself: stopped, and why.
	await get(port, '/retainnote-apps/demo/quit').catch(() => {});
	await new Promise((resolve) => setTimeout(resolve, 300));
	assert.equal(apps.status('demo').state, 'stopped');
	assert.match(apps.status('demo').error, /退出了（3）/u);
	assert.equal(apps.port('demo'), null);

	// Started again when asked; stopped when told.
	const next = await apps.start('demo', dev);
	assert.equal(apps.status('demo').state, 'running');
	apps.stop('demo');
	assert.equal(apps.status('demo').state, 'stopped');
	await new Promise((resolve) => setTimeout(resolve, 300));
	await assert.rejects(get(next, '/retainnote-apps/demo/'));
});

test('its backend ending (its port taken by one already running) is written down; the page goes on', LIMIT, async (t) => {
	const { apps, dev } = await project(t);
	const port = await apps.start('demo', { ...dev, backend: [process.execPath, '-e', 'console.error("EADDRINUSE: 25174"); process.exit(1)'] });
	await new Promise((resolve) => setTimeout(resolve, 500));
	assert.equal(apps.status('demo').state, 'running');
	assert.match(apps.log('demo'), /EADDRINUSE/u);
	assert.match(await get(port, '/retainnote-apps/demo/'), /retainnote-apps\/demo/u);
});

test('two managed applications use separate backend ports and stop independently', { timeout: 20_000 }, async (t) => {
	const { apps, dev } = await project(t);
	await writeFile(join(dev.cwd, 'backend.mjs'), `
		import { createServer } from 'node:http';
		createServer((_request, response) => response.end(process.env.PORT))
			.listen(Number(process.env.PORT), process.env.RETAINNOTE_APP_HOST);
	`);
	const managed = { ...dev, backend: { command: [process.execPath, 'backend.mjs'], health: '/health' } };
	const available = (id) => new Promise((resolve, reject) => {
		const stop = apps.subscribe((changed) => {
			if (changed !== id) return;
			const port = apps.backendPort(id);
			const status = apps.backendStatus(id);
			if (!port && status?.state !== 'failed') return;
			stop();
			if (port) resolve(port);
			else reject(new Error(status.error));
		});
	});
	const backends = Promise.all(['first', 'second'].map(available));
	const frontends = Promise.all(['first', 'second'].map((id) => apps.start(id, managed)));
	const [frontPorts, [first, second]] = await Promise.all([frontends, backends]);
	assert.equal(new Set([...frontPorts, first, second]).size, 4);
	apps.stop('first');
	assert.equal(apps.backendPort('first'), null);
	assert.equal(await fetch(`http://127.0.0.1:${second}/health`).then((response) => response.text()), String(second));
});

test('one that will not end when asked (a SIGTERM caught) is killed after its grace', LIMIT, async (t) => {
	const { apps, dev } = await project(t, { grace: 300 });
	await writeFile(join(dev.cwd, 'stubborn.mjs'), `process.on('SIGTERM', () => console.log('not ending'));\n${SERVER}`);
	const port = await apps.start('demo', { ...dev, command: [process.execPath, 'stubborn.mjs', '{port}', '{base}'] });
	apps.stop('demo');
	await new Promise((resolve) => setTimeout(resolve, 1000));
	assert.match(apps.log('demo'), /not ending/u);
	await assert.rejects(get(port, '/retainnote-apps/demo/'));
});

test('a project app that cannot start has failed, and says why', LIMIT, async (t) => {
	const { apps, dev } = await project(t);
	await assert.rejects(apps.start('broken', { ...dev, command: [process.execPath, '-e', 'console.error("no such module"); process.exit(1)'] }), /退出了/u);
	assert.equal(apps.status('broken').state, 'failed');
	assert.match(apps.log('broken'), /no such module/u);
});

test('its pages through the RetainNote: as it answers, a page with `retainnote` first; its websocket passed both ways', LIMIT, async (t) => {
	const { apps, dev } = await project(t);
	const port = await apps.start('demo', dev);
	const retainnote = createServer((asked, answer) => proxyToApp(asked, answer, port));
	retainnote.on('upgrade', (asked, socket, head) => forwardUpgrade(asked, socket, head, port));
	await new Promise((resolve) => retainnote.listen(0, '127.0.0.1', resolve));
	t.after(() => retainnote.close());
	const at = retainnote.address().port;
	const page = await fetch(`http://127.0.0.1:${at}/retainnote-apps/demo/`);
	const html = await page.text();
	assert.equal(page.headers.get('cache-control'), 'no-store');
	assert.match(html, /^<html><head><style>[\s\S]*window\.retainnote = retainnote[\s\S]*<\/script><title>app<\/title>/u);
	assert.equal(Number(page.headers.get('content-length')), Buffer.byteLength(html));
	assert.equal(await (await fetch(`http://127.0.0.1:${at}/retainnote-apps/demo/main.js`)).text(), 'export const x = 1');

	// An upgrade reaches the app's server as asked, its Host its own.
	const asked = new Promise((resolve, reject) => {
		const upstream = createServer();
		upstream.on('upgrade', (incoming, socket) => {
			socket.end('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\nhello');
			resolve(incoming);
		});
		upstream.listen(0, 'localhost', () => {
			const relay = createServer();
			relay.on('upgrade', (incoming, socket, head) => forwardUpgrade(incoming, socket, head, upstream.address().port));
			relay.listen(0, '127.0.0.1', () => {
				const client = connect(relay.address().port, '127.0.0.1', () => client.write('GET /retainnote-apps/demo/?token=1 HTTP/1.1\r\nHost: retainnote\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Protocol: vite-hmr\r\n\r\n'));
				let heard = '';
				client.on('data', (chunk) => (heard += chunk));
				client.on('close', () => {
					t.diagnostic(heard.split('\r\n')[0]);
					relay.close();
					upstream.close();
					// Closed with the upgrade never at the app's server: said, not waited for.
					reject(new Error(`the upgrade did not reach the app's server: ${heard.split('\r\n')[0] || 'nothing heard'}`));
				});
			});
		});
	});
	const incoming = await asked;
	assert.equal(incoming.url, '/retainnote-apps/demo/?token=1');
	assert.equal(incoming.headers.host, `localhost:${incoming.socket.localPort}`);
	assert.equal(incoming.headers['sec-websocket-protocol'], 'vite-hmr');
});

test('a React template app starts in a notes folder outside the code checkout', { timeout: 60_000 }, async (t) => {
	const notes = await mkdtemp(join(tmpdir(), 'retainnote-app-notes-'));
	t.after(() => rm(notes, { recursive: true, force: true }));
	const miniApps = new MiniApps(join(notes, 'apps'));
	const projects = new ProjectApps({ shell: '/bin/sh', patience: 15_000 });
	t.after(() => projects.closeAll());

	const app = await miniApps.create({ name: 'Separate Notes', template: 'react' });
	const port = await projects.start(app.id, await miniApps.dev(app.id));
	const base = `/retainnote-apps/${app.id}/`;
	assert.match(await get(port, base), /src\/main\.tsx/u);
	const main = await get(port, `${base}src/main.tsx`);
	assert.match(main, /from .*react/u);
	assert.match(main, /createRoot/u);
	const source = await get(port, `${base}src/App.tsx`);
	assert.match(source, /Separate Notes/u);
	assert.doesNotMatch(source, /Failed to resolve import/u);
});
