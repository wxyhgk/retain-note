#!/usr/bin/env node
/**
 * How fast ⌘K's full-text search is (ArticleRepository.search over text-index.mjs), on made-up notes in a temporary
 * folder: `node scripts/bench-search.mjs [count] [module]`. `module` is another ArticleRepository to compare with (an
 * older one copied aside). Nothing of the author's is read.
 */
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const count = Number(process.argv[2] ?? 2000);
const module = process.argv[3] ? pathToFileURL(resolve(process.argv[3])).href : new URL('../src/retainnote/server/articles/article-repository.mjs', import.meta.url).href;
const { ArticleRepository } = await import(module);

const WORDS = ['密度泛函', '过渡态', '虚频', '基组', '收敛', '自洽场', '波函数', '分子轨道', '溶剂化', '振动频率', 'Gaussian', 'ORCA', 'B3LYP', 'def2-TZVP', '能量', '几何优化', '电荷', '激发态', '周报', '组会'];
const pick = (seed, at) => WORDS[(seed * 31 + at * 17) % WORDS.length];

const root = await mkdtemp(join(tmpdir(), 'retainnote-bench-search-'));
const blog = join(root, 'blog');
try {
	await mkdir(blog);
	for (let at = 0; at < count; at += 1) {
		const lines = [];
		for (let line = 0; line < 60; line += 1) lines.push(line % 12 === 0 ? `## ${pick(at, line)}的小节` : `这一段写${pick(at, line)}和${pick(at + 1, line)}，还有 ${pick(at + 2, line)} 的计算细节与讨论，参数照常。`);
		await mkdir(join(blog, `note-${at}`));
		await writeFile(join(blog, `note-${at}`, 'index.md'), `---\ntitle: '第 ${at} 篇：${pick(at, 0)}'\n---\n\n${lines.join('\n\n')}\n`);
	}
	const cacheFile = join(root, '.retainnote-cache', 'text-index.json');
	const time = async (label, run, times = 1) => {
		const started = performance.now();
		let result;
		for (let at = 0; at < times; at += 1) result = await run();
		console.log(`${label}: ${((performance.now() - started) / times).toFixed(1)} ms${Array.isArray(result) ? ` (${result.length} found)` : ''}`);
	};
	console.log(`${count} notes, ${module.split('/').pop()}`);
	const repository = new ArticleRepository(blog, { searchCache: cacheFile, searchSaveAfter: 0 });
	await time('first search (reads every note)', () => repository.search('过渡态'));
	for (const query of ['过渡态', '虚频 基组', '能', 'gaussian b3lyp', '没有这个词']) await time(`search 「${query}」`, () => repository.search(query), 10);
	await writeFile(join(blog, 'note-7', 'index.md'), "---\ntitle: '改过'\n---\n\n新写的过渡态。\n");
	await time('search after one note changed', () => repository.search('新写的'));
	if (repository.textIndex) {
		// As in the RetainNote: told of changes by the folder's watcher, so a search looks at no file unless told.
		let tell = () => {};
		const stop = repository.textIndex.watch({ subscribe: (listener) => ((tell = listener), () => {}) });
		await repository.search('过渡态');
		for (const query of ['过渡态', '虚频 基组', '能', 'gaussian b3lyp', '没有这个词']) await time(`watched: search 「${query}」`, () => repository.search(query), 10);
		await writeFile(join(blog, 'note-8', 'index.md'), "---\ntitle: '又改过'\n---\n\n又写的过渡态。\n");
		tell([{ slug: 'note-8', paths: ['index.md'] }]);
		await time('watched: search after one note changed', () => repository.search('又写的'));
		stop();
		const again = new ArticleRepository(blog, { searchCache: cacheFile });
		await time('first search of a new run (from the kept index)', () => again.search('过渡态'));
	}
} finally {
	await rm(root, { recursive: true, force: true });
}
