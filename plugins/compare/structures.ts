import { parseQcOutput } from '@blog/compute/parsers/qc/qc.mjs';
import { parseXyzFrames } from '@blog/compute/parsers/xyz-frames.ts';
import { t } from '@blog/i18n/index.mjs';
import { ELEMENT_SYMBOLS, elementSymbol, type Atom } from '@blog/science/chem/chem.mjs';
import { parseScienceResourceRef } from '@blog/science/parsers/resource-reference.ts';

export const COMPARE_FENCE = 'compare';
export type StructurePaths = [string, string];

/** Exactly two article-relative paths, in display order. */
export function comparePaths(source: string): StructurePaths {
	const entries = source.split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
	if (entries.length !== 2) throw new Error(t('结构比较需要两行 @file，分别指向参照和对比结构'));
	function file(line: string): string {
		const resource = parseScienceResourceRef(line);
		if (resource.kind !== 'file' || !/^\.\/assets\//u.test(resource.path) || !/\.(?:xyz|log|out)$/iu.test(resource.path) || /[?#]/u.test(resource.path)) {
			throw new Error(t('结构比较支持页面 assets/ 中的 .xyz、.log 和 .out 文件'));
		}
		return resource.path.slice(2);
	}
	return [file(entries[0]), file(entries[1])];
}

export function structureOf(source: string, path: string): Atom[] {
	const atoms = /\.xyz$/iu.test(path) ? parseXyzFrames(source).at(-1)?.atoms : parseQcOutput(source)?.atoms;
	if (!atoms?.length) throw new Error(t('从 {file} 读不到原子坐标', { file: path }));
	const normalized = atoms.map(({ symbol, ...position }) => ({ ...position, symbol: elementSymbol(symbol) }));
	if (normalized.some(({ symbol, x, y, z }) => !ELEMENT_SYMBOLS.includes(symbol) || ![x, y, z].every(Number.isFinite))) {
		throw new Error(t('{file} 中有无效的元素或坐标', { file: path }));
	}
	return normalized;
}
