import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { TurnCheckpoints } from '../turn-checkpoints.mjs';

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
