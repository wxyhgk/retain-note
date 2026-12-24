import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createSendReceipts } from './send-receipts.mjs';

async function fixture(t) {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-sends-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	return join(root, 'blog');
}

test('concurrent prompts and a lost reply replay one receipt across instances without saving the prompt', async (t) => {
	const blog = await fixture(t);
	let now = Date.now();
	const once = createSendReceipts(blog, () => now);
	const body = { text: 'private question', files: ['attachment.txt'], requestId: 'a-1' };
	let accepted = 0;
	const accept = async () => ({ seq: ++accepted });
	const calls = Array.from({ length: 20 }, () => once('c', 'prompt', body, accept));
	await assert.rejects(once('c', 'prompt', { ...body, text: 'edited' }, accept), { statusCode: 409 });
	for (const value of await Promise.all(calls)) assert.deepEqual(value, { seq: 1 });
	const restart = createSendReceipts(blog, () => now);
	assert.deepEqual(await restart('c', 'prompt', body, accept), { seq: 1 });
	await assert.rejects(restart('c', 'prompt', { ...body, files: [] }, accept), { statusCode: 409 });
	const folder = join(blog, '..', '.retainnote-cache', 'send-receipts');
	const files = await readdir(folder);
	assert.equal(files.length, 1);
	assert.doesNotMatch(await readFile(join(folder, files[0]), 'utf8'), /private question|attachment\.txt/);
	assert.deepEqual(await once('c', 'steer', body, accept), { seq: 2 });
	assert.deepEqual(await once('other', 'prompt', body, accept), { seq: 3 });
	now += 8 * 86400000;
	assert.deepEqual(await once('c', 'prompt', body, accept), { seq: 4 });
});

test('an accepted send survives a receipt write failure in the running process', async (t) => {
	const blog = await fixture(t);
	const once = createSendReceipts(blog);
	const folder = join(blog, '..', '.retainnote-cache', 'send-receipts');
	const body = { text: 'prompt', requestId: 'lost-write' };
	let attempts = 0;
	const send = (input) => once('c', 'prompt', input, async () => {
		// A directory at the ledger path makes its atomic rename fail after acceptance.
		const lock = (await readdir(folder)).find(name => name.endsWith('.json.lock'));
		await mkdir(join(folder, lock.slice(0, -5)));
		return { id: ++attempts };
	});
	assert.deepEqual(await send(body), { id: 1 });
	assert.deepEqual(await send(body), { id: 1 });
	await assert.rejects(send({ ...body, text: 'different' }), { statusCode: 409 });
	assert.equal(attempts, 1);
});

test('failed attempts can be retried, legacy prompts remain independent and invalid ids fail early', async (t) => {
	const once = createSendReceipts(await fixture(t));
	let attempts = 0;
	const accept = async () => {
		if (++attempts === 1) throw new Error('unavailable');
		return attempts;
	};
	const send = (requestId) => once('c', 'prompt', { requestId }, accept);
	for (const invalid of [null, '', 'a/b', 5, 'x'.repeat(129)]) await assert.rejects(send(invalid), { statusCode: 400 });
	await assert.rejects(send('a'), /unavailable/);
	assert.equal(await send('a'), 2);
	assert.equal(await send('a'), 2);
	assert.equal(await send(), 3);
	assert.equal(await send(), 4);
});
