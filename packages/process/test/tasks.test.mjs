import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { Tasks, commandWords, loginShell, runProgram, stopAllPrograms } from '../tasks.mjs';

const over = (tasks, id) => new Promise((resolve) => {
	const check = () => (tasks.get(id).state !== 'running' ? resolve(tasks.get(id)) : setTimeout(check, 10));
	check();
});

test('a task runs a program, its output in its log and to who follows it; what it returns is its result', async (t) => {
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-tasks-'));
	t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
	const tasks = new Tasks();
	const events = [];
	tasks.subscribe((event) => events.push(event));
	const task = tasks.start({ kind: 'test', title: '写一个文件', slug: 'note' }, async ({ log, signal }) => {
		// The words reach the program as they are: nothing in them is run.
		await runProgram(['/bin/sh', '-c', 'printf "%s|" "$@"; echo; printf done > out.txt', 'sh', 'a b', '$(echo no)', '"quoted"'], { cwd: folder, log, signal, shell: '/bin/sh' });
		return { file: 'out.txt' };
	});
	const done = await over(tasks, task.id);
	assert.equal(done.state, 'done');
	assert.equal(done.log, 'a b|$(echo no)|"quoted"|\n');
	assert.deepEqual(done.result, { file: 'out.txt' });
	assert.equal(await readFile(join(folder, 'out.txt'), 'utf8'), 'done');
	assert.equal(events[0].task.state, 'running');
	assert.equal(events.at(-1).task.state, 'done');
	assert.equal(events.filter((event) => event.type === 'log').map((event) => event.text).join(''), done.log);
	assert.equal(tasks.list()[0].id, task.id);
	assert.equal('log' in tasks.list()[0], false);
});

test('task history survives restart and an unfinished task is marked interrupted without rerunning', async (t) => {
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-tasks-history-'));
	t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
	const stateFile = join(folder, 'tasks.json');
	let runs = 0;
	const first = new Tasks({ stateFile });
	await first.ready;
	const completed = first.start({ kind: 'test', title: '已完成' }, async ({ log }) => {
		log('finished\n');
		return { output: 'result' };
	});
	assert.equal((await over(first, completed.id)).state, 'done');
	const pending = first.start({ kind: 'test', title: '不要重跑', slug: 'note' }, async ({ log, signal }) => {
		runs += 1;
		log('started\n');
		return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true }));
	});
	while (runs === 0) await new Promise((resolve) => setTimeout(resolve, 5));
	await first.flush();

	const recovered = new Tasks({ stateFile });
	await recovered.ready;
	const task = recovered.get(pending.id);
	assert.equal(task.state, 'interrupted');
	assert.match(task.error, /不会自动重新执行/u);
	assert.equal(task.log, 'started\n');
	assert.equal(recovered.get(completed.id).state, 'done');
	assert.deepEqual(recovered.get(completed.id).result, { output: 'result' });
	assert.equal(recovered.get(completed.id).log, 'finished\n');
	assert.equal(runs, 1);
	await recovered.flush();

	const afterSecondRestart = new Tasks({ stateFile });
	await afterSecondRestart.ready;
	assert.equal(afterSecondRestart.get(pending.id).state, 'interrupted');
	assert.equal(runs, 1);
	first.cancel(pending.id);
	await over(first, pending.id);
	await first.flush();
});

test('missing or corrupt task history does not prevent task service startup', async (t) => {
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-tasks-invalid-'));
	t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
	const stateFile = join(folder, 'tasks.json');
	const missing = new Tasks({ stateFile });
	await missing.ready;
	assert.deepEqual(missing.list(), []);
	await writeFile(stateFile, '{ broken');
	const warnings = [];
	const corrupt = new Tasks({ stateFile, warn: (message) => warnings.push(message) });
	await corrupt.ready;
	assert.deepEqual(corrupt.list(), []);
	assert.equal(warnings.length, 1);
	assert.match(warnings[0], /invalid JSON/u);
	assert.equal(await readFile(stateFile, 'utf8'), '{ broken');
	const task = corrupt.start({ kind: 'test', title: '不覆盖坏文件' }, async () => 'ok');
	await over(corrupt, task.id);
	assert.equal(await readFile(stateFile, 'utf8'), '{ broken');
});

test('a task cancelled stops what it runs; one that fails says why', async () => {
	const tasks = new Tasks();
	const long = tasks.start({ kind: 'test', title: '很久' }, ({ log, signal }) => runProgram(['/bin/sh', '-c', 'echo started; sleep 30'], { cwd: tmpdir(), log, signal, shell: '/bin/sh' }));
	while (!tasks.get(long.id).log) await new Promise((resolve) => setTimeout(resolve, 10));
	const at = Date.now();
	assert.equal(tasks.cancel(long.id), true);
	assert.equal((await over(tasks, long.id)).state, 'cancelled');
	assert.ok(Date.now() - at < 5000);
	assert.equal(tasks.cancel(long.id), false);

	const failing = tasks.start({ kind: 'test', title: '出错' }, ({ log, signal }) => runProgram(['/bin/sh', '-c', 'echo oops >&2; exit 3'], { cwd: tmpdir(), log, signal, shell: '/bin/sh' }));
	const failed = await over(tasks, failing.id);
	assert.equal(failed.state, 'failed');
	assert.equal(failed.error, '退出码 3');
	assert.equal(failed.log, 'oops\n');
});

test('a command line is split as a shell would, nothing in it run', () => {
	assert.deepEqual(commandWords(`claude -p --settings '{"sandbox":{"enabled":true}}' {prompt}`), ['claude', '-p', '--settings', '{"sandbox":{"enabled":true}}', '{prompt}']);
	assert.deepEqual(commandWords('codex exec -c sandbox_mode="workspace-write" "a \\"b\\"" c\\ d'), ['codex', 'exec', '-c', 'sandbox_mode=workspace-write', 'a "b"', 'c d']);
	assert.deepEqual(commandWords("''"), ['']);
	// In double quotes a backslash escapes only what sh says; a full-width space is a character, not a gap.
	assert.deepEqual(commandWords('run "C:\\x" "\\$HOME" 甲\u3000乙'), ['run', 'C:\\x', '$HOME', '甲\u3000乙']);
	assert.throws(() => commandWords('pi "open'), /引号/u);
});

test('a program that will not stop is killed after a while; all of them end with the server', async () => {
	const tasks = new Tasks();
	const stubborn = tasks.start({ kind: 'test', title: '不肯停' }, ({ log, signal }) =>
		runProgram(['/bin/sh', '-c', "trap '' TERM; echo started; sleep 30"], { cwd: tmpdir(), log, signal, shell: '/bin/sh', grace: 200 }),
	);
	while (!tasks.get(stubborn.id).log) await new Promise((resolve) => setTimeout(resolve, 10));
	const at = Date.now();
	tasks.cancel(stubborn.id);
	assert.equal((await over(tasks, stubborn.id)).state, 'cancelled');
	assert.ok(Date.now() - at < 3000);

	const left = tasks.start({ kind: 'test', title: '还在跑' }, ({ log, signal }) => runProgram(['/bin/sh', '-c', 'echo started; sleep 30'], { cwd: tmpdir(), log, signal, shell: '/bin/sh' }));
	while (!tasks.get(left.id).log) await new Promise((resolve) => setTimeout(resolve, 10));
	stopAllPrograms();
	const ended = await over(tasks, left.id);
	assert.equal(ended.state, 'failed');
	assert.match(ended.error, /SIGTERM|退出码/u);

	// One that the stop does not end (as when bash loses it, starting the program) is killed after its grace.
	const deaf = tasks.start({ kind: 'test', title: '没听见' }, ({ log, signal }) =>
		runProgram(['/bin/sh', '-c', "trap '' TERM; echo started; sleep 30"], { cwd: tmpdir(), log, signal, shell: '/bin/sh', grace: 200 }),
	);
	while (!tasks.get(deaf.id).log) await new Promise((resolve) => setTimeout(resolve, 10));
	const stoppedAt = Date.now();
	assert.equal(stopAllPrograms().grace, 200);
	assert.match((await over(tasks, deaf.id)).error, /SIGKILL|退出码/u);
	assert.ok(Date.now() - stoppedAt < 3000);
	// A shell that runs no `exec "$@"` (fish) has sh start programs.
	if (process.platform === 'win32') {
		assert.match(loginShell('/opt/homebrew/bin/fish'), /(?:sh\.exe|\/bin\/sh)$/u);
		assert.match(loginShell('/bin/zsh'), /(?:sh\.exe|\/bin\/zsh)$/u);
	} else {
		assert.equal(loginShell('/opt/homebrew/bin/fish'), '/bin/sh');
		assert.equal(loginShell('/bin/zsh'), '/bin/zsh');
	}
});

test('a program that will not stop is killed after the server has gone, too', { skip: process.platform === 'win32' && 'process groups are POSIX' }, async (t) => {
	// A server that starts one, says so once it runs, and exits when told. The program leads its own process group,
	// the server's only child then.
	const server = `
		import { Tasks, runProgram } from ${JSON.stringify(new URL('../tasks.mjs', import.meta.url).href)};
		new Tasks().start({ kind: 'test', title: '不肯停' }, ({ log, signal }) =>
			runProgram(['/bin/sh', '-c', "trap '' TERM; echo started; sleep 30"], { cwd: ${JSON.stringify(tmpdir())}, log: (text) => { log(text); console.log('running'); }, signal, shell: '/bin/sh', grace: 200 }));
		process.stdin.once('data', () => process.exit(0));
	`;
	const child = spawn(process.execPath, ['--input-type=module', '-e', server], { stdio: ['pipe', 'pipe', 'inherit'] });
	await new Promise((resolve) => child.stdout.once('data', resolve));
	const group = Number(execFileSync('pgrep', ['-P', String(child.pid)], { encoding: 'utf8' }).trim());
	assert.ok(group > 0);
	const alive = () => {
		try {
			return process.kill(-group, 0);
		} catch {
			return false;
		}
	};
	t.after(() => alive() && process.kill(-group, 'SIGKILL'));
	child.stdin.write('\n');
	await new Promise((resolve) => child.once('exit', resolve));
	for (let waited = 0; alive() && waited < 3000; waited += 50) await new Promise((resolve) => setTimeout(resolve, 50));
	assert.equal(alive(), false);
});
