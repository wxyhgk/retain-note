import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import type { MoleculeBlock } from '../model.ts';
import { parseMoleculeBlock } from '../parsers/index.ts';
import { withMolfileHeader } from '../parsers/molfile-header.ts';
import { scienceFileText } from '../parsers/resource-text.ts';
import { prepareMoleculeRenderInput } from '../rendering/index.ts';
import { io } from '../third-party/fast-mol/fast-mol-viewer.js';

const fixture = (name: string) => readFile(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

function molecule(language: string, source: string): MoleculeBlock {
	const block = parseMoleculeBlock(language, source);
	assert.ok(block, `${language} should be recognized as a molecule block`);
	return block;
}

test('prepares the same RDKit input for blog and RetainNote adapters', () => {
	const input = prepareMoleculeRenderInput(molecule('smiles', ' CCO '));
	assert.equal(input.status, 'ready');
	assert.equal(input.renderer, 'rdkit');
	assert.equal(input.source, 'CCO');
	assert.equal(input.label, 'SMILES · CCO');
});

test('prepares GJF as XYZ before a 3D renderer sees it', async () => {
	const input = prepareMoleculeRenderInput(molecule('gjf', await fixture('water.gjf')));
	assert.equal(input.status, 'ready');
	assert.equal(input.renderer, 'fast-mol');
	assert.equal(input.format, 'xyz');
	assert.match(input.source, /^3\nGaussian input\nO /);
	assert.doesNotMatch(input.source, /%chk|#p b3lyp/);
});

test('passes native 3D formats through unchanged', () => {
	const xyz = '1\nhelium\nHe 0 0 0';
	const input = prepareMoleculeRenderInput(molecule('xyz', xyz));
	assert.equal(input.status, 'ready');
	assert.equal(input.renderer, 'fast-mol');
	assert.equal(input.format, 'xyz');
	assert.equal(input.source, xyz);
});

test('returns a resource request instead of reading @file itself', () => {
	const block = molecule('xyz', '@file ./assets/trajectory.xyz');
	assert.deepEqual(prepareMoleculeRenderInput(block), {
		status: 'needs-resource',
		resource: { kind: 'file', path: './assets/trajectory.xyz' },
		requestedView: '3d',
		block,
	});
});

test('classifies an auto SDF only after a host resolves its file source', async () => {
	const block = molecule('sdf', '@file ./assets/water.sdf');
	const twoD = prepareMoleculeRenderInput(block, await fixture('water-2d.sdf'));
	const threeD = prepareMoleculeRenderInput(block, await fixture('water-3d.sdf'));
	assert.equal(twoD.status, 'ready');
	assert.equal(twoD.renderer, 'rdkit');
	assert.equal(threeD.status, 'ready');
	assert.equal(threeD.renderer, 'fast-mol');
	assert.equal(threeD.format, 'sdf');
});

const MOLFILE = (name: string, z = '0.0000') => `${name}\n  made\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000${z.padStart(10)} O   0  0\nM  END`;

test('an SDF whose name line is empty keeps its lines in place, in the block and in a file', () => {
	// The block's text loses its blank first line; a file's does not. Flat ones and ones in space alike.
	for (const z of ['0.0000', '1.0000']) {
		const inline = prepareMoleculeRenderInput(molecule('sdf', MOLFILE('', z)));
		const file = prepareMoleculeRenderInput(molecule('sdf', '@file ./assets/a.sdf'), MOLFILE('', z));
		for (const input of [inline, file]) {
			assert.equal(input.status, 'ready');
			assert.equal(input.renderer, z === '1.0000' ? 'fast-mol' : 'rdkit');
			assert.match(input.source.split('\n')[0], /\S/u);
			assert.match(input.source.split('\n')[3], /V2000$/u);
		}
	}
	// One that needs nothing is not touched: its saved view is found by its text.
	const named = MOLFILE('water', '1.0000');
	const input = prepareMoleculeRenderInput(molecule('sdf', named));
	assert.equal(input.status === 'ready' && input.source, named);
});

test('every molecule of an SDF without names can be read', () => {
	const { text, added } = withMolfileHeader(`${MOLFILE('', '1.0000').trimStart()}\n$$$$\n${MOLFILE('', '2.0000')}\n$$$$\n`);
	assert.equal(added, 1);
	assert.equal(io.parseStructure(text, 'sdf').frames.length, 2);
});

test('a .smi file: its first SMILES, without the name after it, and how many it has', () => {
	const block = molecule('smiles', '@file ./assets/a.smi');
	const input = prepareMoleculeRenderInput(block, 'SMILES Name\n\nCCO\tethanol\nCCC propane\n');
	assert.equal(input.status, 'ready');
	assert.equal(input.source, 'CCO');
	assert.equal(input.note, '文件里有 2 个结构，只画第一个');
	assert.throws(() => prepareMoleculeRenderInput(block, '# nothing\n'), /没有 SMILES/u);
});

test('a file that is no SDF is said to be none, not a wrong SMILES', () => {
	assert.throws(() => prepareMoleculeRenderInput(molecule('sdf', '@file ./assets/a.sdf'), '%PDF-1.7'), /没有 SDF/u);
});

test('a file’s text: byte order marks and Windows line ends gone, empty and binary ones refused', () => {
	const bytes = (text: string, encoding: BufferEncoding) => new Uint8Array(Buffer.from(text, encoding));
	assert.equal(scienceFileText(bytes('\ufeff1\r\nh\r\nH 0 0 0', 'utf8')), '1\nh\nH 0 0 0');
	assert.equal(scienceFileText(bytes('\ufeff1\r\nh', 'utf16le')), '1\nh');
	assert.throws(() => scienceFileText(bytes(' \r\n', 'utf8')), /空的/u);
	assert.throws(() => scienceFileText(bytes('PK\0\0', 'utf8')), /不是文本/u);
});
