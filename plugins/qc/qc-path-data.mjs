import { t } from '@blog/i18n/index.mjs';
import { HARTREE_IN_KCAL } from '@blog/science/chem/chem.mjs';

/** @typedef {import('@blog/compute/parsers/qc/qc.mjs').QcPath} QcPath */
/** @typedef {{ x: number | null, energy: number, xyz: number[] }} PathFrame */
/** @typedef {{ kind: QcPath['kind'], coordinate: string | null, symbols: string[], frames: PathFrame[] }} PathData */

/** The full geometry trajectory ORCA writes beside an IRC output. */
export function orcaTrajectoryPath(/** @type {string} */ path) {
	return path.replace(/\.[^./]+$/u, '') + '_IRC_Full_trj.xyz';
}

/** The path written into the blog's HTML and read by the player. Atom identities are shared by every frame. */
export function pathData(/** @type {QcPath | null} */ path) {
	if (!path || path.points.length < 2) return null;
	const symbols = path.points[0].atoms.map(({ symbol }) => symbol);
	if (!symbols.length || path.points.some(({ atoms }) => atoms.length !== symbols.length || atoms.some(({ symbol }, index) => symbol !== symbols[index]))) return null;
	return {
		kind: path.kind,
		coordinate: path.coordinate,
		symbols,
		frames: path.points.map(({ x, energy, atoms }) => ({
			x,
			energy,
			xyz: atoms.flatMap(({ x, y, z }) => [x, y, z].map((value) => Number(value.toFixed(4)))),
		})),
	};
}

export const PATH_PLOT = { width: 560, height: 300, left: 78, right: 524, top: 21, bottom: 239 };

/** The curve uses actual reaction/scan coordinates when every frame has one, and otherwise uses the step index. */
export function pathPlot(/** @type {PathData} */ data) {
	const { left, right, top, bottom } = PATH_PLOT;
	const hasCoordinate = data.kind !== 'opt' && data.frames.every(({ x }) => x !== null);
	const values = data.frames.map(({ x }, index) => hasCoordinate ? /** @type {number} */ (x) : index + 1);
	const minX = Math.min(...values);
	const maxX = Math.max(...values);
	const minimum = Math.min(...data.frames.map(({ energy }) => energy));
	const relative = data.frames.map(({ energy }) => (energy - minimum) * HARTREE_IN_KCAL);
	const maximum = Math.max(...relative);
	const maxY = maximum > 0 ? maximum : 1;
	const positioned = values.map((value, index) => ({
		x: minX === maxX ? (left + right) / 2 : left + (value - minX) / (maxX - minX) * (right - left),
		y: bottom - relative[index] / maxY * (bottom - top),
		value,
		energy: relative[index],
	}));
	const label = hasCoordinate ? data.coordinate ?? t('反应坐标') : t('步数');
	return { positioned, label, hasCoordinate, minX, maxX, maxY };
}

/** @typedef {{ type: 'element', tagName: string, properties: Record<string, unknown>, children: (SvgNode | {type: 'text', value: string})[] }} SvgNode */

/**
 * @param {string} tagName
 * @param {Record<string, unknown>} properties
 * @param {SvgNode[] | string} children
 * @returns {SvgNode}
 */
function node(tagName, properties, children = []) {
	return { type: 'element', tagName, properties, children: typeof children === 'string' ? [{ type: 'text', value: children }] : children };
}

/** Used both at publication and by the editor's trajectory tab. */
export function pathChart(/** @type {ReturnType<typeof pathPlot>} */ plot) {
	const { width, height, left, right, top, bottom } = PATH_PLOT;
	const { positioned, label, minX, maxX, maxY, hasCoordinate } = plot;
	const ticks = [0, 0.25, 0.5, 0.75, 1];
	const digits = maxY < 0.1 ? 3 : maxY < 10 ? 2 : 1;
	const horizontal = ticks.flatMap((fraction) => {
		const y = bottom - (bottom - top) * fraction;
		return [
			node('line', { className: ['job-grid'], x1: left, x2: right, y1: y, y2: y }),
			node('text', { className: ['job-axis'], x: left - 8, y: y + 4, textAnchor: 'end' }, (maxY * fraction).toFixed(digits)),
		];
	});
	const steps = hasCoordinate ? [0, 0.5, 1] : [...new Set([minX, Math.round((minX + maxX) / 2), maxX])].map((value) => (value - minX) / (maxX - minX));
	const vertical = (minX === maxX ? [0.5] : steps).map((fraction) => {
		const x = left + (right - left) * fraction;
		const value = minX + (maxX - minX) * fraction;
		const text = hasCoordinate ? String(Number(value.toPrecision(4))).replaceAll('-', '−') : String(Math.round(value));
		return node('text', { className: ['job-axis'], x, y: bottom + 19, textAnchor: 'middle' }, text);
	});
	return node('svg', { className: ['qc-path-chart'], viewBox: `0 0 ${width} ${height}`, role: 'img', ariaLabel: t('路径的相对能量曲线') }, [
		...horizontal,
		...vertical,
		node('text', { className: ['job-axis'], x: (left + right) / 2, y: height - 5, textAnchor: 'middle' }, label),
		node('text', { className: ['job-axis'], x: 18, y: (top + bottom) / 2, textAnchor: 'middle', transform: `rotate(-90 18 ${(top + bottom) / 2})` }, 'ΔE / kcal·mol⁻¹'),
		node('polyline', { className: ['job-line'], points: positioned.map(({ x, y }) => `${x},${y}`).join(' ') }),
		...positioned.map(({ x, y }) => node('circle', { className: ['job-dot'], cx: x, cy: y, r: 2 })),
	]);
}
