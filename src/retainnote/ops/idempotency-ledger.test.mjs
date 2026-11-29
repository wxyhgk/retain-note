import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { IdempotencyLedger, idempotencyUuid } from './idempotency-ledger.mjs';

test('idempotency records survive a new ledger instance and serialize concurrent writes', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-mcp-idempotency-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const file = join(root, '.retainnote-cache', 'ledger.json');
	const first = new IdempotencyLedger(file);
	const second = new IdempotencyLedger(file);
	let writes = 0;
	const action = async () => {
		writes += 1;
		await new Promise((resolve) => setTimeout(resolve, 25));
		return { uri: `note://${idempotencyUuid('key-1', 'notes.create')}`, slug: 'note-one' };
	};
	const [left, right] = await Promise.all([
		first.run('key-1', 'notes.create', { title: 'same' }, action),
		second.run('key-1', 'notes.create', { title: 'same' }, action),
	]);
	assert.deepEqual(left, right);
	assert.equal(writes, 1);
	const restarted = new IdempotencyLedger(file);
	assert.deepEqual(await restarted.run('key-1', 'notes.create', { title: 'same' }, action), left);
	assert.equal(writes, 1);
	await assert.rejects(restarted.run('key-1', 'notes.create', { title: 'different' }, action), (error) => error.code === 'IDEMPOTENCY_KEY_REUSED' && error.statusCode === 409);
	assert.equal(writes, 1);
	assert.equal(JSON.parse(await readFile(file, 'utf8')).records['key-1'].result.uri, left.uri);
});

test('a failed idempotent action can be retried without storing a false success', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-mcp-idempotency-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const ledger = new IdempotencyLedger(join(root, 'ledger.json'));
	await assert.rejects(ledger.run('retry', 'notes.update', { uri: 'note://x' }, async () => { throw new Error('transient'); }), /transient/u);
	assert.deepEqual(await ledger.run('retry', 'notes.update', { uri: 'note://x' }, async () => ({ ok: true })), { ok: true });
});
