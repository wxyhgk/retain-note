import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { atomicWriteText, watchWrites } from './atomic-write.mjs';

test('Windows replacement retries sharing failures, not unrelated errors, and never deletes the previous file', { skip: process.platform !== 'win32' }, async (t) => {
	const dir = await fs.mkdtemp(join(tmpdir(), 'note-replace-'));
	const page = join(dir, 'index.md');
	await fs.writeFile(page, 'before');
	const writes = [];
	const stop = watchWrites((file, text) => writes.push([file, text]));
	const rename = fs.rename;
	t.after(async () => {
		stop();
		t.mock.restoreAll();
		syncBuiltinESMExports();
		await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 });
	});
	let failures = ['EPERM', 'EBUSY', 'EACCES'];
	let attempts = 0;
	t.mock.method(fs, 'rename', async (from, to) => {
		if (to !== page) return rename(from, to);
		attempts++;
		if (failures.length) throw Object.assign(new Error('locked'), { code: failures.shift() });
		return rename(from, to);
	});
	syncBuiltinESMExports();
	await atomicWriteText(page, 'after');
	assert.equal(attempts, 4);
	assert.deepEqual(writes, [[page, 'after']]);
	for (const [code, count] of [['EPERM', 6], ['ENOENT', 1]]) {
		attempts = 0;
		failures = Array(10).fill(code);
		await assert.rejects(atomicWriteText(page, 'failed'), { code });
		assert.equal(attempts, count);
		assert.equal(await fs.readFile(page, 'utf8'), 'after');
		assert.deepEqual(await fs.readdir(dir), ['index.md']);
		assert.equal(writes.length, 1);
	}
});
