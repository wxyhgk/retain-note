import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildBlocks } from '@blog/kernel/testing.mjs';
import { markdownPlugins } from '@blog/markdown/pipeline.mjs';
import rehypeStringify from 'rehype-stringify';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { VFile } from 'vfile';

import { changedBonds, alignStructures } from '../alignment.ts';
import * as compare from '../build.mjs';
import { comparePaths, structureOf } from '../structures.ts';

const atom = (symbol: string, x: number, y: number, z: number) => ({ symbol, x, y, z });
const tetrahedron = [atom('C', 0, 0, 0), atom('H', 2, 0, 0), atom('F', 0, 3, 0), atom('Cl', 0, 0, 4)];

test('remove a known rigid rotation and translation without modifying the inputs', () => {
	const reference = structuredClone(tetrahedron);
	const comparison = reference.map(({ symbol, x, y, z }) => atom(symbol, 8 + z, 3 + x, -5 + y));
	const saved = structuredClone(comparison);
	const { reference: centered, aligned, rmsd } = alignStructures(reference, comparison);
	assert.ok(rmsd < 1e-12, String(rmsd));
	assert.ok(aligned.every((position, i) => position.every((coordinate, j) => Math.abs(coordinate - centered[i][j]) < 1e-12)));
	assert.deepEqual(reference, tetrahedron);
	assert.deepEqual(comparison, saved);
});

test('a reflection does not count as a rotation; mismatched atom order is rejected', () => {
	const reflected = tetrahedron.map(({ symbol, x, y, z }) => atom(symbol, -x, y, z));
	assert.ok(alignStructures(tetrahedron, reflected).rmsd > 0.5);
	assert.throws(() => alignStructures(tetrahedron, tetrahedron.slice(1)), /原子数/u);
	assert.throws(() => alignStructures(tetrahedron, [...tetrahedron].reverse()), /第 1 个原子的元素不一致/u);
});

test('a bond formed or broken at either endpoint counts; exactly 0.1 Å does not', () => {
	const changes = changedBonds(
		[[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]],
		[[0, 0, 0], [1.4, 0, 0], [0, 0.8, 0], [0, 0, 1.1]],
		[[1, 0], [0, 3]],
		[[0, 2], [0, 3]],
	);
	assert.deepEqual(changes.map(({ first, second, before, after }) => [first, second, before, after]), [
		[0, 1, 1, 1.4],
		[0, 2, 1, 0.8],
	]);
});

test('accepts the last complete XYZ frame, Gaussian and ORCA, with two assets paths', () => {
	assert.deepEqual(comparePaths('@file ./assets/reference structure.xyz\r\n\r\n@file ./assets/final.out'), ['assets/reference structure.xyz', 'assets/final.out']);
	assert.throws(() => comparePaths('@file ./assets/a.xyz\n@file ./assets/../../b.xyz'));
	assert.throws(() => comparePaths('@file ./img/a.xyz\n@file ./assets/b.xyz'));
	assert.throws(() => comparePaths('@file ./assets/a.xyz'));
	assert.deepEqual(structureOf('1\nfirst\nh 0 0 0\n1\nlast\nH 1 0 0\n2\nunfinished\nH 2 0 0\n', 'a.xyz'), [atom('H', 1, 0, 0)]);
	for (const name of ['co2-g16.log', 'co2-orca.out']) {
		const source = readFileSync(new URL(`../../../packages/compute/test/fixtures/qc/${name}`, import.meta.url), 'utf8');
		assert.deepEqual(structureOf(source, name).map(({ symbol }) => symbol), ['C', 'O', 'O']);
	}
});

test('publishing emits a card and both paths, or reports a bad reference', async () => {
	const root = mkdtempSync(join(tmpdir(), 'retainnote-compare-'));
	const { remarkPlugins, rehypePlugins } = markdownPlugins({ blocks: await buildBlocks(compare) });
	const render = () => unified()
		.use(remarkParse)
		.use(remarkPlugins as never)
		.use(remarkRehype, { allowDangerousHtml: true })
		.use(rehypePlugins as never)
		.use(rehypeStringify)
		.process(new VFile({
			path: join(root, 'index.md'),
			value: '```compare\n@file ./assets/r.xyz\n@file ./assets/t.xyz\n```\n',
		}));
	try {
		mkdirSync(join(root, 'assets'));
		writeFileSync(join(root, 'assets', 'r.xyz'), '1\nreference\nC 0 0 0\n');
		const missing = await render();
		assert.match(String(missing), /class="compare-error"/u);
		assert.deepEqual(missing.messages.map(({ ruleId, reason }) => [ruleId, reason]), [['compare-structure', '读不到 assets/t.xyz']]);
		writeFileSync(join(root, 'assets', 't.xyz'), '1\ntarget\nC 1 1 0\n');
		const rendered = await render();
		assert.deepEqual(rendered.messages, []);
		assert.match(String(rendered), /<figure class="note-compare" data-compare-reference="assets\/r.xyz" data-compare-target="assets\/t.xyz"><p>r.xyz \/ t.xyz<\/p><button type="button">叠加比较结构<\/button><\/figure>/u);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
