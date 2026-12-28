import { t } from '@blog/i18n/index.mjs';
import type { MoleculeBlock, MoleculeView } from '../model.ts';
import { gaussianToXyz } from '../parsers/gaussian.ts';
import { withMolfileHeader } from '../parsers/molfile-header.ts';
import { sdfHas3DCoordinates } from '../parsers/sdf.ts';
import type { MoleculeRenderInput } from './model.ts';

function resolvedView(block: MoleculeBlock, source: string): MoleculeView {
	if (block.view !== 'auto') return block.view;
	return sdfHas3DCoordinates(source) ? '3d' : '2d';
}

/** The SMILES of a file: one a line, a name after it, perhaps headings above. The first is drawn. */
function smilesInFile(text: string): { source: string; count: number } {
	const found = text.split('\n').flatMap((line) => {
		const [smiles, extension] = line.trim().split(/\s+/u);
		if (!smiles || smiles.startsWith('#') || /^smiles$/iu.test(smiles)) return [];
		// CXSMILES: what follows between bars is the structure's too.
		return [extension?.startsWith('|') ? line.trim() : smiles];
	});
	if (!found.length) throw new Error(t('文件里没有 SMILES'));
	return { source: found[0], count: found.length };
}

/** How many molecules an SDF has. */
const recordsIn = (sdf: string) => sdf.split(/^\$\$\$\$.*$/mu).filter((record) => record.trim()).length;

/**
 * Prepare a parsed molecule block for a renderer without accessing the DOM or filesystem.
 * Hosts may provide `resolvedFileSource` after resolving an `@file` reference themselves.
 */
export function prepareMoleculeRenderInput(
	block: MoleculeBlock,
	resolvedFileSource?: string,
): MoleculeRenderInput {
	if (block.resource.kind === 'file' && resolvedFileSource === undefined) {
		return {
			status: 'needs-resource',
			resource: block.resource,
			requestedView: block.view,
			block,
		};
	}

	const fromFile = block.resource.kind === 'file';
	let source = block.resource.kind === 'inline' ? block.resource.text : resolvedFileSource!;
	let added = 0;
	let count = 1;
	const isMolfile = /^(?:sdf|mol)(?:-|$)/u.test(block.language);
	if (isMolfile) ({ text: source, added } = withMolfileHeader(source));
	else if (fromFile && block.language === 'smiles') ({ source, count } = smilesInFile(source));
	const view = resolvedView(block, source);
	const label = block.resource.kind === 'file'
		? block.resource.path
		: block.language === 'smiles'
			? `SMILES · ${source}`
			: block.language.toUpperCase();

	if (view === '2d') {
		if (fromFile && isMolfile) {
			// RDKit would take anything else for a SMILES, and say that is wrong.
			if (!/V[23]000/u.test(source)) throw new Error(t('文件里没有 SDF / MOL 结构：找不到计数行（以 V2000 或 V3000 结尾）'));
			count = recordsIn(source);
		}
		return {
			status: 'ready', renderer: 'rdkit', source, label, block,
			...(added ? { added } : {}),
			...(count > 1 ? { note: t('文件里有 {count} 个结构，只画第一个', { count }) } : {}),
		};
	}

	if (!block.viewerFormat) {
		throw new Error(t('三维格式 {language} 缺少 viewerFormat', { language: block.language }));
	}
	return {
		status: 'ready',
		renderer: 'fast-mol',
		source: block.language === 'gjf' || block.language === 'com' ? gaussianToXyz(source) : source,
		format: block.viewerFormat,
		label,
		block,
		...(added ? { added } : {}),
	};
}
