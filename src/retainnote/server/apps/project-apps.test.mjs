import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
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

/**
 * A folder for a test, and its ProjectApps: stopped first (and waited for), the folder removed after, a failure to
 * remove it (a dev server still writing there) not stopping what comes after. After hooks run in the order they are
 * added, and one that throws skips the rest: the folder's removal first, and failing, once left the React app's
 * react-dev.mjs running and the test's process (the whole run) waiting on it for good.
 */
function cleanUp(t, folder, apps) {
	t.after(async () => {
		await apps.closeAll();
		await rm(folder, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
	});
}

async function project(t, options = {}) {
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-project-'));
	const apps = new ProjectApps({ shell: '/bin/sh', patience: 15_000, ...options });
	cleanUp(t, folder, apps);
	await writeFile(join(folder, 'server.mjs'), SERVER);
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
	// Their health is waited for on timers that never hold the process up (in the RetainNote its server does), nor do
	// the programs: this test's process held while it waits.
	const held = setInterval(() => {}, 1000);
	t.after(() => clearInterval(held));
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
	const miniApps = new MiniApps(join(notes, 'apps'));
	const projects = new ProjectApps({ shell: '/bin/sh', patience: 15_000 });
	cleanUp(t, notes, projects);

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

// The RetainNote's process as a program of its own (a script of ProjectApps), to see what is left when it goes.
const PROJECT_APPS = new URL('./project-apps.mjs', import.meta.url).href;
const MINI_APPS = new URL('./mini-apps.mjs', import.meta.url).href;

/** Runs `script` (an ES module) in a node of its own; resolves with what it printed first (a JSON line) and the process. */
function runScript(t, folder, script) {
	const child = spawn(process.execPath, ['--input-type=module', '-e', script], { cwd: folder, stdio: ['ignore', 'pipe', 'inherit'] });
	t.after(() => child.kill('SIGKILL'));
	const exited = new Promise((resolve) => child.once('exit', (code, signal) => resolve(signal ?? code)));
	const told = new Promise((resolve, reject) => {
		let out = '';
		child.stdout.setEncoding('utf8');
		child.stdout.on('data', (text) => {
			out += text;
			if (out.includes('\n')) resolve(JSON.parse(out.split('\n')[0]));
		});
		child.once('exit', () => reject(new Error(`ended before it said anything: ${out}`)));
	});
	return { child, exited, told };
}

/** Within `ms`: what `promise` came to, or `fallback`. */
const within = (promise, ms, fallback) => Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(fallback), ms).unref())]);

/** Until `port` no longer answers (true), or `ms` gone (false). */
async function goneFrom(port, ms) {
	const deadline = Date.now() + ms;
	while (Date.now() < deadline) {
		try {
			await fetch(`http://localhost:${port}/`, { signal: AbortSignal.timeout(1000) });
		} catch {
			return true;
		}
		await new Promise((resolve) => setTimeout(resolve, 200));
	}
	return false;
}

/** What listens on `port`, killed (a test's leftover). */
function killListener(port) {
	try {
		for (const pid of execFileSync('lsof', ['-t', `-iTCP:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' }).split(/\s+/u).filter(Boolean)) process.kill(Number(pid), 'SIGKILL');
	} catch {
		// None, or no lsof.
	}
}

test('a development server never stopped does not keep the RetainNote’s process from ending; it ends with it', LIMIT, async (t) => {
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-project-'));
	await writeFile(join(folder, 'server.mjs'), SERVER);
	const { exited, told } = runScript(t, folder, `
		import { ProjectApps } from ${JSON.stringify(PROJECT_APPS)};
		const apps = new ProjectApps({ shell: '/bin/sh', patience: 15_000 });
		const port = await apps.start('demo', { cwd: process.cwd(), command: [process.execPath, 'server.mjs', '{port}', '{base}'], backend: null });
		console.log(JSON.stringify({ port }));
		// Not stopped: as when what should have stopped it did not run.
	`);
	const { port } = await told;
	t.after(() => killListener(port));
	t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }).catch(() => {}));
	assert.notEqual(await within(exited, 5000, 'still running'), 'still running', 'the process ends though its development server was never stopped');
	assert.equal(await goneFrom(port, 8000), true, 'and the development server with it');
});

test('a React app’s development server ends when the RetainNote’s process is killed outright', { timeout: 60_000 }, async (t) => {
	const notes = await mkdtemp(join(tmpdir(), 'retainnote-app-notes-'));
	const { child, told } = runScript(t, notes, `
		import { MiniApps } from ${JSON.stringify(MINI_APPS)};
		import { ProjectApps } from ${JSON.stringify(PROJECT_APPS)};
		const miniApps = new MiniApps(process.cwd() + '/apps');
		const apps = new ProjectApps({ shell: '/bin/sh', patience: 30_000 });
		const app = await miniApps.create({ name: 'Left Behind', template: 'react' });
		const port = await apps.start(app.id, await miniApps.dev(app.id));
		console.log(JSON.stringify({ port }));
	`);
	const { port } = await told;
	t.after(() => killListener(port));
	t.after(() => rm(notes, { recursive: true, force: true, maxRetries: 5 }).catch(() => {}));
	// No exit hook runs: a SIGKILL, a crash.
	child.kill('SIGKILL');
	assert.equal(await goneFrom(port, 10_000), true, 'react-dev.mjs ends without the process that started it');
});
