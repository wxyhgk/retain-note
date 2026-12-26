import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildInstaller, packageVersion, windowsInventory } from './installer.mjs';
import { cacheFolder, codeCache } from '../../src/retainnote/server/own-names.mjs';

function fixture(t) {
	const folder = mkdtempSync(join(tmpdir(), 'rn-inventory-'));
	t.after(() => rmSync(folder, { recursive: true, force: true }));
	const app = join(folder, 'app');
	mkdirSync(app);
	return { folder, app };
}

test('release tag maps to a numeric installer version without losing the revision', () => {
	assert.equal(packageVersion('v2026.12.26.2'), '2026.12.26.2');
	assert.equal(packageVersion('v2026.01.02'), '2026.1.2.0');
	assert.equal(packageVersion(), '0.1.0.0');
	for (const tag of ['v1.2.3" /D', 'v1.2', 'v1.2.3.65536']) assert.throws(() => packageVersion(tag));
});

test('Windows expands bundled workspaces and removes only known files, children first', t => {
	const { app } = fixture(t);
	const src = join(app, 'package');
	mkdirSync(src);
	writeFileSync(join(src, '笔记 $user.js'), 'ok');
	symlinkSync(src, join(app, 'workspace'), process.platform === 'win32' ? 'junction' : 'dir');
	const { install, remove } = windowsInventory(app);
	assert.ok(install.includes('File "/oname=笔记 $$user.js" "workspace\\笔记 $user.js"'));
	assert.ok(remove.includes('Delete "$INSTDIR\\package\\笔记 $$user.js"'));
	assert.ok(remove.indexOf('Delete') < remove.indexOf('RMDir'));
	assert.ok(remove.endsWith('RMDir "$INSTDIR"'));
	assert.doesNotMatch(remove, /\/r\b|\*/i);
});

test('installation excludes local runtime data, recursive or external links', t => {
	const { folder, app } = fixture(t);
	for (const name of ['.retainnote-cache', '.retainnote-local.json', '.retainnote-settings.json']) {
		const path = join(app, name);
		writeFileSync(path, '');
		assert.throws(() => windowsInventory(app), /runtime data/);
		rmSync(path);
	}
	const edge = join(app, 'link');
	for (const [dest, reason] of [[app, /Recursive/], [folder, /External/]]) {
		symlinkSync(dest, edge, process.platform === 'win32' ? 'junction' : 'dir');
		assert.throws(() => windowsInventory(app), reason);
		rmSync(edge);
	}
});

test('the Windows installer omits test session homes through both package paths', t => {
	const { app } = fixture(t);
	const root = join(app, 'resources', 'retainnote');
	const agents = join(root, 'packages', 'agents');
	const scope = join(root, 'node_modules', '@blog');
	mkdirSync(join(agents, 'test', 'fixtures'), { recursive: true });
	writeFileSync(join(agents, 'test', 'fixtures', 'session.jsonl'), '');
	writeFileSync(join(agents, 'agent-session.mjs'), '');
	mkdirSync(scope, { recursive: true });
	symlinkSync(agents, join(scope, 'agents'), process.platform === 'win32' ? 'junction' : 'dir');
	const { install, remove } = windowsInventory(app);
	assert.doesNotMatch(install + remove, /fixtures|session\.jsonl/);
	assert.equal(install.match(/^File .*agent-session\.mjs/gm)?.length, 2);
});

test('installer rejects incomplete builds before invoking packaging tools', t => {
	const { folder } = fixture(t);
	const target = { win32: 'win', darwin: 'mac', linux: 'linux' }[process.platform];
	assert.throws(() => buildInstaller({ target, out: folder }), /Incomplete desktop build/);
});

test('per-user runtime root leaves the notebook cache where it was', t => {
	const { folder, app } = fixture(t);
	const original = process.env.RETAINNOTE_RUNTIME_ROOT;
	try {
		delete process.env.RETAINNOTE_RUNTIME_ROOT;
		assert.equal(codeCache(app, 'server.json'), cacheFolder(app, 'server.json'));
		process.env.RETAINNOTE_RUNTIME_ROOT = folder;
		assert.equal(codeCache(app, 'server.json'), join(folder, '.retainnote-cache', 'server.json'));
		assert.equal(cacheFolder(app), join(app, '.retainnote-cache'));
	} finally {
		if (original === undefined) delete process.env.RETAINNOTE_RUNTIME_ROOT;
		else process.env.RETAINNOTE_RUNTIME_ROOT = original;
	}
});

test('GitHub release publishes exactly the installer from each matrix job', () => {
	const workflow = readFileSync(new URL('../../.github/workflows/desktop.yml', import.meta.url), 'utf8');
	const names = [...workflow.matchAll(/^\s+installer: (\S+)/gm)].map(m => m[1]).sort();
	assert.deepEqual(names, ['RetainNote-Setup.exe', 'RetainNote-linux-amd64.deb', 'RetainNote-mac.pkg']);
	const releaseFiles = workflow.split('files: |').at(-1).split('generate_release_notes:')[0];
	assert.deepEqual(releaseFiles.trim().split(/\s+/).sort(), names);
});
