import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { gzipSync } from 'node:zlib';

import { createSigningKeys } from '../../../../tools/hot-update/keys.mjs';
import { createUpdateStore, signUpdate } from './store.mjs';

async function fixture(t) {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-module-'));
	t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
	const { publicKey, privateKey } = generateKeyPairSync('ed25519');
	const dir = join(root, 'releases');
	const open = () => createUpdateStore({ dir, publicKey });
	const release = (version, id = 'chat', code = 'export default ' + version) => signUpdate({ id, version, api: 1, code }, privateKey);
	return { dir, root, open, release, privateKey, store: open() };
}

test('signing CLI creates fresh PEM files outside repositories and never overwrites a key', async (t) => {
	const { root, dir } = await fixture(t);
	const keys = join(root, 'keys');
	createSigningKeys(keys);
	const privateKey = await readFile(join(keys, 'private.pem'), 'utf8');
	const publicKey = await readFile(join(keys, 'public.pem'), 'utf8');
	if (process.platform !== 'win32') assert.equal((await stat(join(keys, 'private.pem'))).mode & 0o777, 0o600);
	assert.throws(() => createSigningKeys(keys), { code: 'EEXIST' });
	assert.throws(() => createUpdateStore({ dir, publicKey: privateKey }), /public key/u);
	const store = createUpdateStore({ dir, publicKey });
	const signed = signUpdate({ id: 'sidebar', version: 3, api: 1, code: 'export default "✅"' }, privateKey);
	const { code, id, api, signature, version } = signed;
	await store.install({ signature, id, code, api, version });
	assert.deepEqual(await store.read(id, version), signed);
});

test('reject untrusted keys, mutated fields, invalid API, invalid names, extra fields and oversized code before staging', async (t) => {
	const { release, store } = await fixture(t);
	const signed = release(1);
	const other = generateKeyPairSync('ed25519');
	const wrongType = generateKeyPairSync('ec', { namedCurve: 'P-256' });
	assert.throws(() => signUpdate(signed, wrongType.privateKey), /Ed25519/u);
	for (const change of [
		{ code: 'different' }, { code: 'x'.repeat(8 * 1024 * 1024 + 1) }, { id: 'other' }, { id: '../chat' },
		{ version: 2 }, { version: 0 }, { version: 1.5 }, { version: Number.MAX_SAFE_INTEGER + 1 },
		{ api: 2 }, { url: 'extra' }, { signature: signed.signature.slice(0, -1) },
	]) await assert.rejects(store.install({ ...signed, ...change }));
	await assert.rejects(store.install(signUpdate(signed, other.privateKey)), /signature/u);
	assert.deepEqual(await store.active(), {});
	assert.deepEqual(await store.pending(), {});
	assert.equal(await store.highest('chat'), 0);
});

test('staging survives a restart, and activation, rollback and replay protection are per module', async (t) => {
	const { release, store, open } = await fixture(t);
	await Promise.all([store.install(release(2)), open().install(release(2)), store.install(release(8, 'editor'))]);
	assert.deepEqual(await store.active(), {});
	const restarted = open();
	assert.deepEqual(await restarted.pending(), { chat: 2, editor: 8 });
	await assert.rejects(restarted.install(release(2, 'chat', 'other')), { code: 'UPDATE_STALE' });
	await assert.rejects(restarted.install(release(1)), { code: 'UPDATE_STALE' });
	assert.equal(await restarted.activate('chat', 2), 2);
	assert.equal(await restarted.activate('chat', 2), 2);
	await store.activate('editor', 8);
	assert.deepEqual(await store.pending(), {});
	await store.install(release(3));
	await store.activate('chat', 3);
	assert.equal(await restarted.previous('chat'), 2);
	assert.deepEqual(await restarted.active(), { chat: 3, editor: 8 });
	assert.equal(await restarted.rollback('chat'), 2);
	assert.equal(await store.highest('chat'), 3);
	await assert.rejects(store.install(release(3)), { code: 'UPDATE_STALE' });
	await assert.rejects(store.activate('chat', 3), { code: 'UPDATE_STALE' });
	assert.deepEqual(await store.active(), { chat: 2, editor: 8 });
	await store.install(release(4));
	await store.activate('chat', 4);
	assert.equal(await store.previous('chat'), 2);
	assert.equal(await store.rollback('chat'), 2);
	assert.equal(await store.rollback('chat'), 0);
	assert.deepEqual(await restarted.active(), { editor: 8 });
	assert.equal(await restarted.highest('chat'), 4);
});

test('only the agent is compressed, signed in transport form and decoded after verification under a separate source cap', async (t) => {
	const { release, store, privateKey } = await fixture(t);
	const id = 'agent-host';
	const source = '\ufeffexport default "✅" /*' + 'x'.repeat(9 * 1024 * 1024) + '*/';
	assert.throws(() => release(1, 'chat', source), /size/u);
	const signed = release(1, id, source);
	assert.ok(signed.code.length < 8 * 1024 * 1024);
	await assert.rejects(store.install({ ...signed, code: 'not data' }), /signature/u);
	await store.install(signed);
	assert.deepEqual(await store.read(id, 1), signed);
	assert.ok(await store.source(id, 1) === source);
	await store.install(release(1));
	assert.equal(await store.source('chat', 1), 'export default 1');
	const tooBig = 'x'.repeat(32 * 1024 * 1024 + 1);
	assert.throws(() => release(2, id, tooBig), /size/u);
	// Even a publisher outside this CLI cannot cause unbounded decompression.
	const body = { id, version: 2, api: 1, code: gzipSync(tooBig).toString('base64') };
	const bytes = Buffer.from(JSON.stringify(['RetainNote module update', body]));
	await store.install({ ...body, signature: sign(null, bytes, privateKey).toString('base64') });
	await assert.rejects(store.source(id, 2), { code: 'ERR_BUFFER_TOO_LARGE' });
});

test('only the newest pending version survives reconnect and rejecting it cannot drop a working module', async (t) => {
	const { release, store, open } = await fixture(t);
	await store.install(release(1));
	await store.activate('chat', 1);
	await store.install(release(2));
	await open().install(release(3));
	assert.deepEqual(await store.pending(), { chat: 3 });
	await assert.rejects(store.activate('chat', 2), { code: 'UPDATE_STALE' });
	assert.equal(await store.reject('chat', 1), false);
	assert.equal(await store.reject('chat', 4), false);
	assert.equal(await store.reject('chat', 3), true);
	assert.equal(await store.reject('chat', 3), false);
	assert.deepEqual(await open().pending(), {});
	await assert.rejects(open().install(release(3)), { code: 'UPDATE_STALE' });
	await assert.rejects(open().activate('chat', 3), { code: 'UPDATE_STALE' });
	assert.deepEqual(await store.active(), { chat: 1 });
	assert.equal(await store.highest('chat'), 3);
});

test('disk code is reverified and bound to its module and version on read, activation and rollback', async (t) => {
	const { DatabaseSync } = await import('node:sqlite');
	const { dir, store, release } = await fixture(t);
	await store.install(release(1));
	await store.activate('chat', 1);
	await store.install(release(2));
	function replace(version, body) {
		const db = new DatabaseSync(join(dir, 'modules.sqlite'));
		try {
			db.prepare('UPDATE modules SET envelope = ? WHERE id = ? AND version = ?').run(JSON.stringify(body), 'chat', version);
		} finally {
			db.close();
		}
	}
	replace(2, { ...release(2), code: 'other' });
	await assert.rejects(store.read('chat', 2), /signature/u);
	await assert.rejects(store.activate('chat', 2), /signature/u);
	assert.deepEqual(await store.active(), { chat: 1 });
	replace(2, release(2, 'other'));
	await assert.rejects(store.read('chat', 2), /Mismatched/u);
	replace(2, release(1));
	await assert.rejects(store.read('chat', 2), /Mismatched/u);
	replace(2, release(2));
	await store.activate('chat', 2);
	replace(1, { ...release(1), signature: '' });
	await assert.rejects(store.rollback('chat'), /envelope/u);
	assert.deepEqual(await store.active(), { chat: 2 });
});
