import assert from 'node:assert/strict';
import { ChildProcess, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { lstat, mkdir, mkdtemp, readFile, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { TurnCheckpoints } from '../turn-checkpoints.mjs';

test('every Git invocation is hidden, including init and config in a brand-new chat workspace', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'turn-windows-'));
	t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }));
	const cwd = join(root, 'workspace');
	await mkdir(cwd);
	const calls = [];
	const spawn = ChildProcess.prototype.spawn;
	t.mock.method(ChildProcess.prototype, 'spawn', function (options) {
		if (options.file === 'git') {
			calls.push({ args: options.args, hidden: options.windowsHide });
			options.windowsHide = true; // Even a regressed test must not pop up a console on Windows.
		}
		return spawn.call(this, options);
	});
	const checkpoints = new TurnCheckpoints(cwd, join(root, 'cache'));
	const before = await checkpoints.take();
	await writeFile(join(cwd, 'draft.md'), 'body');
	const after = await checkpoints.take();
	await checkpoints.changes(before, after);
	assert.ok(calls.some(call => call.args.includes('init')));
	assert.ok(calls.some(call => call.args.includes('config')));
	assert.deepEqual(calls.filter(call => !call.hidden).map(call => call.args.slice(3)), []);
});

test('a turn’s changes: listed with their lines, looked at, put back; a picture changed said so, one made taken away; the RetainNote’s own copies left out', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'turn-checkpoint-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const blog = join(root, 'blog');
	await mkdir(join(blog, 'hf', 'ai', 'history'), { recursive: true });
	await mkdir(join(blog, 'hf', 'img'), { recursive: true });
	await writeFile(join(blog, 'hf', 'index.md'), '# HF\n\n第一段\n');
	await writeFile(join(blog, 'hf', 'refs.bib'), '@article{a}\n');
	await writeFile(join(blog, 'hf', 'img', 'plot.png'), 'png 1');
	await writeFile(join(blog, 'hf', 'ai', 'history', 'old.md'), 'old');
	const checkpoints = new TurnCheckpoints(blog, join(root, 'cache'));

	const before = await checkpoints.take();
	assert.match(before, /^[0-9a-f]{40}$/u);
	assert.equal(await checkpoints.take(), before, 'nothing changed: the same snapshot');

	// The turn: a paragraph added, a file made, one deleted, a picture redrawn and one drawn; the RetainNote's history too.
	await writeFile(join(blog, 'hf', 'index.md'), '# HF\n\n第一段\n\n第二段\n');
	await writeFile(join(blog, 'hf', 'opt.py'), 'print(1)\n');
	await rm(join(blog, 'hf', 'refs.bib'));
	await writeFile(join(blog, 'hf', 'img', 'plot.png'), 'png 2, larger');
	await writeFile(join(blog, 'hf', 'img', 'new.png'), 'png');
	await writeFile(join(blog, 'hf', 'ai', 'history', 'newer.md'), 'kept by the RetainNote');
	const after = await checkpoints.take();

	const changes = await checkpoints.changes(before, after);
	assert.deepEqual(changes, [
		{ path: 'hf/img/new.png', status: 'added', copied: true },
		{ path: 'hf/img/plot.png', status: 'changed', copied: false },
		{ path: 'hf/index.md', status: 'changed', copied: true, added: 2, removed: 0 },
		{ path: 'hf/opt.py', status: 'added', copied: true, added: 1, removed: 0 },
		{ path: 'hf/refs.bib', status: 'deleted', copied: true, added: 0, removed: 1 },
	]);
	assert.deepEqual(await checkpoints.texts(before, after, 'hf/index.md'), { path: 'hf/index.md', before: '# HF\n\n第一段\n', after: '# HF\n\n第一段\n\n第二段\n' });
	assert.deepEqual(await checkpoints.texts(before, after, 'hf/opt.py'), { path: 'hf/opt.py', before: null, after: 'print(1)\n' });

	// Changed again since: said so.
	await writeFile(join(blog, 'hf', 'opt.py'), 'print(2)\n');
	assert.deepEqual(await checkpoints.changedSince(after, ['hf/index.md', 'hf/opt.py']), ['hf/opt.py']);

	// All of it put back: what was made taken away, what was deleted written again; the picture changed cannot be.
	const undone = await checkpoints.restore(before, changes.map((entry) => entry.path));
	assert.deepEqual(undone.restored.sort(), ['hf/img/new.png', 'hf/index.md', 'hf/opt.py', 'hf/refs.bib']);
	assert.deepEqual(undone.failed.map((entry) => entry.path), ['hf/img/plot.png']);
	assert.equal(await readFile(join(blog, 'hf', 'index.md'), 'utf8'), '# HF\n\n第一段\n');
	assert.equal(await readFile(join(blog, 'hf', 'refs.bib'), 'utf8'), '@article{a}\n');
	assert.equal(existsSync(join(blog, 'hf', 'opt.py')), false);
	assert.equal(existsSync(join(blog, 'hf', 'img', 'new.png')), false);
	assert.equal(await readFile(join(blog, 'hf', 'ai', 'history', 'newer.md'), 'utf8'), 'kept by the RetainNote');

	// Undone too: how it was just before is a snapshot of its own.
	await checkpoints.restore(undone.before, ['hf/index.md', 'hf/opt.py']);
	assert.equal(await readFile(join(blog, 'hf', 'opt.py'), 'utf8'), 'print(2)\n');

	// A picture as it was (its size and time the same): nothing to put back.
	await writeFile(join(blog, 'hf', 'img', 'plot.png'), 'png 1');
	const stamp = new Date('2026-01-01T00:00:00Z');
	await utimes(join(blog, 'hf', 'img', 'plot.png'), stamp, stamp);
	const pinned = await checkpoints.take();
	await writeFile(join(blog, 'hf', 'index.md'), 'changed');
	assert.deepEqual((await checkpoints.restore(pinned, ['hf/img/plot.png', 'hf/index.md'])).failed, []);

	await assert.rejects(checkpoints.texts(before, after, '../etc/passwd'), /位置不对/u);
	await assert.rejects(checkpoints.changes('HEAD', after), /没有这个快照/u);
});

test('a checkpoint kept before the rename still describes files omitted from its tree', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'turn-checkpoint-upgrade-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const blog = join(root, 'blog');
	await mkdir(blog);
	const plot = join(blog, 'plot.png');
	await writeFile(plot, 'first');
	const checkpoints = new TurnCheckpoints(blog, join(root, 'cache'));
	const tree = await checkpoints.take();
	const git = (args, input) => execFileSync('git', ['--git-dir', checkpoints.gitDir, ...args], { encoding: 'utf8', input });
	const entries = git(['ls-tree', tree]);
	assert.match(entries, /\.retainnote-not-copied\.json/u);
	const previous = git(['mktree'], entries.replace('.retainnote-not-copied.json', '.previous-not-copied.json')).trim();
	assert.deepEqual(await checkpoints.changes(previous, tree), []);

	await writeFile(plot, 'second, larger');
	assert.deepEqual(await checkpoints.changes(previous, await checkpoints.take()), [
		{ path: 'plot.png', status: 'changed', copied: false },
	]);
});

test('a conversation’s own folder, within limits: keys never copied, a virtualenv not looked into, a budget of bytes newly copied, too many files not kept; never put back through a link', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'turn-checkpoint-workspace-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const folder = join(root, 'chat-1');
	const outside = join(root, 'outside');
	await mkdir(join(folder, 'out'), { recursive: true });
	await mkdir(outside);
	const limits = { budget: 10, maxFiles: 5, skipFolders: ['.venv'], secret: (path) => /(?:^|\/)\.env$/u.test(path) };
	const checkpoints = new TurnCheckpoints(folder, join(root, 'cache'), limits);
	const git = (args) => execFileSync('git', ['--git-dir', checkpoints.gitDir, ...args], { encoding: 'utf8' });
	const before = await checkpoints.take();

	// The turn: a key file, a virtualenv, a result in a folder, and two files of which only the first fits the budget.
	await writeFile(join(folder, '.env'), 'TOKEN=secret\n');
	await mkdir(join(folder, '.venv', 'lib'), { recursive: true });
	await writeFile(join(folder, '.venv', 'lib', 'site.py'), 'x\n');
	await writeFile(join(folder, 'a.txt'), 'aaaaaaa\n');
	await writeFile(join(folder, 'b.txt'), 'bbbbbbb\n');
	const after = await checkpoints.take();
	assert.deepEqual(await checkpoints.changes(before, after), [
		{ path: '.env', status: 'added', copied: true },
		{ path: 'a.txt', status: 'added', copied: true, added: 1, removed: 0 },
		{ path: 'b.txt', status: 'added', copied: true },
	]);
	const kept = git(['ls-tree', '-r', '--name-only', after]).split('\n').filter(Boolean);
	assert.deepEqual(kept.sort(), ['.retainnote-not-copied.json', 'a.txt'], 'the key and the file past the budget not copied; the virtualenv not looked at');
	assert.doesNotMatch(git(['cat-file', 'blob', `${after}:.retainnote-not-copied.json`]), /secret/u);
	assert.deepEqual(await checkpoints.texts(before, after, '.env'), { path: '.env', before: null, after: null });
	// Nothing changed: the same snapshot (what was not copied stays not copied, nothing seems changed).
	assert.equal(await checkpoints.take(), after);

	// Changed: a.txt (copied before) can be put back; b.txt (noted) only taken away, as it was made in the turn.
	await writeFile(join(folder, 'a.txt'), 'AAAAAAA\n');
	const changed = await checkpoints.take();
	assert.deepEqual(await checkpoints.changes(after, changed), [{ path: 'a.txt', status: 'changed', copied: true, added: 1, removed: 1 }]);
	assert.deepEqual((await checkpoints.restore(after, ['a.txt'])).restored, ['a.txt']);
	assert.equal(await readFile(join(folder, 'a.txt'), 'utf8'), 'aaaaaaa\n');
	const undone = await checkpoints.restore(before, ['.env', 'a.txt', 'b.txt']);
	assert.deepEqual(undone.restored.sort(), ['.env', 'a.txt', 'b.txt']);
	assert.equal(existsSync(join(folder, '.env')), false);
	assert.equal(existsSync(join(folder, 'b.txt')), false);

	// A result deleted is written again; its folder made a link out of the folder since: not written through it.
	await writeFile(join(folder, 'out', 'r.txt'), 'r\n');
	const withResult = await checkpoints.take();
	await rm(join(folder, 'out'), { recursive: true });
	await symlink(outside, join(folder, 'out'));
	const through = await checkpoints.restore(withResult, ['out/r.txt']);
	assert.deepEqual(through.restored, []);
	assert.deepEqual(through.failed.map((entry) => entry.path), ['out/r.txt']);
	assert.equal(existsSync(join(outside, 'r.txt')), false);
	// A file made a link out of it: the link taken away, the file written in its place, what it pointed at left.
	await rm(join(folder, 'out'));
	await writeFile(join(outside, 'target.txt'), 'theirs\n');
	await writeFile(join(folder, 'a.txt'), 'mine\n');
	const mine = await checkpoints.take();
	await rm(join(folder, 'a.txt'));
	await symlink(join(outside, 'target.txt'), join(folder, 'a.txt'));
	assert.deepEqual((await checkpoints.restore(mine, ['a.txt'])).restored, ['a.txt']);
	assert.equal(await readFile(join(folder, 'a.txt'), 'utf8'), 'mine\n');
	assert.equal(await readFile(join(outside, 'target.txt'), 'utf8'), 'theirs\n');
	assert.equal((await lstat(join(folder, 'a.txt'))).isSymbolicLink(), false);

	// More files than it keeps: no snapshot.
	for (const name of ['1', '2', '3', '4', '5']) await writeFile(join(folder, `${name}.txt`), name);
	await assert.rejects(checkpoints.take(), { code: 'TOO_MANY_FILES' });
});

test('what puts a file back runs in `exclusive`, asked for that file', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'checkpoints-lock-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const blog = join(root, 'blog');
	await mkdir(join(blog, 'page'), { recursive: true });
	await writeFile(join(blog, 'page', 'index.md'), '原来的。\n');
	const seen = [];
	const checkpoints = new TurnCheckpoints(blog, join(root, 'cache'), {}, {
		exclusive: async (path, task) => {
			seen.push([path, await readFile(join(blog, path), 'utf8')]);
			await task();
			seen.push([path, await readFile(join(blog, path), 'utf8')]);
		},
	});
	const before = await checkpoints.take();
	await writeFile(join(blog, 'page', 'index.md'), 'AI 改的。\n');
	assert.deepEqual((await checkpoints.restore(before, ['page/index.md'])).restored, ['page/index.md']);
	assert.deepEqual(seen, [['page/index.md', 'AI 改的。\n'], ['page/index.md', '原来的。\n']]);
});
