import { t } from '@blog/i18n/index.mjs';

import { ELEMENT_SYMBOLS } from '../chem/chem.mjs';
import { prepareMoleculeRenderInput } from '../rendering/prepare-molecule.ts';
import { io } from '../third-party/fast-mol/fast-mol-viewer.js';
import { parseCubeBlock } from './cube.ts';
import { parseMoleculeBlock } from './molecule-block.ts';
import { explainStructureError, MAX_DRAWN_ATOMS, tooManyAtoms } from './structure-error.ts';

/**
 * Whether a molecule block can be drawn, told without a browser. What is drawn in space is read here by the reader
 * that draws it (fast-mol's own), so the answer is the page's. A flat one is RDKit's, which runs in the page alone:
 * `drawn` is then 'unknown', whatever could be read of it here.
 */
export type MoleculeCheck = {
	view: '2d' | '3d';
	drawn: 'yes' | 'no' | 'unknown';
	/** Atoms of one frame, where they could be counted. */
	atoms?: number;
	/** Structures one after another (a trajectory). */
	frames?: number;
	/** Why it is not drawn, or what of it is doubtful; `line` is the source's own, from 1. */
	problem?: string;
	line?: number;
	/** What the picture leaves out (the other structures of a file). */
	note?: string;
};

/** `source` is the block's text, or the text of the file its `@file` names (`named`). */
export function checkMolecule(language: string, source: string, { named }: { named?: string } = {}): MoleculeCheck | null {
	const block = parseMoleculeBlock(language, named ? `@file ${named}` : source);
	if (!block) return null;
	const isCube = block.viewerFormat === 'cube';
	// The blank lines above are cut off before it is read, so a line it names is that many further down.
	let above = named ? 0 : source.slice(0, source.length - source.trimStart().length).split('\n').length - 1;
	let view: '2d' | '3d' = block.view === '2d' ? '2d' : '3d';
	let text = '';
	let note: { note?: string } = {};
	try {
		if (isCube && !named) parseCubeBlock(language, source);
		const input = prepareMoleculeRenderInput(block, named ? source : undefined);
		if (input.status !== 'ready') return null;
		view = input.renderer === 'rdkit' ? '2d' : '3d';
		text = input.source;
		above -= input.added ?? 0;
		if (input.note) note = { note: input.note };
		if (block.language === 'smiles') return { view, drawn: 'unknown', ...note };
		const { symbols, frames } = io.parseStructure(text, input.renderer === 'rdkit' ? 'sdf' : input.format);
		if (view === '3d' && symbols.length > MAX_DRAWN_ATOMS) return { view, drawn: 'no', problem: tooManyAtoms(symbols.length) };
		const strange = symbols.findIndex((symbol) => !ELEMENT_SYMBOLS.includes(symbol));
		return {
			view,
			drawn: view === '2d' ? 'unknown' : 'yes',
			atoms: symbols.length,
			frames: frames.length,
			...note,
			...(strange >= 0 ? { problem: t('第 {number} 个原子的「{symbol}」不是元素符号', { number: strange + 1, symbol: symbols[strange] }) } : {}),
		};
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		// RDKit reads V3000; fast-mol does not.
		if (view === '2d' && reason.includes('V2000 only')) return { view, drawn: 'unknown', ...note };
		return { view, drawn: view === '2d' ? 'unknown' : 'no', ...note, ...explainStructureError(reason, text, above) };
	}
}
