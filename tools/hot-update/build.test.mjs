import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { publisherConfig, updateDirectory } from '../../src/retainnote/server/updates/config.mjs';
import { createUpdateStore } from '../../src/retainnote/server/updates/store.mjs';
import { modulesForChanges, publish } from './publish.mjs';

test('incremental releases only cover directly changed entries and stop at shared boundaries', () => {
	assert.deepEqual(modulesForChanges(['docs/report.md', 'tests/e2e/spec.ts', 'src/retainnote/pages/tree/PageTree.tsx',
		'src/retainnote/ai/panel/AiToolbar.tsx', 'plugins/xtb/program.mjs']), ['page-tree', 'ai-toolbar', 'compute-xtb']);
	assert.throws(() => modulesForChanges(['src/retainnote/pages/tree/PageTree.tsx', 'src/retainnote/pages/tree/PageTree.host.ts']));
	assert.throws(() => modulesForChanges(['package-lock.json']));
	assert.throws(() => modulesForChanges(['src/retainnote/main.ts']));
});

test('packaging accepts only a public trust anchor and a public HTTPS feed', () => {
	const { privateKey, publicKey } = generateKeyPairSync('ed25519');
	const key = publicKey.export({ type: 'spki', format: 'pem' });
	assert.throws(() => publisherConfig(privateKey.export({ type: 'pkcs8', format: 'pem' })));
	for (const feed of ['http://example.invalid', 'https://example.invalid/?token=x', 'https://user@example.invalid/#fragment']) {
		assert.throws(() => publisherConfig(key, feed));
	}
	const feed = 'https://example.invalid/latest.json';
	assert.deepEqual(publisherConfig(key, feed), { publicKey: key, feed });
	assert.deepEqual(publisherConfig(key, undefined), { publicKey: key, feed: null });
});

test('feed export is detached, signed, verifiable and requires explicit sequence numbers', async (t) => {
	const dir = await mkdtemp(join(tmpdir(), 'module-publish-'));
	t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 4 }));
	const { privateKey, publicKey } = generateKeyPairSync('ed25519');
	const key = join(dir, 'test.key');
	const out = join(dir, 'batch.json');
	const store = createUpdateStore({ dir: updateDirectory(dir, publicKey), publicKey });
	await writeFile(key, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
	const args = ['publish', 'side-tabs', 'server-runtime', '--key', key, '--dir', dir, '--out', out];
	await assert.rejects(publish(args), /increasing/);
	await publish([...args, '--version', '28']);
	assert.deepEqual(await store.pending(), {});
	const updates = JSON.parse(await readFile(out, 'utf8'));
	assert.equal(updates.length, 2);
	for (const item of updates) await store.install(item);
	assert.deepEqual(await store.pending(), { 'side-tabs': 28, 'server-runtime': 28 });
	await assert.rejects(publish(['publish', 'server-plugin', '--key', key, '--dir', dir]), /entry/);
	await assert.rejects(publish(['publish', 'constructor', '--key', key, '--dir', dir]), /Unknown/);
});
