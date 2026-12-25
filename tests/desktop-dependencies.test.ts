import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('the workspace and desktop installer do not resolve deprecated dependencies', async () => {
	for (const file of ['../package-lock.json', '../tools/retainnote-electron/package-lock.json']) {
		const lock = JSON.parse(await readFile(new URL(file, import.meta.url), 'utf8'));
		const deprecated = Object.entries<{ deprecated?: string }>(lock.packages)
			.filter(([, entry]) => entry.deprecated).map(([path]) => path);
		assert.deepEqual(deprecated, [], file);
	}
});

test('fetch-blob uses the Node DOMException when a file changes after capture', async (t) => {
	const require = createRequire(import.meta.url);
	const from = createRequire(require.resolve('fetch-blob/from.js'));
	assert.equal(from('node-domexception'), globalThis.DOMException);
	const { fileFrom } = await import('fetch-blob/from.js');
	const root = await mkdtemp(join(tmpdir(), 'retainnote-file-'));
	t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }));
	const path = join(root, 'sample.txt');
	await writeFile(path, 'hello');
	const file = await fileFrom(path);
	assert.equal(await file.text(), 'hello');
	const changed = new Date(file.lastModified + 10_000);
	await utimes(path, changed, changed);
	await assert.rejects(file.text(), (error: unknown) =>
		error instanceof DOMException && error.name === 'NotReadableError');
});
