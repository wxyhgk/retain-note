import { t } from '@blog/i18n/index.mjs';

import { ELEMENT_SYMBOLS } from '../chem/chem.mjs';
import { prepareMoleculeRenderInput } from '../rendering/prepare-molecule.ts';
import { io } from '../third-party/fast-mol/fast-mol-viewer.js';
import { parseCubeBlock } from './cube.ts';
import { parseMoleculeBlock } from './molecule-block.ts';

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
};

/** `source` is the block's text, or the text of the file its `@file` names (`named`). */
export function checkMolecule(language: string, source: string, { named }: { named?: string } = {}): MoleculeCheck | null {
	const block = parseMoleculeBlock(language, named ? `@file ${named}` : source);
	if (!block) return null;
	const isCube = block.viewerFormat === 'cube';
	const text = named ? source : source.trim();
	// The blank lines above are cut off before it is read, so a line it names is that many further down.
	const above = named ? 0 : source.slice(0, source.length - source.trimStart().length).split('\n').length - 1;
	let view: '2d' | '3d' = block.view === '2d' ? '2d' : '3d';
	try {
		if (isCube && !named) parseCubeBlock(language, source);
		const input = prepareMoleculeRenderInput(block, named ? source : undefined);
		if (input.status !== 'ready') return null;
		view = input.renderer === 'rdkit' ? '2d' : '3d';
		if (block.language === 'smiles') return { view, drawn: 'unknown' };
		const { symbols, frames } = io.parseStructure(input.renderer === 'rdkit' ? text : input.source, input.renderer === 'rdkit' ? 'sdf' : input.format);
		const strange = symbols.findIndex((symbol) => !ELEMENT_SYMBOLS.includes(symbol));
		return {
			view,
			drawn: view === '2d' ? 'unknown' : 'yes',
			atoms: symbols.length,
			frames: frames.length,
			...(strange >= 0 ? { problem: t('第 {number} 个原子的「{symbol}」不是元素符号', { number: strange + 1, symbol: symbols[strange] }) } : {}),
		};
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		// RDKit reads V3000; fast-mol does not.
		if (view === '2d' && reason.includes('V3000')) return { view, drawn: 'unknown' };
		return { view, drawn: view === '2d' ? 'unknown' : 'no', ...explained(reason, text, above) };
	}
}

/** The reader's English reason, as the author's language has it, with the line it is on. */
function explained(reason: string, text: string, above: number): { problem: string; line?: number } {
	const lines = text.split(/\r?\n/u);
	const at = (line: number) => ({ line: line + above });
	let match = /^XYZ: expected atom count on line (\d+), got "(.*)"$/su.exec(reason);
	if (match) {
		const line = Number(match[1]);
		return { ...at(line), problem: line === 1 ? t('应该是原子个数，写的是「{text}」；XYZ 第一行写原子个数，第二行是说明，再往下一行一个原子', { text: match[2].trim() }) : t('应该是下一帧的原子个数，写的是「{text}」；多半是第一行的原子个数比实际的少', { text: match[2].trim() }) };
	}
	match = /^XYZ: file ends mid-frame \(wanted (\d+) atoms\)/u.exec(reason);
	if (match) return { problem: t('原子个数写的是 {count}，后面的原子行不够', { count: match[1] }) };
	match = /^XYZ: bad (?:atom line|coordinate on line) (\d+): "(.*)"$/su.exec(reason);
	if (match) return { ...at(Number(match[1])), problem: t('不是「元素 x y z」：「{text}」', { text: match[2].trim() }) };
	if (reason.startsWith('XYZ: composition changes')) return { problem: t('各帧的原子不一样，不能当成一条轨迹') };
	if (reason.startsWith('XYZ: no frames')) return { problem: t('里面没有结构') };
	if (reason.includes('V3000')) return { problem: t('三维只认 V2000 的 molfile，这是 V3000') };
	match = /line 4 is not an MDL counts line/u.exec(reason);
	if (match) {
		const counts = lines.findIndex((line) => /V2000/u.test(line)) + 1;
		if (above && counts + above === 4) return { line: 1, problem: t('第一行（名称）空着：块开头的空行会被去掉，后面就全错了一行；写上名称') };
		if (!counts) return { ...at(4), problem: t('应该是计数行（原子数、键数，以 V2000 结尾），写的是「{text}」', { text: (lines[3] ?? '').trim() }) };
		return { ...at(counts), problem: t('计数行（V2000）要在第 4 行；它上面固定三行：名称、程序、备注') };
	}
	match = /atom (\d+) has no coordinates/u.exec(reason);
	if (match) return { ...at(4 + Number(match[1])), problem: t('第 {number} 个原子没有坐标：计数行写的原子数比实际多，或坐标没按固定列宽对齐（x、y、z 各占 10 列）', { number: match[1] }) };
	match = /bond (\d+) names a missing atom/u.exec(reason);
	if (match) {
		const atoms = Number.parseInt((lines[3] ?? '').slice(0, 3), 10);
		return { ...(Number.isFinite(atoms) ? at(4 + atoms + Number(match[1])) : {}), problem: t('第 {number} 根键连到没有的原子：计数行写的键数或原子数不对，或没按固定列宽对齐（各占 3 列）', { number: match[1] }) };
	}
	if (/the atoms change between frame/u.test(reason)) return { problem: t('里面几个分子的原子不一样；一块只放一个分子') };
	match = /^cube: line (\d+) is not/u.exec(reason);
	if (match) return { ...at(Number(match[1])), problem: t('这一行不符合 cube 格式') };
	return { problem: reason };
}
