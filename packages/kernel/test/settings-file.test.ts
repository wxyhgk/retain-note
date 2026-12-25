import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs, { chmod, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { readSettings, STALE_LOCK, updateSettings } from '../settings-file.mjs';

const module = new URL('../settings-file.mjs', import.meta.url).href;

/** Another program changing the settings: `count` changes, each adding its own key. */
function otherProgram(path: string, name: string, count: number) {
	const code = `const { updateSettings } = await import(${JSON.stringify(module)});
for (let index = 0; index < ${count}; index += 1) await updateSettings(${JSON.stringify(path)}, (settings) => ({ ...settings, [${JSON.stringify(name)} + index]: index }));`;
	return new Promise<void>((resolve, reject) => {
		const child = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
		let said = '';
		child.stderr.on('data', (text) => { said += text; });
		child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(said))));
	});
}

/** A pid no program has (one that ran and is gone). */
function gonePid() {
	return new Promise<number>((resolve) => {
		const child = spawn(process.execPath, ['-e', '']);
		child.on('exit', () => resolve(child.pid!));
	});
}

async function file(t: { after(fn: () => unknown): void }) {
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-settings-'));
	t.after(() => rm(folder, { recursive: true, force: true }));
	return join(folder, '.retainnote-settings.json');
}

test('changes made at once each keep the others’', async (t) => {
	const path = await file(t);
	await writeFile(path, JSON.stringify({ ai: { apiKey: 'k' } }));
	await chmod(path, 0o644);
	await Promise.all([
		updateSettings(path, (settings) => ({ ...settings, driveRoot: '/d' })),
		updateSettings(path, (settings) => ({ ...settings, computeHosts: [] })),
		updateSettings(path, (settings) => {
			settings.plugins = { disabled: ['x'] };
		}),
	]);
	assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), { ai: { apiKey: 'k' }, driveRoot: '/d', computeHosts: [], plugins: { disabled: ['x'] } });
	// Windows stat synthesizes the permission bits from the read-only attribute.
	await t.test('the settings file has owner-only POSIX permissions', { skip: process.platform === 'win32' }, async () => {
		assert.equal((await stat(path)).mode & 0o777, 0o600);
	});
});

test('Windows retries only the final settings replacement and preserves the file on persistent failure', { skip: process.platform !== 'win32' }, async (t) => {
	const path = await file(t);
	await writeFile(path, '{"keep":true}');
	const original = fs.rename;
	let attempts = 0;
	let changes = 0;
	const rename = t.mock.method(fs, 'rename', async (from: string, to: string) => {
		if (to !== path) return original(from, to);
		attempts++;
		assert.ok(existsSync(path + '.lock'));
		if (attempts !== 3) throw Object.assign(new Error('in use'), { code: 'EPERM' });
		return original(from, to);
	});
	syncBuiltinESMExports();
	try {
		await updateSettings(path, settings => ({ ...settings, changed: ++changes }));
		assert.equal(changes, 1);
		assert.equal(attempts, 3);
		await assert.rejects(updateSettings(path, () => ({ lost: true })), { code: 'EPERM' });
		assert.deepEqual(await readSettings(path), { keep: true, changed: 1 });
		assert.deepEqual(await readdir(dirname(path)), ['.retainnote-settings.json']);
	} finally {
		rename.mock.restore();
		syncBuiltinESMExports();
	}
});

test('a file that cannot be read is not written over; read, it is nothing', async (t) => {
	const path = await file(t);
	await writeFile(path, '{"ai": {"apiKey": "k"');
	await assert.rejects(updateSettings(path, (settings) => ({ ...settings, driveRoot: '/d' })), /不是有效的 JSON/u);
	assert.equal(await readFile(path, 'utf8'), '{"ai": {"apiKey": "k"');
	assert.deepEqual(await readSettings(path), {});
	// Missing: the first change makes it.
	await rm(path);
	await updateSettings(path, () => ({ agents: {} }));
	assert.deepEqual(await readSettings(path, { strict: true }), { agents: {} });
});

test('changes by programs of their own at once each keep the others’', async (t) => {
	const path = await file(t);
	await writeFile(path, JSON.stringify({ ai: { apiKey: 'k' } }));
	await Promise.all([otherProgram(path, 'a', 25), otherProgram(path, 'b', 25), otherProgram(path, 'c', 25)]);
	const settings = JSON.parse(await readFile(path, 'utf8'));
	assert.equal(settings.ai.apiKey, 'k');
	for (const name of ['a', 'b', 'c']) for (let index = 0; index < 25; index += 1) assert.equal(settings[name + index], index, name + index);
	// No lock, and nothing half-written, left beside it.
	assert.deepEqual(await readdir(dirname(path)), ['.retainnote-settings.json']);
});

test('a change waits for another program’s, and goes on once it is over', async (t) => {
	const path = await file(t);
	// Held by a program that runs (this one), just now.
	await writeFile(`${path}.lock`, `${process.pid} other\n`);
	let done = false;
	const change = updateSettings(path, () => ({ driveRoot: '/d' })).then(() => { done = true; });
	await new Promise((resolve) => setTimeout(resolve, 150));
	assert.equal(done, false);
	await rm(`${path}.lock`);
	await change;
	assert.deepEqual(await readSettings(path), { driveRoot: '/d' });
});

test('a lock left behind (its program gone, or long ago) is taken away', async (t) => {
	const path = await file(t);
	await writeFile(`${path}.lock`, `${await gonePid()} gone\n`);
	await updateSettings(path, () => ({ driveRoot: '/d' }));
	assert.equal(existsSync(`${path}.lock`), false);
	// Of a program that runs, but older than any change takes.
	await writeFile(`${path}.lock`, `${process.pid} stuck\n`);
	const long = (Date.now() - STALE_LOCK - 1000) / 1000;
	await utimes(`${path}.lock`, long, long);
	await updateSettings(path, (settings) => ({ ...settings, agents: {} }));
	assert.deepEqual(await readSettings(path), { driveRoot: '/d', agents: {} });
	assert.equal(existsSync(`${path}.lock`), false);
});
