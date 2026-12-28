/**
 * What a chart (the 图表 view) shows, as kept in its view's settings (config.ts), under a name of its own:
 *
 *     "chart": { "kind": "line", "x": "日期", "by": "month", "calc": "average", "y": "能量", "series": "方法" }
 *
 * What is not there is as a new chart has it (upright bars of how many rows), and is worked out from the columns there
 * are as it is drawn (chartOf). A RetainNote from before charts shows the view as a table and writes `chart` back as it is.
 */

import { TITLE, type Column, type ColumnType, type DatabaseConfig } from './config.ts';

/** 竖柱, 横条, 折线, 环形, 散点 (two columns of numbers against each other). */
export type ChartKind = 'column' | 'bar' | 'line' | 'donut' | 'scatter';
export const CHART_KINDS: ChartKind[] = ['column', 'bar', 'line', 'donut', 'scatter'];
/** What is worked out of each group's rows: how many there are, or this of a column of numbers. */
export type ChartCalc = 'count' | 'sum' | 'average' | 'median' | 'min' | 'max';
export const CHART_CALCS: ChartCalc[] = ['count', 'sum', 'average', 'median', 'min', 'max'];
export type ChartUnit = 'day' | 'week' | 'month' | 'year';
export const CHART_UNITS: ChartUnit[] = ['day', 'week', 'month', 'year'];

export type ChartSettings = {
	kind?: ChartKind;
	/** The column its groups are by (标题 too); a scatter's, of numbers. */
	x?: string;
	/** How the values of `x` are put together: days by a unit (none said: the month); numbers each by itself (`value`), or in steps this wide (none said: as wide as reads well). */
	by?: ChartUnit | 'value' | number;
	/** None said: how many rows. */
	calc?: ChartCalc;
	/** The column of numbers `calc` is of; a scatter's upright one. */
	y?: string;
	/** The column each group is split by. */
	series?: string;
	/** The series beside each other, not on top of each other. */
	grouped?: boolean;
	/** The rows with nothing in `x` (or `series`) left out. */
	hideEmpty?: boolean;
	/** The axes by powers of ten (`logX`: a scatter's only). */
	logX?: boolean;
	logY?: boolean;
};
const CHART_FIELDS = new Set(['kind', 'x', 'by', 'calc', 'y', 'series', 'grouped', 'hideEmpty', 'logX', 'logY']);

/** What a chart's groups are by: a column, or the rows' titles. */
export type ChartColumn = Column | { name: string; type: 'title' };
const SERIES_TYPES: ColumnType[] = ['select', 'multi', 'checkbox', 'text'];
/** The columns a chart may be split into series by (a scatter's point is one row: not by several choices). */
export const seriesColumns = (columns: Column[], kind: ChartKind) => (kind === 'donut' ? [] : columns.filter((column) => SERIES_TYPES.includes(column.type) && !(kind === 'scatter' && column.type === 'multi')));
/** Whether `by` says how a column of `type` is put together. */
export const fitsBy = (type: ColumnType | 'title' | undefined, by: unknown): by is NonNullable<ChartSettings['by']> =>
	type === 'date' ? CHART_UNITS.includes(by as ChartUnit) : type === 'number' && (by === 'value' || (typeof by === 'number' && Number.isFinite(by) && by > 0));

/** A chart's settings as written, checked against the columns there are: what is not right left out; nothing left, none. What is not known here is kept. */
export function readChart(raw: unknown, columns: Column[]): ChartSettings | undefined {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
	const asked = raw as Record<string, unknown>;
	const typeOf = (name: unknown) => (name === TITLE ? 'title' : columns.find((column) => column.name === name)?.type);
	const x = typeOf(asked.x);
	const kept: ChartSettings = {
		...(CHART_KINDS.includes(asked.kind as ChartKind) ? { kind: asked.kind as ChartKind } : {}),
		...(x ? { x: asked.x as string } : {}),
		...(fitsBy(x, asked.by) ? { by: asked.by } : {}),
		...(CHART_CALCS.includes(asked.calc as ChartCalc) ? { calc: asked.calc as ChartCalc } : {}),
		...(typeOf(asked.y) === 'number' ? { y: asked.y as string } : {}),
		...(SERIES_TYPES.includes(typeOf(asked.series) as ColumnType) ? { series: asked.series as string } : {}),
		...Object.fromEntries((['grouped', 'hideEmpty', 'logX', 'logY'] as const).filter((name) => asked[name] === true).map((name) => [name, true])),
		...Object.fromEntries(Object.entries(asked).filter(([name]) => !CHART_FIELDS.has(name))),
	};
	return Object.keys(kept).length ? kept : undefined;
}

/** A column renamed in a chart's settings. */
export function renamedChart(chart: ChartSettings, from: string, to: string): ChartSettings {
	const { x, y, series } = chart;
	return { ...chart, ...(x === from ? { x: to } : {}), ...(y === from ? { y: to } : {}), ...(series === from ? { series: to } : {}) };
}

/** A chart as it is drawn: its settings, what is not said (or cannot be, with the columns there are) filled in. */
export type Chart = {
	kind: ChartKind;
	/** null: a scatter's, with no column of numbers for it. */
	x: ChartColumn | null;
	by: ChartUnit | 'value' | number | null;
	calc: ChartCalc;
	y: Column | null;
	series: Column | null;
	stacked: boolean;
	hideEmpty: boolean;
	logX: boolean;
	logY: boolean;
};

export function chartOf({ columns, chart = {} }: Pick<DatabaseConfig, 'columns' | 'chart'>): Chart {
	const kind = chart.kind ?? 'column';
	const numbers = columns.filter((column) => column.type === 'number');
	const named = (name: string | undefined) => columns.find((column) => column.name === name);
	const y = numbers.find((column) => column.name === chart.y) ?? null;
	const series = seriesColumns(columns, kind).find((column) => column.name === chart.series) ?? null;
	const shared = { kind, hideEmpty: chart.hideEmpty === true };
	if (kind === 'scatter') {
		const across = numbers.find((column) => column.name === chart.x && column !== y) ?? numbers.find((column) => column !== y) ?? null;
		return { ...shared, x: across, by: null, calc: 'count', y: y ?? numbers.find((column) => column !== across) ?? null, series, stacked: false, logX: chart.logX === true, logY: chart.logY === true };
	}
	const x: ChartColumn = (chart.x === TITLE ? undefined : (named(chart.x) ?? (chart.x === undefined ? firstGroups(columns) : undefined))) ?? { name: TITLE, type: 'title' };
	// Parts of a whole are counted or summed: nothing else adds up to it.
	const asked = y ? (chart.calc ?? 'count') : 'count';
	const calc = kind === 'donut' && asked !== 'count' ? 'sum' : asked;
	const logY = kind !== 'donut' && chart.logY === true;
	return {
		...shared,
		x,
		by: x.type === 'date' ? (fitsBy('date', chart.by) ? chart.by : 'month') : x.type === 'number' && fitsBy('number', chart.by) ? chart.by : null,
		calc,
		y: calc === 'count' ? null : y,
		series: series && series.name !== x.name ? series : null,
		// (On top of each other only what adds up, and not where a step is ten times the one before.)
		stacked: (kind === 'column' || kind === 'bar') && chart.grouped !== true && (calc === 'count' || calc === 'sum') && !logY,
		logX: false,
		logY,
	};
}

/** The column a new chart's groups are by: the first of choices, else of boxes, else of days. None: the titles. */
export function firstGroups(columns: Column[]): Column | undefined {
	for (const types of [['select', 'multi'], ['checkbox'], ['date']]) {
		const found = columns.find((column) => types.includes(column.type));
		if (found) return found;
	}
	return undefined;
}

/** The settings of a chart just made: its groups' column said, so that one added later does not take its place. */
export function newChart(columns: Column[], chart: ChartSettings = {}): ChartSettings {
	return chart.x ? chart : { ...chart, x: firstGroups(columns)?.name ?? TITLE };
}
