import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';

import { configuredNotes, fastEnvironment, parseReadyUrl, readLoginPath, resolveNodeExecutable, startupNavigation, waitForReadyLine } from './startup.ts';

test('parses only local RetainNote readiness URLs', () => {
	assert.equal(parseReadyUrl('RetainNote: http://localhost:4321/retainnote')?.href, 'http://localhost:4321/retainnote');
	assert.equal(parseReadyUrl('RetainNote: https://127.0.0.1:4321/retainnote')?.hostname, '127.0.0.1');
	assert.equal(parseReadyUrl('Vite ready'), null);
	assert.equal(parseReadyUrl('RetainNote: https://example.com/retainnote'), null);
	assert.equal(parseReadyUrl('RetainNote: file:///tmp/retainnote'), null);
});

test('fast environment adds common node and tool paths and the cached login PATH', () => {
	const environment = fastEnvironment({ HOME: '/home/test', PATH: '/bin' }, '/custom/node/bin:/custom/tool/bin');
	assert.deepEqual(environment.PATH?.split(delimiter), [
		join('/home/test', '.local/bin'), join('/home/test', '.cargo/bin'), join('/home/test', '.volta/bin'), join('/home/test', '.asdf/shims'),
		join('/home/test', '.nvm/current/bin'), '/opt/homebrew/bin', '/usr/local/bin',
		// The cached PATH is split on this platform's delimiter; a POSIX-style one is a single entry on Windows.
		...(process.platform === 'win32' ? ['/custom/node/bin:/custom/tool/bin'] : ['/custom/node/bin', '/custom/tool/bin']), '/bin',
	]);
});

test('node resolution prefers stable locations, then searches PATH', async (t) => {
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-node-path-'));
	t.after(() => rm(folder, { recursive: true, force: true }));
	const bin = join(folder, 'bin');
	await mkdir(bin);
	const node = join(bin, 'node');
	await writeFile(node, '', { mode: 0o755 });
	const stable = ['/opt/homebrew/bin/node', '/usr/local/bin/node'].find(existsSync) ?? null;
	assert.equal(resolveNodeExecutable({ PATH: bin }), stable ?? node);
	assert.equal(resolveNodeExecutable({ PATH: '' }), stable);
});

test('login PATH lookup is asynchronous and returns PATH only', async () => {
	let spawnReturned = false;
	const value = await readLoginPath('/fake/shell', { PATH: '/base' }, 1000, (_command, args) => {
		spawnReturned = true;
		const child = new EventEmitter() as EventEmitter & { stdout: PassThrough; kill(): void };
		child.stdout = new PassThrough();
		child.kill = () => {};
		queueMicrotask(() => {
			const marker = /retainnote-login-path-[a-f0-9-]+/u.exec(String(args[1] ?? ''))?.[0];
			assert.ok(marker, String(args[2] ?? 'no command'));
			child.stdout.end(`shell startup noise\0${marker}\0/custom/node/bin:/bin`, () => child.emit('close', 0));
		});
		return child as never;
	});
	assert.equal(spawnReturned, true);
	assert.equal(value, '/custom/node/bin:/bin');
});

test('resolves server readiness from stdout and rejects process exit or timeout', async () => {
	const child = new EventEmitter() as EventEmitter & { exitCode: number | null; signalCode: NodeJS.Signals | null };
	child.exitCode = null;
	child.signalCode = null;
	const output = new PassThrough();
	const ready = waitForReadyLine(child as never, output, 1000);
	output.write('development server started\nRetainNote: http://localhost:4321/retainnote\n');
	assert.equal((await ready).href, 'http://localhost:4321/retainnote');

	const exited = new EventEmitter() as EventEmitter & { exitCode: number | null; signalCode: NodeJS.Signals | null };
	exited.exitCode = null;
	exited.signalCode = null;
	const exitedOutput = new PassThrough();
	const failed = waitForReadyLine(exited as never, exitedOutput, 1000);
	exited.emit('exit', 1, null);
	await assert.rejects(failed, /服务器退出/u);
	const alreadyExited = new EventEmitter() as EventEmitter & { exitCode: number | null; signalCode: NodeJS.Signals | null };
	alreadyExited.exitCode = 1;
	alreadyExited.signalCode = null;
	await assert.rejects(waitForReadyLine(alreadyExited as never, new PassThrough(), 1000), /服务器退出/u);

	const slow = new EventEmitter() as EventEmitter & { exitCode: number | null; signalCode: NodeJS.Signals | null };
	slow.exitCode = null;
	slow.signalCode = null;
	await assert.rejects(waitForReadyLine(slow as never, new PassThrough(), 10), /启动/u);
});

test('an early server waits for the placeholder navigation and its status script to finish', async () => {
	const navigate = startupNavigation();
	const calls: string[] = [];
	let release!: () => void;
	const page = new Promise<void>((resolve) => { release = resolve; });
	const loading = navigate(async () => {
		calls.push('placeholder');
		await page;
		calls.push('message');
	});
	const ready = navigate(async () => { calls.push('workspace'); });
	await Promise.resolve();
	assert.deepEqual(calls, ['placeholder']);
	release();
	await Promise.all([loading, ready]);
	assert.deepEqual(calls, ['placeholder', 'message', 'workspace']);
});

test('a cancelled load stays visible to its caller and does not block retry', async () => {
	const navigate = startupNavigation();
	const failed = navigate(async () => { throw new Error('aborted'); });
	let loaded = false;
	const retry = navigate(async () => { loaded = true; });
	await assert.rejects(failed, /aborted/);
	await retry;
	assert.ok(loaded);
});

test('an installed app opens the notes its user data folder names, and says so when they are not there', async (t) => {
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-notes-'));
	t.after(() => rm(folder, { recursive: true, force: true }));
	const file = join(folder, '.retainnote-local.json');
	assert.equal(configuredNotes(folder), null);
	const notes = join(folder, 'my notes');
	await writeFile(file, JSON.stringify({ notes }));
	assert.throws(() => configuredNotes(folder), /找不到笔记文件夹/u);
	assert.equal(existsSync(notes), false);
	await mkdir(notes);
	assert.equal(configuredNotes(folder), notes);
	await writeFile(file, JSON.stringify({ notes: 'my notes' }));
	assert.equal(configuredNotes(folder), notes);
	await writeFile(file, '{}');
	assert.equal(configuredNotes(folder), null);
	await writeFile(file, '{"notes": ""}');
	assert.throws(() => configuredNotes(folder), /设置不对/u);
	await writeFile(file, '{');
	assert.throws(() => configuredNotes(folder), /读不出来/u);
});
