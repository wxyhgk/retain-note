import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { spawn } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, expect } from '@playwright/test';
import { bundleServer } from '../desktop-build/stage-bundled.mjs';
import { createUpdateStore, signUpdate } from '../../src/retainnote/server/updates/store.mjs';
import { updateDirectory } from '../../src/retainnote/server/updates/config.mjs';
import { readAgentHostFile } from '../../src/retainnote/server/agent-host-file.mjs';
import { backendEntries, kernelId } from '../../src/retainnote/updates/backend-catalog.mjs';
import { buildModule, repository } from './build.mjs';
import { publish } from './publish.mjs';

// Deliberately opt-in. This runs a real production build, never the author's server.
test('signed production update preserves editor and draft, rejects broken renders and restores the installed version', {
	skip: process.env.E2E_ISOLATED !== '1', timeout: 240_000,
}, async (t) => {
	const port = Number(process.env.E2E_PORT ?? 4786);
	assert.ok(Number.isInteger(port) && port >= 4400 && port < 65516);
	const cache = join(repository, '.retainnote-cache');
	await mkdir(cache, { recursive: true });
	const root = await mkdtemp(join(cache, 'test-hot-'));
	const fixtures = join(repository, 'tests/e2e');
	const notes = join(root, 'notes');
	const dir = join(root, 'installed');
	const key = join(root, 'test-only.key');
	const { privateKey, publicKey } = generateKeyPairSync('ed25519');
	const store = createUpdateStore({ dir: updateDirectory(dir, publicKey), publicKey });
	let server, browser;
	t.after(async () => {
		await browser?.close();
		if (server && server.exitCode === null && !server.signalCode) {
			const exited = new Promise((done) => server.once('exit', done));
			server.kill();
			await exited;
		}
		const full = await realpath(root);
		assert.equal(dirname(full), await realpath(cache));
		assert.ok(full.startsWith(join(dirname(full), 'test-hot-')));
		await rm(full, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
	});
	await writeFile(key, privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600 });
	await writeFile(join(root, 'update-publisher.json'), JSON.stringify({ publicKey: publicKey.export({ format: 'pem', type: 'spki' }) }));
	await cp(join(fixtures, 'fixtures/blog'), join(notes, 'blog'), { recursive: true });
	await cp(join(repository, 'plugins'), join(root, 'plugins'), { recursive: true });
	await cp(join(repository, 'public'), join(root, 'public'), { recursive: true });
	await cp(join(repository, 'packages'), join(root, 'packages'), { recursive: true, filter: (p) => !p.endsWith('node_modules') });
	await bundleServer(repository, root);
	const backendIds = Object.keys(backendEntries);
	await publish(['publish', kernelId, ...backendIds, '--dir', dir, '--key', key]);
	const client = process.env.TEST_BUILT_CLIENT ? resolve(process.env.TEST_BUILT_CLIENT) : join(root, 'client');
	if (!process.env.TEST_BUILT_CLIENT) {
		delete process.env.RETAINNOTE_MILKDOWN_BUNDLED; // same aliases as the desktop build
		const { buildClient } = await import('../../src/retainnote/client-build.mjs');
		await buildClient({ root: repository, outDir: client, ssrPage: true });
	}
	const log = [];
	server = spawn(process.execPath, ['server.mjs', '--client', client, '--port', String(port)], {
		cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
		env: { ...process.env, RETAINNOTE_AI_PROCESS: '1', RETAINNOTE_NOTES_DIR: notes, RETAINNOTE_BLOG_DIR: join(notes, 'blog'),
			RETAINNOTE_DRIVE_DIR: join(root, 'drive'), RETAINNOTE_UPDATE_DIR: dir, RETAINNOTE_UPDATES_DISABLED: '0',
			RETAINNOTE_CLIENT: 'built', RETAINNOTE_MILKDOWN_BUNDLED: '1', RETAINNOTE_AGENTS_ON: 'claude,codex',
			RETAINNOTE_SESSIONS_HOME: join(repository, 'packages/agents/test/fixtures/session-home'), DSH_HOME: join(root, 'dsh'),
			RETAINNOTE_TERMINAL_AGENT_DIR: join(fixtures, 'fake-agents'), RETAINNOTE_ACP_REGISTRY_FILE: join(fixtures, 'fixtures/acp-registry.json') },
	});
	server.stdout.on('data', (line) => log.push(String(line)));
	server.stderr.on('data', (line) => log.push(String(line)));
	await expect.poll(async () => {
		if (server.exitCode !== null) throw new Error(log.join('').slice(-1500));
		return readFile(join(root, '.retainnote-cache/server.json'), 'utf8').then(JSON.parse, () => null);
	}, { timeout: 30_000 }).toMatchObject({ pid: server.pid });
	const { url } = JSON.parse(await readFile(join(root, '.retainnote-cache/server.json'), 'utf8'));
	browser = await chromium.launch({ channel: process.env.E2E_CHROME_CHANNEL || undefined });
	const page = await browser.newPage({ viewport: { width: 1600, height: 960 } });
	const errors = [];
	page.on('pageerror', (error) => { if (!error.message.includes('intentional smoke test failure')) errors.push(error.message); });
	page.on('console', (entry) => { if (entry.text().includes('[updates]')) log.push(entry.text().slice(0, 260)); });
	await page.addInitScript(() => { window.RETAINNOTE_AUTOSAVE_DELAY = 600_000; });
	await page.goto(url + 'retainnote?article=retainnote-fixture');
	await expect(page).toHaveTitle('RetainNote');
	const workspace = page.locator('#workspace-menu');
	await expect(workspace).toHaveText('RetainNote');
	await expect.poll(() => workspace.locator('img').evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
	const manifest = await page.request.get(url + 'retainnote.webmanifest');
	assert.equal(manifest.headers()['content-type'], 'application/manifest+json');
	const { name, icons } = await manifest.json();
	assert.equal(name, 'RetainNote');
	for (const { src, type } of [...icons, { src: '/favicon.ico', type: 'image/x-icon' }, { src: '/favicon.svg', type: 'image/svg+xml' }]) {
		const response = await page.request.head(new URL(src, url).href);
		assert.equal(response.status(), 200, src);
		assert.equal(response.headers()['content-type'], type, src);
	}
	const editor = page.locator('#crepe-editor .milkdown .ProseMirror').first();
	await expect(editor).toBeVisible({ timeout: 14_000 }).catch(async (error) => {
		console.warn(log.join('').slice(-750), (await page.locator('body').innerText()).slice(-350));
		throw error;
	});
	await editor.press('End');
	await page.keyboard.insertText(' retained draft');
	const before = await editor.elementHandle();
	const tree = page.locator('#article-list .page-title').first();
	await expect(tree).toBeVisible();
	await expect(page.locator('meta[name="retainnote-updates"]')).toHaveCount(1);
	const stage = (...args) => publish([...args, '--dir', dir, '--key', key]);
	const active = (id, target) => expect.poll(async () => (await store.active())[id], { timeout: 32_000, message: id })
		.toBe(target).catch((error) => { console.warn(log.join('').slice(-1100)); throw error; });
	// Boot with every signed package, then switch one stateless HTTP handler
	// without replacing its service, losing the draft or restarting the AI.
	for (const id of [kernelId, ...backendIds]) await active(id, 1);
	const id = 'backend-repositories';
	const agent = readAgentHostFile(join(notes, 'blog')).pid;
	const readRepos = async () => (await page.request.get(url + 'api/retainnote/repos')).json();
	assert.ok(Array.isArray((await readRepos()).repositories));
	const candidate = JSON.parse(await buildModule(id));
	candidate.source = candidate.source.replace('repositories:await', 'updated:true,repositories:await');
	assert.match(candidate.source, /updated:true/);
	await store.install(signUpdate({ id, version: 2, api: 1, code: JSON.stringify(candidate) }, privateKey));
	await active(id, 2);
	assert.equal((await readRepos()).updated, true);
	assert.equal((await store.active())['backend-articles'], 1);
	await stage('rollback', id);
	await active(id, 3);
	assert.equal((await readRepos()).updated, undefined);
	await stage('restore', id);
	await active(id, 4);
	assert.equal((await readRepos()).updated, undefined);
	assert.equal(readAgentHostFile(join(notes, 'blog')).pid, agent);
	assert.ok(await before.evaluate(node => node.isConnected));
	// Recompile actual handler changes in a private source tree. Connections
	// accepted by the installed handlers must survive the concurrent switch.
	const source = 'src/retainnote/server';
	await cp(join(repository, source), join(root, source), { recursive: true });
	async function edit(file, before, after) {
		const path = join(root, source, file);
		const text = await readFile(path, 'utf8');
		assert.ok(text.includes(before), file);
		await writeFile(path, text.replace(before, after));
	}
	// Change the installer fingerprint even on packages normally tested only
	// with a route edit. Restoring the built-in packages also runs downgrades.
	for (const name of [
		'workspace', 'articles', 'tasks', 'capabilities', 'ai', 'monitor', 'search', 'browser',
		'updates', 'mods', 'plugins', 'apps', 'files', 'collaboration', 'sharing', 'events',
	]) {
		await edit('modules/' + name + '.mjs', 'version: 1,', 'version: 2, migrate: state => state, downgrade: state => state,');
	}
	// Force fresh resource generations, including both async acquisitions.
	for (const name of [
		'workspace', 'settings', 'articles', 'tasks', 'search', 'browser', 'updates', 'mods', 'plugins',
		'apps', 'collaboration', 'sharing', 'databases',
	]) {
		await edit('modules/' + name + '.mjs', 'life.resource(', 'life.resource(/* next generation */ ');
	}
	for (const name of ['ai', 'capabilities']) {
		await edit('modules/' + name + '.mjs', '}, life, previous) {', '}, life, previous) { if (!previous) throw Error("lost running host");');
	}
	await edit('loop-delay.mjs', 'since: new Date(since).toISOString(),', 'since: new Date(since).toISOString(), replacement: "new-sampler",');
	await edit('routes/events.mjs', 'write(data, name, id)', "write(name === 'devices' ? { ...data, switched: true } : data, name, id)");
	await edit('loop-request.live.mjs', 'const done = loop.track', "response.setHeader('x-test-monitor', loop.describe().replacement || 'old'); const done = loop.track");
	await edit('apps/serve.live.mjs', 'const appFileMatch =', "response.setHeader('x-test-app', 'live'); const appFileMatch =");
	await edit('routes/search.mjs', 'results: await articles.search', 'updated: true, results: await articles.search');
	await edit('collab/upgrade.live.mjs', "path !== COLLAB_PATH", "path !== COLLAB_PATH + '-next'");
	await edit('sharing/upgrade.live.mjs', "'/api/retainnote/page-share'", "'/api/retainnote/page-share-next'");
	// Change the state format and the actual installer. The existing HTTPS
	// listener must dispatch to the new class without binding another port.
	await edit('modules/settings.mjs', 'version: 1,', `version: 2,
		migrate: state => ({ ...state, online: state.pages }),
		downgrade: state => ({ ...state, pages: state.online }),`);
	await edit('devices-here.mjs', 'new Map(state.pages)', 'new Map(state.online)');
	await edit('devices-here.mjs', 'pages: [...this.#pages]', 'online: [...this.#pages]');
	await edit('devices-here.mjs', 'client, device, view, active, seen }));', 'client, device, view, active, seen, migrated: true }));');
	await edit('remote/remote-access.mjs', 'const path = (request.url', "response.setHeader('x-test-remote', 'migrated'); const path = (request.url");
	await edit('drive/drive.mjs', 'fixed: Boolean(this.fixedRoot)', 'fixed: Boolean(this.fixedRoot), transferred: true');
	await edit('repos/repositories.mjs', 'async list() {', "async list() { return [{ id: 'handoff-test' }];");
	await edit('articles/databases.mjs', 'async migrate() {', "async migrate() { throw new Error('repeated database conversion');");
	await edit('system/terminal-host.mjs', 'export class TerminalHost {', 'export class TerminalHost { /* next install */');
	const api = url + 'api/retainnote/';
	const report = client => page.request.put(api + 'devices-here', { data: { client, view: { title: client } } });
	const devices = async () => (await (await page.request.get(api + 'devices-here')).json()).pages;
	// No automatic reconnect: all three reports must arrive on this same socket.
	const stream = await fetch(api + 'events', { signal: AbortSignal.timeout(110_000) });
	assert.equal(stream.status, 200);
	const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader();
	t.after(() => reader.cancel().catch(() => {}));
	let buffer = '';
	async function checkStream(client, switched) {
		assert.ok((await report(client)).ok());
		for (;;) {
			const end = buffer.indexOf('\n\n');
			if (end < 0) {
				const { value, done } = await reader.read();
				assert.equal(done, false);
				buffer += value;
				continue;
			}
			const frame = buffer.slice(0, end);
			buffer = buffer.slice(end + 2);
			if (!frame.startsWith('event: devices\n')) continue;
			const data = JSON.parse(frame.split('data: ')[1]);
			if (!data.pages.some(item => item.client === client)) continue;
			assert.equal(data.switched, switched);
			return;
		}
	}
	await checkStream('handoff-before', undefined);
	const { port: remotePort, fingerprint } = await (await page.request.put(api + 'remote', { data: { enabled: true } })).json();
	assert.ok(remotePort && fingerprint);
	const { code } = await (await page.request.post(api + 'remote/pairing', { data: {} })).json();
	assert.ok(code);
	const releases = await Promise.all(backendIds.map(async target => signUpdate({
		id: target, version: target === id ? 5 : 2, api: 1, code: await buildModule(target, { root }),
	}, privateKey)));
	const connect = async path => {
		const ws = new WebSocket(url.replace(/^http/u, 'ws') + 'api/retainnote/' + path, { origin: new URL(url).origin });
		t.after(() => ws.terminate());
		await once(ws, 'open', { signal: AbortSignal.timeout(5000) });
		return ws;
	};
	const sockets = await Promise.all(['collab', 'page-share'].map(connect));
	// Exercise a different router inside a signed kernel while both sockets
	// and the original event stream are open. Updating all modules below also
	// verifies that the new kernel can perform subsequent state migrations.
	await edit('router.mjs', 'const raw = (request.url', "response.setHeader('x-test-kernel', 'second'); const raw = (request.url");
	const kernelHeader = async () => (await page.request.get(api + 'repos')).headers()['x-test-kernel'];
	assert.equal(await kernelHeader(), undefined);
	const upgradeKernel = async version => store.install(signUpdate({
		id: kernelId, version, api: 1, code: await buildModule(kernelId, { root }),
	}, privateKey));
	await upgradeKernel(2);
	await active(kernelId, 2);
	assert.equal(await kernelHeader(), 'second');
	// A signed but incompatible router may not change even one route.
	await edit('router.mjs', 'pattern.source, names, body, streams', 'pattern.source, names, body, streams, 0');
	await upgradeKernel(3);
	await expect.poll(async () => (await store.pending())[kernelId], { timeout: 12000 }).toBeUndefined();
	await active(kernelId, 2);
	assert.equal(await kernelHeader(), 'second');
	for (const release of releases) await store.install(release);
	await Promise.all(releases.map(release => active(release.id, release.version)));
	assert.deepEqual(await store.pending(), {});
	for (const ws of sockets) {
		const pong = once(ws, 'pong', { signal: AbortSignal.timeout(3000) });
		ws.ping();
		await pong;
		ws.close();
	}
	for (const path of ['collab-next', 'page-share-next']) (await connect(path)).close();
	assert.equal((await devices()).find(item => item.client === 'handoff-before').migrated, true);
	await checkStream('handoff-after', true);
	assert.equal((await (await page.request.get(api + 'drive')).json()).transferred, true);
	assert.equal((await readRepos()).repositories[0]?.id, 'handoff-test');
	assert.ok(!log.join('').includes('repeated database conversion'));
	const pair = () => page.request.post('https://127.0.0.1:' + remotePort + '/pair', { data: { code }, ignoreHTTPSErrors: true });
	const paired = await pair();
	assert.equal(paired.headers()['x-test-remote'], 'migrated');
	assert.equal(paired.status(), 200);
	const search = () => page.request.get(url + 'api/retainnote/search?q=fixture');
	const changed = await search();
	assert.equal(changed.headers()['x-test-monitor'], 'new-sampler');
	assert.equal(changed.headers()['x-test-app'], 'live');
	assert.equal((await changed.json()).updated, true);
	assert.equal(changed.headers()['x-test-kernel'], 'second');
	await stage('rollback', kernelId);
	await active(kernelId, 4);
	assert.equal(await kernelHeader(), undefined);
	assert.equal((await (await search()).json()).updated, true);
	await stage('restore', kernelId, ...backendIds);
	await active(kernelId, 5);
	await Promise.all(releases.map(release => active(release.id, release.version + 1)));
	assert.equal((await (await page.request.get(api + 'drive')).json()).transferred, undefined);
	assert.notEqual((await readRepos()).repositories[0]?.id, 'handoff-test');
	await checkStream('handoff-restored', undefined);
	await reader.cancel();
	const after = await devices();
	for (const client of ['handoff-before', 'handoff-after']) {
		const device = after.find(item => item.client === client);
		assert.equal(device.view.title, client);
		assert.equal(device.migrated, undefined);
	}
	const remote = await (await page.request.get(api + 'remote')).json();
	assert.equal(remote.port, remotePort);
	assert.equal(remote.fingerprint, fingerprint);
	const replay = await pair();
	assert.equal(replay.status(), 403);
	assert.equal(replay.headers()['x-test-remote'], undefined);
	assert.ok((await page.request.put(api + 'remote', { data: { enabled: false } })).ok());
	const restored = await search();
	assert.equal(restored.headers()['x-test-monitor'], undefined);
	assert.equal(restored.headers()['x-test-app'], undefined);
	assert.equal((await restored.json()).updated, undefined);
	assert.equal(readAgentHostFile(join(notes, 'blog')).pid, agent);
	assert.equal(server.exitCode, null);
	const original = await buildModule('page-tree');
	assert.match(original, /page-title/);
	await store.install(signUpdate({ id: 'page-tree', version: 1, api: 1, code: original.replace('"page-title"', '"page-title update-live"') }, privateKey));
	await active('page-tree', 1);
	await expect(tree).toHaveClass(/update-live/);
	assert.ok(await before.evaluate((node) => node.isConnected));
	await expect(editor).toContainText('retained draft');
	await stage('publish', 'server-runtime', 'compute-xtb', 'compute-crest', 'side-tabs', 'editor-toolbar');
	for (const id of ['server-runtime', 'compute-xtb', 'compute-crest', 'side-tabs', 'editor-toolbar']) await active(id, 1);
	const plugin = join(root, 'test-plugin.mjs');
	await writeFile(plugin, "export const capabilityPackages=[{id:'example', version:1, operations:{status:{description:'Read status',access:'read', inputSchema:{type:'object', additionalProperties:false}, execute:()=>1}},nodes:{'/example/status':{action:'status'}}}];");
	await stage('publish', 'server-plugin', '--entry', plugin);
	await active('server-plugin', 1);
	await stage('restore', 'server-plugin');
	await active('server-plugin', 2);

	await store.install(signUpdate({ id: 'page-tree', version: 2, api: 1,
		code: 'export function PageTree(){throw new Error("intentional smoke test failure")}' }, privateKey));
	await expect.poll(async () => (await store.pending())['page-tree'], { timeout: 15_000 }).toBeUndefined();
	await active('page-tree', 1);
	await expect(tree).toHaveClass(/update-live/);
	await stage('publish', 'page-tree');
	await active('page-tree', 3);
	await expect(tree).not.toHaveClass(/update-live/);
	await stage('rollback', 'page-tree');
	await active('page-tree', 4);
	await expect(tree).toHaveClass(/update-live/);
	await stage('restore', 'page-tree');
	await active('page-tree', 5);
	await expect(tree).not.toHaveClass(/update-live/);
	assert.ok(await before.evaluate((node) => node.isConnected));
	await expect(editor).toContainText('retained draft');

	await workspace.click();
	await page.locator('#sidebar-chats').click();
	await expect(page.locator('#sidebar-chats')).toHaveCount(0);
	const composer = page.locator('#chat-view .ai-input .ProseMirror').first();
	await expect(composer).toBeVisible({ timeout: 12_000 });
	await composer.fill('几块');
	await composer.press('Enter');
	await expect(page.locator('#chat-view .ai-message .ai-block')).toHaveCount(4, { timeout: 15_000 });
	await composer.fill('Keep this draft');
	const input = await composer.elementHandle();
	await stage('publish', 'ai-toolbar', 'ai-answer', 'settings', 'settings-dialog', 'editor', 'editor-board', 'editor-table');
	for (const id of ['ai-toolbar', 'ai-answer', 'settings', 'settings-dialog', 'editor', 'editor-board', 'editor-table']) await active(id, 1);
	await delay(250);
	await expect(composer).toHaveText('Keep this draft');
	await expect(page.locator('#chat-view .ai-message .ai-block')).toHaveCount(4);
	assert.ok(await input.evaluate((node) => node.isConnected));
	const host = () => readAgentHostFile(join(notes, 'blog'));
	const old = host().pid;
	const transcript = new URL(page.url()).searchParams.get('chat');
	assert.ok(transcript);
	// A goal set before the first ordinary prompt must also survive replacing the AI process.
	const chats = url + 'api/retainnote/conversations';
	const fresh = await page.request.post(chats, { data: { agent: 'claude' } });
	assert.equal(fresh.status(), 201);
	const goalChat = chats + '/' + (await fresh.json()).id;
	const objective = '写好第一节';
	const goal = await page.request.post(goalChat + '/goal', { data: { action: 'set', objective } });
	assert.equal(goal.status(), 200);
	await stage('publish', 'agent-host');
	await active('agent-host', 1);
	assert.notEqual(host().pid, old);
	assert.match(host().version, /^hot-1-/);
	const summary = await page.request.get(url + 'api/retainnote/conversations/' + transcript + '/summary');
	assert.equal((await summary.json()).id, transcript);
	assert.equal((await (await page.request.get(goalChat + '/summary')).json()).goal?.objective, objective);
	const clear = await page.request.post(goalChat + '/goal', { data: { action: 'clear' } });
	assert.equal(clear.status(), 200);
	await expect(composer).toHaveText('Keep this draft');
	assert.ok(await input.evaluate((node) => node.isConnected));
	await stage('restore', 'agent-host');
	await active('agent-host', 2);
	assert.doesNotMatch(host().version, /^hot-/);
	assert.equal((await (await page.request.get(goalChat + '/summary')).json()).goal, null);
	const safe = await browser.newPage();
	const updates = [];
	safe.on('request', (request) => { if (request.url().includes('/retainnote-updates/')) updates.push(request.url()); });
	await safe.goto(url + 'retainnote?article=retainnote-fixture&safe');
	await expect(safe.locator('#safe-mode-bar')).toBeVisible();
	await expect(safe.locator('#crepe-editor .milkdown .ProseMirror').first()).toBeVisible();
	assert.deepEqual(updates, []);
	assert.deepEqual(errors, []);
});
