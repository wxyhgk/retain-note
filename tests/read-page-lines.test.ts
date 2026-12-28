import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import { createRetainNoteOps } from '../src/retainnote/ops/retainnote-ops.mjs';

// The line numbers an AI cites by ([page#L12-L18]): read, not counted.

const root = fileURLToPath(new URL('..', import.meta.url));

function notes(t: TestContext) {
	const base = mkdtempSync(join(tmpdir(), 'retainnote-lines-'));
	const blog = join(base, 'blog');
	mkdirSync(blog);
	process.env.RETAINNOTE_BLOG_DIR = blog;
	process.env.RETAINNOTE_NOTES_DIR = base;
	t.after(() => {
		rmSync(base, { recursive: true, force: true });
		delete process.env.RETAINNOTE_BLOG_DIR;
		delete process.env.RETAINNOTE_NOTES_DIR;
	});
	return { base, blog, ops: createRetainNoteOps({ root }) };
}

test('a page, a section and a part of it are read with the line numbers of index.md', async (t) => {
	const { blog, ops } = notes(t);
	const body = ['开头。', '', '## 方法', '', '第一步。', '第二步。', '', '## 结果', '', ...Array.from({ length: 60 }, (_, at) => `第 ${at} 个数。`)].join('\n');
	const { slug } = await ops.createPage({ title: '行号', slug: 'lines', body });
	const file = join(blog, slug, 'index.md');
	const read = (args: object) => ops.readPage({ slug, ...args } as never) as Promise<any>;
	const agrees = (part: any) => {
		const real = readFileSync(file, 'utf8').split(/\r?\n/u);
		const rows = part.numbered.split('\n').map((row: string) => /^(\d+)\t(.*)$/u.exec(row)!);
		assert.equal(Number(rows[0][1]), part.firstLine);
		for (const [, number, words] of rows) assert.equal(real[Number(number) - 1], words);
		assert.equal('source' in part, false);
		return rows.length;
	};
	for (const crlf of [false, true]) {
		if (crlf) writeFileSync(file, readFileSync(file, 'utf8').replace(/\n/gu, '\r\n'));
		const whole = await read({ lines: true });
		assert.equal(whole.firstLine, 1);
		assert.ok(agrees(whole) >= 69);
		const section = await read({ heading: '方法', lines: true });
		assert.match(section.numbered.split('\n')[0], /^\d+\t## 方法$/u);
		agrees(section);
		const first = await read({ limit: 200, lines: true });
		agrees(first);
		agrees(await read({ offset: first.next, limit: 200, lines: true }));
	}
	// Not asked for: the words as they are, and where they begin.
	const plain = await read({ heading: '方法' });
	assert.match(plain.source, /^## 方法/u);
	assert.equal(readFileSync(file, 'utf8').split('\n')[plain.firstLine - 1].trim(), '## 方法');
});

test('the command takes edits from a pipe, no file made for them, and gives the lines', async (t) => {
	const { base, blog, ops } = notes(t);
	await ops.createPage({ title: '管道', slug: 'pipe', body: '旧的字。' });
	const run = (args: string[], input = '') => spawnSync(process.execPath, [join(root, 'bin/retainnote.mjs'), ...args], { encoding: 'utf8', input, env: { ...process.env, RETAINNOTE_BLOG_DIR: blog, RETAINNOTE_NOTES_DIR: base } });
	const edited = run(['edit-page', '--slug', 'pipe', '--edits', '-'], JSON.stringify([{ old: '旧的', new: '新的“引号”' }]));
	assert.equal(edited.status, 0, edited.stderr);
	const read = run(['read-page', '--slug', 'pipe', '--lines', 'true']);
	assert.match(JSON.parse(read.stdout).numbered, /^\d+\t新的“引号”字。$/mu);
});
