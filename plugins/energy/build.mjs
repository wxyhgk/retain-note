import { readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

import { parseQcOutput } from '@blog/compute/parsers/qc/qc.mjs';
import { t } from '@blog/i18n/index.mjs';
import { privatePath } from '../qc/qc-card.mjs';
import { ENERGY_LANGUAGE, energyFigure, parseEnergy } from './energy.mjs';
import { guide } from './guide.mjs';

/**
 * The blog's build: an ```energy fence becomes its diagram (energy.mjs), SVG
 * drawn here; the page reads linked structures when opened.
 *
 * Reported for the check before publishing: a line that is no species, a
 * species given two energies (`energy-line`), a diagram with none (`energy-empty`).
 */
export const name = 'block-energy';
export const inject = ['blocks'];

export function apply(ctx) {
	ctx.blocks.register({ name, fence: ENERGY_LANGUAGE, remark: energyBlock, guide });
}

export function energyBlock(node, file) {
	const profile = parseEnergy(node.value);
	const place = { place: node.position, source: name };
	for (const problem of profile.problems) file.message(t('能量图第 {line} 行：{reason}', { line: problem.line, reason: problem.reason }), { ...place, ruleId: 'energy-line' });
	if (!profile.paths.length) file.message(t('能量图还没有数据'), { ...place, ruleId: 'energy-empty' });
	if (file.path) {
		const paths = new Set(profile.paths.flatMap(({ levels }) => levels.flatMap((level) => level.file ? [level.file] : [])));
		for (const path of paths) {
			const problem = linkedOutputProblem(dirname(file.path), path);
			if (problem) file.message(problem, { ...place, ruleId: 'energy-output' });
		}
	}
	const figure = energyFigure(profile);
	return { type: 'energy', data: { hName: figure.tagName, hProperties: figure.properties, hChildren: figure.children } };
}

function linkedOutputProblem(article, path) {
	let text;
	try {
		const root = realpathSync(article);
		const target = realpathSync(resolve(root, path));
		const local = relative(root, target);
		if (!local.startsWith(`assets${sep}`) || isAbsolute(local) || !statSync(target).isFile()) throw new Error();
		text = readFileSync(target, 'utf8');
	} catch {
		return t('找不到能量图的输出 ./{path}', { path });
	}
	const shown = privatePath(text);
	if (shown) return t('./{path} 里有服务器上的路径 {serverPath}，发布后谁都能看到', { path, serverPath: shown });
	const result = parseQcOutput(text);
	if (!result) return t('./{path} 认不出是 Gaussian 或 ORCA 的输出', { path });
	return result.atoms?.length ? null : t('输出文件里没有分子坐标');
}
