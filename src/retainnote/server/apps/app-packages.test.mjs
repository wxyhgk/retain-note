import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { AppPackages } from './app-packages.mjs';

const entry = (path, source) => ({ path, base64: Buffer.from(source).toString('base64') });

test('a .retainnoteapp package imports, exports, and serves only its isolated static files', async (t) => {
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-app-packages-'));
	const packages = new AppPackages(folder);
	t.after(async () => {
		packages.close();
		await rm(folder, { recursive: true, force: true });
	});
	const bundle = { format: 1, files: [
		entry('app.json', JSON.stringify({ name: 'Package demo', permissions: [], pages: [{ id: 'help', title: 'Help', entry: 'pages/help.html' }] })),
		entry('app.html', '<!doctype html><html><head></head><body>Package</body></html>'),
		entry('pages/help.html', '<!doctype html><html><head></head><body>Help</body></html>'),
		entry('main.js', 'window.packageLoaded = true;'),
	] };
	const id = await packages.install(bundle);
	assert.match(id, /^pkg-[a-f0-9]{24}$/u);
	assert.deepEqual(await packages.exportById(id), JSON.stringify(bundle));
	assert.deepEqual((await packages.list()).map(({ name, kind, pages }) => [name, kind, pages]), [['Package demo', 'package', [{ id: 'help', title: 'Help', entry: 'pages/help.html' }]]]);
	const view = await packages.view(id);
	const page = await fetch(view.url);
	assert.equal(page.status, 200);
	assert.match(page.headers.get('content-security-policy'), /sandbox allow-scripts/u);
	assert.match(page.headers.get('content-security-policy'), /default-src 'none'/u);
	assert.match(await page.text(), /type: 'package-port'/u);
	const script = await fetch(new URL('main.js', view.url));
	assert.equal(script.headers.get('content-type'), 'text/javascript; charset=utf-8');
	assert.equal(await script.text(), 'window.packageLoaded = true;');
	const help = await packages.view(id, 'pages/help.html');
	assert.match(await (await fetch(help.url)).text(), /<body>Help<\/body>/u);
	await assert.rejects(packages.view(id, '../app.html'), { statusCode: 404 });
	assert.deepEqual(await packages.file(id, 'main.js'), { type: '.js', body: Buffer.from('window.packageLoaded = true;') });
	assert.equal((await fetch(new URL('../app.json', view.url))).status, 404);
});

test('package import rejects traversal, duplicate entries, malformed manifests, and local project packages', async (t) => {
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-app-packages-'));
	const packages = new AppPackages(folder);
	t.after(() => rm(folder, { recursive: true, force: true }));
	const base = [entry('app.json', JSON.stringify({ name: 'Demo' })), entry('app.html', '<p>Demo</p>')];
	for (const files of [
		[...base, entry('../secret', 'x')],
		[...base, entry('app.html', '<p>duplicate</p>')],
		[entry('app.json', JSON.stringify({ name: 'Project', dev: { command: ['npm', 'run', 'dev'] } })), base[1]],
		[entry('app.json', JSON.stringify({ name: 'Bad page', pages: [{ id: 'bad', title: 'Bad', entry: '../secret.html' }] })), base[1]],
	]) {
		await assert.rejects(packages.install({ format: 1, files }), { statusCode: 400 });
	}
});
