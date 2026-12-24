import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import test from 'node:test';
import { bundleServer, copyTree, linkBundledWorkspaces } from './stage-bundled.mjs';
import { projectRoot, projectRootFor } from '../../src/retainnote/server/project-root.mjs';
import { pathToFileURL } from 'node:url';

test('the packaged server and the source tree resolve the same resources even outside the checkout', () => {
	const moved = join(tmpdir(), 'Desktop bundle', 'resources', 'retainnote');
	const here = projectRootFor(pathToFileURL(join(moved, 'server.mjs')).href);
	for (const relative of ['agent-host.mjs', 'server-parts/chunk-test.mjs']) {
		assert.equal(projectRootFor(pathToFileURL(join(moved, relative)).href), here);
	}
	assert.equal(join(here, 'plugins'), join(moved, 'plugins'));
	assert.equal(join(here, 'bin'), join(moved, 'bin'));
	assert.equal(join(projectRoot, 'tools', 'desktop-build', 'stage-bundled.test.mjs'), import.meta.filename);
});

test('the packaged server entry loads without the AI SDKs or publishing plugins', async (t) => {
	const stage = mkdtempSync(join(tmpdir(), 'retainnote-bundle-'));
	t.after(() => rmSync(stage, { recursive: true, force: true }));
	await bundleServer(projectRoot, stage);
	// Only the build outputs are present, no plugins or node_modules. Eager external
	// imports would prevent the server from even reaching startProduction here.
	const entry = await import(pathToFileURL(join(stage, 'server.mjs')).href);
	assert.equal(typeof entry.startProduction, 'function');
	assert.ok(realpathSync(join(stage, 'agent-host.mjs')));
});

test('workspace imports stay inside a relocated desktop bundle, even when npm used absolute junctions', t => {
	const root = mkdtempSync(join(tmpdir(), 'retainnote-stage-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const repo = join(root, 'source');
	const stage = join(root, 'stage');
	const scope = join('node_modules', '@blog');
	const workspace = join('packages', 'office');
	const link = join(scope, 'office');
	mkdirSync(join(repo, workspace), { recursive: true });
	mkdirSync(join(repo, scope), { recursive: true });
	writeFileSync(join(repo, workspace, 'package.json'), JSON.stringify({ name: '@blog/office' }));
	symlinkSync(join(repo, workspace), join(repo, link), process.platform === 'win32' ? 'junction' : 'dir');
	copyTree(repo, stage);
	linkBundledWorkspaces(stage);
	linkBundledWorkspaces(stage);
	const moved = join(root, 'another location');
	copyTree(stage, moved);
	assert.equal(isAbsolute(readlinkSync(join(moved, link))), false);
	assert.equal(realpathSync(join(moved, link)), realpathSync(join(moved, workspace)));
	assert.equal(realpathSync(join(repo, link)), realpathSync(join(repo, workspace)));
});
