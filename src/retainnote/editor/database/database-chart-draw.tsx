import type { ReactNode } from 'react';

import { fitted, toneIn, wordsWidth, type Chart, type ChartData, type ChartGroup, type ChartPoints, type Column, type Scale } from './DatabaseChart.host';

/**
 * A chart laid out in pixels, as wide as there is room for (more groups than fit: wider, and gone along): its bars,
 * lines, slices and points as `Mark`s, each with the place its details are shown at. No state here, nor any words but
 * the data's own: DatabaseChart.tsx has the keys, the pointer and the rest.
 */

/** The size of the words in it (design.css's --retainnote-fs-caption). */
const WORDS = 12;
const LINE = 15;
const TOP = 22;

/** One bar, slice or point: what is pointed at, gone to with the keys, clicked. */
export type Mark = { id: string; group: number; series: number; x: number; y: number; draw: ReactNode };
export type Drawn = {
	width: number;
	height: number;
	marks: Mark[];
	/** Under the marks (the grid, the lines), over them (the values said on them), and at the left, not gone along with the rest. */
	under: ReactNode;
	over?: ReactNode;
	left?: { width: number; draw: ReactNode };
	/** How many values have no place on the axis (a logarithm's). */
	off: number;
};

/** What a group or series is drawn in: its choice's colour, else a gray (a class of database.css's: `--mark`). */
export function inkOf(group: ChartGroup, column: { type: string } | null, index: number): Record<`data-${string}`, string | number> {
	if (group.rest) return { 'data-gray': group.rest };
	if (group.option !== undefined && column) return { 'data-tone': toneIn(column as Column, group.option) };
	return { 'data-gray': index % 6 };
}

/** The lines and dots laid over a fill, so that series are told apart without their colours. `index` 0: none. */
export const TEXTURES = 4;
export function Textures({ id }: { id: string }) {
	return (
		<defs>
			<pattern id={`${id}-1`} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
				<rect width={1.5} height={6} className="db-chart-texture" />
			</pattern>
			<pattern id={`${id}-2`} width={6} height={6} patternUnits="userSpaceOnUse">
				<rect x={2} y={2} width={2} height={2} className="db-chart-texture" />
			</pattern>
			<pattern id={`${id}-3`} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
				<rect width={1.5} height={6} className="db-chart-texture" />
			</pattern>
		</defs>
	);
}
function Fill({ d, ink, texture, id }: { d: string; ink: object; texture: number; id: string }) {
	return (
		<g {...ink}>
			<path d={d} className="db-chart-fill" data-chart-shape />
			{texture % TEXTURES > 0 && <path d={d} fill={`url(#${id}-${texture % TEXTURES})`} />}
		</g>
	);
}

/** A series' own shape, for its points. */
export function shapeOf(index: number, x: number, y: number, r: number): string {
	const s = r * 0.9;
	const outline = (points: Array<[number, number]>) => `M${points.map(([dx, dy]) => `${n(x + dx * r)} ${n(y + dy * r)}`).join('L')}Z`;
	switch (index % 8) {
		case 1:
			return `M${n(x - s)} ${n(y - s)}h${n(2 * s)}v${n(2 * s)}h${n(-2 * s)}Z`;
		case 2:
			return outline([[0, -1.2], [1.15, 0.9], [-1.15, 0.9]]);
		case 3:
			return outline([[0, -1.3], [1.3, 0], [0, 1.3], [-1.3, 0]]);
		case 4:
			return outline([[0, 1.2], [1.15, -0.9], [-1.15, -0.9]]);
		case 5:
			return outline([[-0.4, -1.2], [0.4, -1.2], [0.4, -0.4], [1.2, -0.4], [1.2, 0.4], [0.4, 0.4], [0.4, 1.2], [-0.4, 1.2], [-0.4, 0.4], [-1.2, 0.4], [-1.2, -0.4], [-0.4, -0.4]]);
		case 6:
			return outline([[-1.2, -0.6], [0, -1.3], [1.2, -0.6], [1.2, 0.6], [0, 1.3], [-1.2, 0.6]]);
		case 7:
			return outline([[-1.4, -0.7], [1.4, -0.7], [1.4, 0.7], [-1.4, 0.7]]);
		default:
			return `M${n(x - r)} ${n(y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
	}
}

const n = (value: number) => Math.round(value * 100) / 100;

/** A bar from `from` to `to` along its length, `at` and `thick` across it; its end round (`round`), its foot square. */
function bar(upright: boolean, at: number, thick: number, from: number, to: number, round: boolean): string {
	const long = to - from;
	const way = Math.sign(long) || 1;
	const r = round ? Math.min(3, Math.abs(long), thick / 2) * way : 0;
	const side = Math.abs(r);
	const point = (along: number, across: number) => (upright ? `${n(across)} ${n(along)}` : `${n(along)} ${n(across)}`);
	return `M${point(from, at)}L${point(to - r, at)}Q${point(to, at)} ${point(to, at + side)}L${point(to, at + thick - side)}Q${point(to, at + thick)} ${point(to - r, at + thick)}L${point(from, at + thick)}Z`;
}

const widest = (words: string[]) => words.reduce((most, each) => Math.max(most, wordsWidth(each, WORDS)), 0);
const Words = ({ x, y, anchor = 'middle', strong, children }: { x: number; y: number; anchor?: 'start' | 'middle' | 'end'; strong?: boolean; children: ReactNode }) => (
	<text x={n(x)} y={n(y)} textAnchor={anchor} className={strong ? 'db-chart-value' : 'db-chart-words'}>
		{children}
	</text>
);

/** Every value an axis has to hold: each one's own, or where the piles on top of each other end. */
function reach(chart: Chart, data: ChartData): number[] {
	if (!chart.stacked) return data.cells.flatMap((line) => line.map((cell) => cell.value)).filter((value) => value !== null);
	return data.groups.flatMap((_, at) => [1, -1].map((way) => data.cells.reduce((sum, line) => sum + Math.max(0, (line[at]!.value ?? 0) * way), 0) * way));
}

/** 竖柱, 横条 and 折线. `room`: how wide it may be without being gone along. */
export function drawAxes(chart: Chart, data: ChartData, room: number, scale: (values: number[], ticks: number) => Scale, id: string): Drawn {
	const { groups, series, cells, whole, ordered } = data;
	const upright = chart.kind !== 'bar';
	const lines = chart.kind === 'line';
	const narrow = room < 480;
	const beside = lines || chart.stacked ? 1 : series.length;
	const values = reach(chart, data);
	/** The value on each bar: of a chart not split, or of a whole pile (all one way, no row in it twice). */
	const single = series.length === 1 && !lines;
	const piled = chart.stacked && series.length > 1 && !data.repeated && values.every((value) => value >= 0);
	const saying = single || piled ? whole.map((cell) => cell.text) : null;
	const sayingWide = saying ? widest(saying) : 0;

	const names = groups.map((group) => group.label || '—');
	const nameWide = widest(names);
	const tall = narrow ? 220 : 280;
	const axis = scale(values, upright ? 5 : Math.max(2, Math.floor((room * 0.6) / 90)));
	const leftWide = upright ? Math.ceil(widest(axis.ticks.map((tick) => tick.text))) + 10 : Math.ceil(Math.min(nameWide, room * (narrow ? 0.34 : 0.3))) + 10;
	const least = ordered ? Math.max(14, beside * 5 + 4) : Math.max(narrow ? 48 : 56, beside * 8 + 8);
	const free = Math.max(60, room - leftWide - 1);
	const across = upright ? Math.max(free, groups.length * least) : 0;
	const band = upright ? across / Math.max(1, groups.length) : Math.max(28, beside * 14 + 8);
	const long = upright ? tall : groups.length * band;
	const twice = !upright && groups.length > 15;

	const headed = upright ? TOP : twice ? 24 : 4;
	/** Along the values' axis, in pixels. */
	const end = upright ? 0 : Math.max(40, free - (saying ? sayingWide + 12 : 14));
	const put = (value: number) => {
		const at = axis.place(value);
		return at === null ? null : upright ? headed + tall * (1 - at) : 1 + end * at;
	};
	const foot = put(axis.from > 0 || axis.to < 0 || chart.logY ? (axis.to < 0 ? axis.to : axis.from) : 0)!;
	const middle = (at: number) => (upright ? 0 : headed) + band * (at + 0.5);

	const thick = Math.min(band * (beside > 1 ? 0.84 : 0.66), beside > 1 ? beside * 26 : 34);
	const each = thick / beside;
	const own = chart.x?.type === 'select' || chart.x?.type === 'multi';
	const marks: Mark[] = [];
	let off = 0;
	const dense = lines && groups.length > 60;
	for (const [at, group] of groups.entries()) {
		const piles = { up: 0, down: 0 };
		for (const [which, one] of series.entries()) {
			const cell = cells[which]![at]!;
			if (cell.value === null || (!lines && series.length > 1 && !cell.rows.length)) continue;
			const way = cell.value < 0 ? 'down' : 'up';
			const from = chart.stacked ? put(piles[way])! : foot;
			if (chart.stacked) piles[way] += cell.value;
			const to = put(chart.stacked ? piles[way] : cell.value);
			if (to === null) {
				off += 1;
				continue;
			}
			const markId = `${group.id}\u001f${one.id}`;
			const ink = series.length > 1 ? inkOf(one, chart.series, which) : own && !lines ? inkOf(group, chart.x, 0) : { 'data-gray': !lines && group.rest ? group.rest : 0 };
			if (lines) {
				const x = middle(at);
				marks.push({ id: markId, group: at, series: which, x, y: to, draw: <path {...ink} d={shapeOf(which, x, to, 4)} className={dense ? 'db-chart-dot is-dense' : 'db-chart-dot'} data-chart-shape /> });
				continue;
			}
			const start = middle(at) - thick / 2 + (chart.stacked ? 0 : which * each);
			// (Two pixels of the page between two of a pile, or two beside each other.)
			const gap = chart.stacked && series.length > 1 && Math.abs(to - from) > 4 ? 2 * Math.sign(to - from) : 0;
			const wide = beside > 1 && each > 5 ? each - 2 : each;
			const outer = !chart.stacked || !cells.slice(which + 1).some((line) => (line[at]!.value ?? 0) * (way === 'up' ? 1 : -1) > 0);
			const [x, y] = upright ? [start + wide / 2, Math.min(to, from)] : [(from + to) / 2, start];
			marks.push({
				id: markId,
				group: at,
				series: which,
				x,
				y,
				draw: (
					<>
						{/* What is pointed at: all of its place, however short the bar. */}
						{!(chart.stacked && series.length > 1) && (
							<rect x={n(upright ? middle(at) - band / 2 + which * (band / beside) : 0)} y={n(upright ? headed : middle(at) - band / 2 + which * (band / beside))} width={n(upright ? band / beside : free)} height={n(upright ? tall : band / beside)} className="db-chart-hit" />
						)}
						<Fill d={bar(upright, start, wide, from, to - gap * (outer ? 0 : 1), outer)} ink={ink} texture={series.length > 1 ? which : 0} id={id} />
					</>
				),
			});
		}
	}

	const grid = axis.ticks.map(({ at, text }) => {
		const on = put(at)!;
		return upright ? <line key={text} x1={0} x2={across} y1={n(on)} y2={n(on)} className={at === 0 ? 'db-chart-zero' : 'db-chart-grid'} /> : <line key={text} x1={n(on)} x2={n(on)} y1={headed} y2={headed + long} className={at === 0 ? 'db-chart-zero' : 'db-chart-grid'} />;
	});
	// Along days and numbers, every so many named; of choices, each, on two lines at most.
	const every = ordered && upright ? Math.max(1, Math.ceil((nameWide + 10) / band)) : 1;
	const rowsOfNames = upright && !ordered ? names.map((name) => fitted(name, band - 6, WORDS, 2)) : [];
	const deep = upright ? 8 + LINE * (ordered ? 1 : Math.max(1, ...rowsOfNames.map((each) => each.length))) + 4 : twice ? 4 : 24;
	/** Where a name along the days or numbers is, all of it in sight; none where it would run into the one before. */
	let taken = -Infinity;
	const spots = names.map((name, at) => {
		if (!ordered) return middle(at);
		const half = wordsWidth(name, WORDS) / 2;
		const x = Math.max(half, Math.min(across - half, middle(at)));
		if (at % every || x - half < taken + 6) return null;
		taken = x + half;
		return x;
	});
	const nameWords = upright
		? names.map((name, at) =>
				spots[at] !== null ? (
					<text key={groups[at]!.id} x={n(spots[at]!)} y={headed + tall + LINE + 3} textAnchor="middle" className="db-chart-words">
						<title>{name}</title>
						{ordered ? name : rowsOfNames[at]!.map((line, index) => (
							<tspan key={index} x={n(middle(at))} dy={index ? LINE : 0}>
								{line}
							</tspan>
						))}
					</text>
				) : null,
			)
		: axis.ticks.flatMap(({ at, text }) => [...(twice ? [14] : []), ...(twice ? [] : [headed + long + 16])].map((y) => <Words key={`${text} ${y}`} x={Math.max(wordsWidth(text, WORDS) / 2, put(at)!)} y={y}>{text}</Words>));

	const fits = saying && (upright ? sayingWide <= band - 4 : true);
	const said = fits
		? saying.map((text, at) => {
				if (!text) return null;
				const value = whole[at]!.value!;
				const to = put(value);
				if (to === null) return null;
				const down = value < 0;
				return upright ? <Words key={groups[at]!.id} strong x={middle(at)} y={down ? to + 13 : to - 5}>{text}</Words> : <Words key={groups[at]!.id} strong x={(down ? foot : to) + 6} y={middle(at) + 4} anchor="start">{text}</Words>;
			})
		: null;

	const paths = lines
		? series.map((one, which) => {
				const points = cells[which]!.flatMap((cell, at) => {
					const y = cell.value === null ? null : put(cell.value);
					return y === null ? [] : [`${n(middle(at))} ${n(y)}`];
				});
				return points.length > 1 ? <path key={one.id} {...(series.length > 1 ? inkOf(one, chart.series, which) : { 'data-gray': 0 })} d={`M${points.join('L')}`} className={one.rest ? 'db-chart-line is-rest' : 'db-chart-line'} /> : null;
			})
		: null;

	const height = headed + long + deep;
	return {
		width: upright ? across : free,
		height,
		marks,
		under: <>{grid}{nameWords}{paths}</>,
		over: said,
		off,
		left: {
			width: leftWide,
			draw: upright
				? axis.ticks.map(({ at, text }) => <Words key={text} x={leftWide - 8} y={put(at)! + 4} anchor="end">{text}</Words>)
				: names.map((name, at) => (
						<text key={groups[at]!.id} x={leftWide - 8} y={n(middle(at) + 4)} textAnchor="end" className="db-chart-words">
							<title>{name}</title>
							{fitted(name, leftWide - 9, WORDS)[0]}
						</text>
					)),
		},
	};
}

/** 散点. */
export function drawPoints(chart: Chart, data: ChartPoints, room: number, scale: (values: number[], log: boolean, ticks: number) => Scale): Drawn {
	const { points, series } = data;
	const tall = room < 480 ? 240 : 320;
	const up = scale(points.map((point) => point.y), chart.logY, 5);
	const leftWide = Math.ceil(widest(up.ticks.map((tick) => tick.text))) + 10;
	const width = Math.max(60, room - leftWide - 1);
	const along = scale(points.map((point) => point.x), chart.logX, Math.max(2, Math.floor(width / 90)));
	const inset = 10;
	const x = (value: number) => inset + (width - 2 * inset) * along.place(value)!;
	const y = (value: number) => TOP + (tall - inset) * (1 - up.place(value)!);
	return {
		width,
		height: TOP + tall + 24,
		off: 0,
		under: (
			<>
				{up.ticks.map(({ at, text }) => <line key={text} x1={0} x2={width} y1={n(y(at))} y2={n(y(at))} className={at === 0 ? 'db-chart-zero' : 'db-chart-grid'} />)}
				{along.ticks.map(({ at, text }) => (
					<g key={text}>
						<line x1={n(x(at))} x2={n(x(at))} y1={TOP} y2={TOP + tall} className={at === 0 ? 'db-chart-zero' : 'db-chart-grid'} />
						<Words x={Math.max(wordsWidth(text, WORDS) / 2, Math.min(width - wordsWidth(text, WORDS) / 2, x(at)))} y={TOP + tall + 18}>{text}</Words>
					</g>
				))}
			</>
		),
		left: { width: leftWide, draw: up.ticks.map(({ at, text }) => <Words key={text} x={leftWide - 8} y={y(at) + 4} anchor="end">{text}</Words>) },
		marks: points.map((point, index) => {
			const at = { x: x(point.x), y: y(point.y) };
			// (Several rows at one place: larger.)
			return { id: point.id, group: index, series: point.series, ...at, draw: <path {...(series.length > 1 ? inkOf(series[point.series]!, chart.series, point.series) : { 'data-gray': 0 })} d={shapeOf(point.series, at.x, at.y, point.rows.length > 1 ? 6.5 : 4.5)} className="db-chart-dot" data-chart-shape /> };
		}),
	};
}

/** 环形: a slice for each group, from the top round; what has nothing, none. */
export function drawRing(chart: Chart, data: ChartData, size: number, id: string): Drawn {
	const values = data.cells[0]!.map((cell) => cell.value ?? 0);
	const sum = values.reduce((total, value) => total + value, 0);
	const [middle, outer, inner] = [size / 2, size / 2 - 3, size * 0.3];
	const on = (turn: number, r: number) => `${n(middle + r * Math.sin(turn * 2 * Math.PI))} ${n(middle - r * Math.cos(turn * 2 * Math.PI))}`;
	let from = 0;
	const marks = values.flatMap((value, at): Mark[] => {
		if (!value) return [];
		const to = from + value / sum;
		const half = (from + to) / 2;
		const big = to - from > 0.5 ? 1 : 0;
		// (All of it: two halves, as an arc from a point to itself is none.)
		const d = to - from > 0.9999
			? [outer, inner].map((r, index) => `M${on(0, r)}A${r} ${r} 0 1 ${1 - index} ${on(0.5, r)}A${r} ${r} 0 1 ${1 - index} ${on(1, r)}Z`).join('')
			: `M${on(from, outer)}A${outer} ${outer} 0 ${big} 1 ${on(to, outer)}L${on(to, inner)}A${inner} ${inner} 0 ${big} 0 ${on(from, inner)}Z`;
		from = to;
		const r = (outer + inner) / 2;
		const group = data.groups[at]!;
		return [{ id: `${group.id}\u001fall`, group: at, series: 0, x: middle + r * Math.sin(half * 2 * Math.PI), y: middle - r * Math.cos(half * 2 * Math.PI), draw: <Fill d={d} ink={inkOf(group, chart.x, at)} texture={at} id={id} /> }];
	});
	return { width: size, height: size, marks, under: null, off: 0 };
}
