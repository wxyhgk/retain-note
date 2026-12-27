import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import os, { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ProgramLockBusyError, withProgramLock } from './program-lock.mjs';

const module = new URL('./program-lock.mjs', import.meta.url).href;

async function folder(t) {
	const path = await mkdtemp(join(tmpdir(), 'program-lock-'));
	t.after(() => rm(path, { recursive: true, force: true }));
	return path;
}

/** A program running `body` with the lock's module, `path` and `folder` at hand; resolves with what it printed. */
function program(folder, body) {
	const code = `import { withProgramLock } from ${JSON.stringify(module)}; import fs from 'node:fs/promises'; const folder = ${JSON.stringify(folder)}; const path = folder + '/a.lock'; ${body}`;
	const child = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
	let out = '';
	child.stdout.on('data', (chunk) => { out += chunk; });
	return Object.assign(new Promise((done) => child.on('exit', () => done(out))), { child });
}

/** A process that is no more: its number. */
async function goneProcess() {
	const child = spawn(process.execPath, ['-e', '']);
	await new Promise((done) => child.on('exit', done));
	return child.pid;
}

const left = (pid, more = {}) => JSON.stringify({ pid, thread: 0, host: hostname(), process: 'other', token: '11111111-1111-4111-8111-111111111111', ...more });
/** The computer started `seconds` ago, as this process is told: a test's machine may have been up for a minute only. */
function startedAgo(t, seconds) {
	t.mock.method(os, 'uptime', () => seconds);
	syncBuiltinESMExports();
	t.after(() => {
		t.mock.restoreAll();
		syncBuiltinESMExports();
	});
}

const locksIn = async (folder) => (await readdir(folder)).filter((name) => name.includes('.lock'));

test('one at a time in this process, in the order asked, and nothing left behind', async (t) => {
	const root = await folder(t);
	const path = join(root, 'locks', 'a.lock');
	const said = [];
	await Promise.all([1, 2, 3].map((n) => withProgramLock(path, async () => {
		said.push(`in ${n}`);
		await new Promise((done) => setTimeout(done, 5));
		said.push(`out ${n}`);
	})));
	assert.deepEqual(said, ['in 1', 'out 1', 'in 2', 'out 2', 'in 3', 'out 3']);
	assert.deepEqual(await readdir(join(root, 'locks')), ['.gitignore']);
	await assert.rejects(withProgramLock(path, () => { throw new Error('no'); }), /no/u);
	assert.equal(await withProgramLock(path, () => 'free again'), 'free again');
});

test('several programs starting on one dead lock: never two holders, every change kept', { timeout: 60_000 }, async (t) => {
	const root = await folder(t);
	await writeFile(join(root, 'count'), '0');
	const pid = await goneProcess();
	// Each leaves its lock dead now and then, as a program killed would: the next one has to take it away.
	const body = `
		while (Date.now() < Number(process.env.START ?? 0)) {}
		for (let i = 0; i < 40; i++) {
			await withProgramLock(path, async () => {
				await fs.writeFile(folder + '/in', '', { flag: 'wx' }).catch(() => console.log('two holders'));
				const n = Number(await fs.readFile(folder + '/count', 'utf8'));
				await fs.writeFile(folder + '/count', String(n + 1));
				await fs.rm(folder + '/in');
				if (i % 4 === 0) await fs.writeFile(path, JSON.stringify({ pid: ${pid}, thread: 0, host: ${JSON.stringify(hostname())}, process: 'x', token: crypto.randomUUID() }));
			}, { wait: 30000 }).catch((error) => console.log(error.name));
		}`;
	// The holder deletes the file as it leaves; left dead for the first ones to meet all at once.
	await writeFile(join(root, 'a.lock'), left(pid));
	const said = await Promise.all(Array.from({ length: 6 }, () => program(root, body)));
	assert.deepEqual(said, ['', '', '', '', '', '']);
	assert.equal(await readFile(join(root, 'count'), 'utf8'), '240');
	assert.deepEqual(await locksIn(root), []);
});

test('a program killed while holding: the next one goes on', async (t) => {
	const root = await folder(t);
	const holder = program(root, `await withProgramLock(path, () => { console.log('held'); return new Promise(() => setInterval(() => {}, 1000)); });`);
	await new Promise((done) => holder.child.stdout.once('data', done));
	await assert.rejects(withProgramLock(join(root, 'a.lock'), () => {}, { wait: 100 }), ProgramLockBusyError);
	holder.child.kill('SIGKILL');
	await holder;
	assert.equal(await withProgramLock(join(root, 'a.lock'), () => 'in'), 'in');
	assert.deepEqual(await locksIn(root), []);
});

test('a holder still running is never robbed, however old its lock; one from before is', async (t) => {
	startedAgo(t, 24 * 60 * 60);
	const root = await folder(t);
	const path = join(root, 'a.lock');
	const enter = () => withProgramLock(path, () => 'in', { wait: 60 });
	const old = (minutes) => utimes(path, new Date(), new Date(Date.now() - minutes * 60_000));

	// The process that started this one: running, and its lock five minutes old.
	await writeFile(path, left(process.ppid));
	await old(5);
	await assert.rejects(enter(), ProgramLockBusyError);
	assert.equal(await readFile(path, 'utf8'), left(process.ppid));

	// Another computer's (a synced folder): nobody can look its process up, only see whether it gives signs of life.
	await writeFile(path, left(1, { host: 'elsewhere' }));
	await assert.rejects(enter(), ProgramLockBusyError);
	await old(20);
	assert.equal(await enter(), 'in');

	// This process's number, but not this process: an earlier one's.
	await writeFile(path, left(process.pid));
	assert.equal(await enter(), 'in');

	// Cut off while it was made.
	await writeFile(path, '');
	await assert.rejects(enter(), ProgramLockBusyError);
	await old(1);
	assert.equal(await enter(), 'in');
});

test('one that ended while taking a dead lock away holds nobody up', async (t) => {
	const root = await folder(t);
	const pid = await goneProcess();
	await writeFile(join(root, 'a.lock'), left(pid));
	await writeFile(join(root, 'a.lock.11111111'), left(pid, { token: '22222222-2222-4222-8222-222222222222' }));
	assert.equal(await withProgramLock(join(root, 'a.lock'), () => 'in'), 'in');
	assert.deepEqual(await locksIn(root), []);
});

test('a lock from before the computer started is dead, whoever has its process number now', async (t) => {
	startedAgo(t, 2 * 60);
	const path = join(await folder(t), 'a.lock');
	const at = (minutes) => utimes(path, new Date(), new Date(Date.now() - minutes * 60_000));
	await writeFile(path, left(process.ppid));
	await at(1);
	await assert.rejects(withProgramLock(path, () => {}, { wait: 60 }), ProgramLockBusyError);
	await at(5);
	assert.equal(await withProgramLock(path, () => 'in'), 'in');
});
