import { readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';

import { t } from '@blog/i18n/index.mjs';

import { assertComparable } from './alignment.ts';
import { guide } from './guide.mjs';
import { COMPARE_FENCE, comparePaths, structureOf } from './structures.ts';
import { privatePath } from '../qc/qc-card.mjs';

export const name = 'block-compare';
export const inject = ['blocks'];

export function apply(ctx) {
	ctx.blocks.register({ name, fence: COMPARE_FENCE, remark: compareFigure, guide });
}

const child = (tagName, value, properties = {}) => ({ type: 'element', tagName, properties, children: [{ type: 'text', value }] });

function readStructure(file, path) {
	let source;
	try {
		const root = realpathSync(dirname(file.path));
		const target = realpathSync(join(root, path));
		if (!target.startsWith(join(root, 'assets') + sep) || !statSync(target).isFile()) throw new Error();
		source = readFileSync(target, 'utf8');
	} catch {
		throw new Error(t('读不到 {file}', { file: path }));
	}
	return { source, atoms: structureOf(source, path) };
}

export function compareFigure(node, file) {
	const report = (reason, ruleId) => file.message(reason, { place: node.position, source: name, ruleId });
	let paths;
	let problem;
	try {
		paths = comparePaths(node.value);
		if (file.path) {
			const [reference, target] = paths.map((path) => readStructure(file, path));
			for (const [index, { source }] of [reference, target].entries()) {
				if (/\.xyz$/iu.test(paths[index])) continue;
				const shown = privatePath(source);
				if (shown) report(t('./{path} 里有服务器上的路径 {serverPath}，发布后谁都能看到', { path: paths[index], serverPath: shown }), 'compare-private');
			}
			assertComparable(reference.atoms, target.atoms);
		}
	} catch (error) {
		problem = error.message;
		report(problem, 'compare-structure');
	}
	const hProperties = { className: ['note-compare'], ...(!problem && paths ? { dataCompareReference: paths[0], dataCompareTarget: paths[1] } : {}) };
	const hChildren = problem
		? [child('p', problem, { className: ['compare-error'] })]
		: [
			child('p', paths.map((path) => path.split('/').at(-1)).join(' / ')),
			child('button', t('叠加比较结构'), { type: 'button' }),
		];
	return { type: 'compare', data: { hName: 'figure', hProperties, hChildren } };
}
