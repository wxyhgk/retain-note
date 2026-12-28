import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { X } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { calcName, CardValue, chartData, chartOf, chartPoints, freeColumnName, RowMore, RowTitle, scaleOf, shown, TITLE, typeName, useCards, useRowMenu, type Chart, type ChartData, type ChartGroup, type ChartPoints, type Column, type Row } from './DatabaseChart.host';
import { drawAxes, drawPoints, drawRing, inkOf, shapeOf, Textures, TEXTURES, type Drawn, type Mark } from './database-chart-draw';
import type { Database } from './DatabaseView';

/** The most rows listed at once under a chart; the rest by a button. */
const LISTED = 50;

/** What one mark is of: said to who points at it, goes to it with the keys, or has it read out. */
type Detail = {
	title: string;
	/** Its rows, listed when it is clicked. */
	rows: Row[];
	lines: Array<{ name: string; value: string; ink?: object; shape?: number; on?: boolean }>;
	spoken: string;
};
/** What is listed under the chart: a mark's rows, or those not drawn. */
type Picked = { mark: string } | 'left' | null;

/**
 * The chart, as Notion's, and a scatter besides: the rows shown put together by a column and counted (or summed,
 * averaged… by a column of numbers), drawn as bars, a line or a ring; or two columns of numbers against each other. What
 * it shows is in 视图设置 › 图表 (DatabaseChartSettings.tsx). A bar, slice or point pointed at (or gone to: one Tab,
 * then the arrows) says what it is; clicked (Enter), its rows are listed under it, each opened as in the list. The same
 * numbers are in a table for who cannot see it.
 */
export function DatabaseChart({ database, rows }: { database: Database; rows: Row[] }) {
	const { config, rows: all } = database;
	const chart = useMemo(() => chartOf(config), [config]);
	// A row just made: there is nowhere in a chart to type its title, so beside it.
	const editing = database.editing;
	const made = editing?.column === TITLE && !editing.inPeek ? editing.slug : null;
	useEffect(() => {
		if (!made || document.querySelector(`.db-chart-list [data-chart-row="${CSS.escape(made)}"]`)) return;
		database.setEditing(null);
		database.peekRow(made);
		// (Not called off when this runs again, which it does at once: no row is being named here any more.)
		const named = (tries: number) => {
			const title = document.querySelector<HTMLElement>(`[data-database-peek="${CSS.escape(made)}"] [data-database-peek-title]`);
			if (title) title.focus();
			else if (tries) setTimeout(() => named(tries - 1), 50);
		};
		setTimeout(() => named(40));
	}, [made]);

	if (chart.kind === 'scatter' && (!chart.x || !chart.y)) return <NoNumbers database={database} has={(chart.x ?? chart.y)?.name ?? null} />;
	if (!all?.length) return <p className="db-note" role="status" data-chart-empty>{t('还没有行。新建几行，图就画在这里。')}</p>;
	// (No row passes: said under the view, as in every view.)
	if (!rows.length) return null;
	return chart.kind === 'scatter' ? <Scatter database={database} rows={rows} chart={chart} /> : <Groups database={database} rows={rows} chart={chart} />;
}

const unitName = (by: Chart['by']) => (by === 'day' ? t('天') : by === 'week' ? t('周') : by === 'month' ? t('月') : by === 'year' ? t('年') : '');

/** Bars, a line, a ring. */
function Groups({ database, rows, chart }: { database: Database; rows: Row[]; chart: Chart }) {
	const id = `chart${useId().replace(/[^\w]/gu, '')}`;
	const [frame, room] = useRoom();
	const data = useMemo(() => chartData(rows, chart), [rows, chart]);
	const ring = chart.kind === 'donut';
	const measure = chart.y ? `${calcName(chart.calc)} · ${chart.y.name}` : t('行数');
	const values = data.cells.flatMap((line) => line.map((cell) => cell.value)).filter((value) => value !== null);
	const wrong = !data.groups.length
		? t('这些行都没填「{name}」。', { name: chart.x!.name })
		: !values.length
			? t('这些行的「{name}」都没有数字，画不出{calc}。', { name: chart.y!.name, calc: calcName(chart.calc) })
			: ring && values.some((value) => value < 0)
				? t('「{name}」有负数，画不成占比；换成竖柱或横条能看。', { name: chart.y!.name })
				: ring && !values.some(Boolean)
					? t('各组的「{name}」都是 0，画不成占比。', { name: chart.y!.name })
					: '';
	const drawn = useMemo(() => {
		if (wrong || !room) return null;
		if (ring) return drawRing(chart, data, Math.min(240, room), id);
		return drawAxes(chart, data, room, (each, ticks) => scaleOf(each, { zero: chart.kind !== 'line' || chart.calc === 'count', log: chart.logY, whole: chart.calc === 'count', ticks }), id);
	}, [data, chart, room, wrong, id]);
	const sum = ring ? values.reduce((total, value) => total + value, 0) : 0;
	const share = (value: number | null) => (ring && value !== null && sum ? `${Number(((value / sum) * 100).toFixed(1))}%` : '');
	const split = data.series.length > 1 || Boolean(chart.series);
	const count = (many: number) => t('{count} 行', { count: many });
	const detail = (mark: Mark): Detail => {
		const group = data.groups[mark.group]!;
		const one = data.series[mark.series]!;
		const cell = data.cells[mark.series]![mark.group]!;
		const title = group.label || t('未填');
		const lines: Detail['lines'] = split
			? data.series.flatMap((each, at) => {
					const { value, text, rows: has } = data.cells[at]![mark.group]!;
					return value === null || (!has.length && at !== mark.series) ? [] : [{ name: each.label, value: text, ink: inkOf(each, chart.series, at), on: at === mark.series, ...(chart.kind === 'line' ? { shape: at } : {}) }];
				})
			: [{ name: [measure, share(cell.value)].filter(Boolean).join(' · '), value: cell.text, on: true }];
		if (split && (chart.calc === 'count' || chart.calc === 'sum') && lines.length > 1) lines.push({ name: t('合计'), value: data.whole[mark.group]!.text });
		if (chart.y) lines.push({ name: '', value: count(cell.rows.length) });
		return {
			title,
			rows: cell.rows,
			lines,
			spoken: [title, ...(split ? [one.label] : []), `${measure} ${cell.text}`, share(cell.value), ...(chart.y ? [count(cell.rows.length)] : [])].filter(Boolean).join(t('，')),
		};
	};
	const by = unitName(data.by);
	const across = `${chart.x!.name}${by ? `（${by}）` : ''}`;
	const notes = [
		data.repeated && (chart.calc === 'count' || chart.calc === 'sum') ? t('有的行选了几项，每一项都算了它，所以各组加起来比合计多：合计 {total}。', { total: data.total.text }) : '',
		data.wider ? (by ? t('分得太细画不下，改成了按{unit}归。', { unit: by }) : t('分得太细画不下，改成了更宽的段。')) : '',
		drawn?.off ? t('{count} 处的值不大于 0，对数轴上画不出。', { count: drawn.off }) : '',
	];
	return (
		<Framed
			database={database}
			chart={chart}
			frame={frame}
			drawn={drawn}
			textures={id}
			detail={detail}
			top={ring ? '' : chart.kind === 'bar' ? across : measure}
			bottom={ring ? '' : chart.kind === 'bar' ? measure : across}
			label={t('{kind}：{measure}，按{column}', { kind: kindName(chart.kind), measure, column: across })}
			wrong={wrong}
			notes={notes}
			left={data.without}
			leftNote={chart.y ? t('{count} 行的「{name}」没有数字，没算进去', { count: data.without.length, name: chart.y.name }) : ''}
			legend={split && !ring ? data.series.map((each, at) => ({ group: each, ink: inkOf(each, chart.series, at), at })) : []}
			centre={ring ? <><strong>{data.total.text}</strong><span>{measure}</span></> : null}
			beside={
				ring ? (
					<ul className="db-chart-shares">
						{data.groups.map((group, at) => (
							<li key={group.id}>
								<Swatch ink={inkOf(group, chart.x, at)} texture={at} id={id} />
								<span className="db-chart-share-name" title={group.label}>{group.label}</span>
								<span className="db-chart-share-value">{data.cells[0]![at]!.text || '—'}</span>
								<span className="db-chart-share-part">{share(data.cells[0]![at]!.value)}</span>
							</li>
						))}
					</ul>
				) : null
			}
			table={<GroupsTable data={data} head={across} measure={measure} split={split} share={share} />}
		/>
	);
}

/** Two columns of numbers against each other, a point a row. */
function Scatter({ database, rows, chart }: { database: Database; rows: Row[]; chart: Chart }) {
	const [frame, room] = useRoom();
	const data = useMemo(() => chartPoints(rows, chart), [rows, chart]);
	const [across, up] = [chart.x!.name, chart.y!.name];
	const log = chart.logX || chart.logY;
	const drawn = useMemo(() => (data.points.length && room ? drawPoints(chart, data, room, (values, byTen, ticks) => scaleOf(values, { log: byTen, ticks })) : null), [data, chart, room]);
	const split = Boolean(chart.series);
	const titleOf = (row: Row) => row.title || t('无标题');
	const detail = (mark: Mark): Detail => {
		const point = data.points[mark.group]!;
		const series = data.series[point.series]!;
		const names = point.rows.slice(0, 3).map(titleOf).join(t('、'));
		const title = point.rows.length > 3 ? t('{names} 等 {count} 行', { names, count: point.rows.length }) : names;
		return {
			title,
			rows: point.rows,
			lines: [
				{ name: across, value: shown(point.x), on: true },
				{ name: up, value: shown(point.y), on: true },
				...(split ? [{ name: chart.series!.name, value: series.label, ink: inkOf(series, chart.series, point.series), shape: point.series }] : []),
			],
			spoken: [title, `${across} ${shown(point.x)}`, `${up} ${shown(point.y)}`, ...(split ? [series.label] : [])].join(t('，')),
		};
	};
	return (
		<Framed
			database={database}
			chart={chart}
			frame={frame}
			drawn={drawn}
			detail={detail}
			top={up}
			bottom={across}
			label={t('散点：{up} 对 {across}', { up, across })}
			wrong={data.points.length ? '' : log ? t('没有一行的「{across}」和「{up}」都有数字，又能放在对数轴上（要大于 0）。', { across, up }) : t('没有一行的「{across}」和「{up}」都有数字。', { across, up })}
			left={data.without}
			leftNote={log ? t('{count} 行没画上：缺数字，或不大于 0 放不进对数轴', { count: data.without.length }) : t('{count} 行没画上：「{across}」或「{up}」没有数字', { count: data.without.length, across, up })}
			legend={split ? data.series.map((group, at) => ({ group, ink: inkOf(group, chart.series, at), at })) : []}
			table={
				<table>
					<caption>{t('{up} 对 {across}', { up, across })}</caption>
					<thead>
						<tr>{[TITLE, across, up, ...(split ? [chart.series!.name] : [])].map((name) => <th key={name} scope="col">{name}</th>)}</tr>
					</thead>
					<tbody>
						{data.points.flatMap((point) => point.rows.map((row) => (
							<tr key={row.slug}>
								<th scope="row">{titleOf(row)}</th>
								<td>{shown(point.x)}</td>
								<td>{shown(point.y)}</td>
								{split && <td>{data.series[point.series]!.label}</td>}
							</tr>
						)))}
					</tbody>
				</table>
			}
		/>
	);
}

const kindName = (kind: Chart['kind']) => ({ column: t('竖柱'), bar: t('横条'), line: t('折线'), donut: t('环形'), scatter: t('散点') })[kind];

function GroupsTable({ data, head, measure, split, share }: { data: ChartData; head: string; measure: string; split: boolean; share(value: number | null): string }) {
	const parts = data.cells[0]!.some((cell) => share(cell.value));
	return (
		<table>
			<caption>{measure}</caption>
			<thead>
				<tr>
					<th scope="col">{head}</th>
					{split ? data.series.map((each) => <th key={each.id} scope="col">{each.label}</th>) : <th scope="col">{measure}</th>}
					{parts && <th scope="col">{t('占比')}</th>}
				</tr>
			</thead>
			<tbody>
				{data.groups.map((group, at) => (
					<tr key={group.id}>
						<th scope="row">{group.label}</th>
						{data.cells.map((line, which) => <td key={which}>{line[at]!.text}</td>)}
						{parts && <td>{share(data.cells[0]![at]!.value)}</td>}
					</tr>
				))}
			</tbody>
		</table>
	);
}

/** How wide there is room for, as it changes. */
function useRoom(): [React.RefObject<HTMLDivElement | null>, number] {
	const frame = useRef<HTMLDivElement>(null);
	const [room, setRoom] = useState(0);
	useLayoutEffect(() => {
		const at = frame.current;
		if (!at) return;
		const measure = () => setRoom(Math.floor(at.clientWidth));
		measure();
		const watch = new ResizeObserver(measure);
		watch.observe(at);
		return () => watch.disconnect();
	}, []);
	return [frame, room];
}

function Swatch({ ink, texture, shape, id }: { ink: object; texture?: number; shape?: number; id?: string }) {
	return (
		<svg className="db-chart-swatch" width={12} height={12} viewBox="0 0 12 12" aria-hidden {...ink}>
			{shape !== undefined ? <path d={shapeOf(shape, 6, 6, 4)} className="db-chart-fill" /> : <rect width={12} height={12} rx={2} className="db-chart-fill" />}
			{texture !== undefined && texture % TEXTURES > 0 && <rect width={12} height={12} rx={2} fill={`url(#${id}-${texture % TEXTURES})`} />}
		</svg>
	);
}

/** The marks, drawn once for the data and the room there is (not as the pointer goes over them). */
const Marks = memo(function Marks({ drawn, label, textures, detail }: { drawn: Drawn; label: string; textures?: string; detail: { current: (mark: Mark) => Detail } }) {
	return (
		<svg width={drawn.width} height={drawn.height} role="group" aria-label={label} data-chart-drawing>
			{textures && <Textures id={textures} />}
			<g aria-hidden>{drawn.under}</g>
			{drawn.marks.map((mark) => (
				<g key={mark.id} role="button" aria-label={detail.current(mark).spoken} tabIndex={-1} className="db-chart-mark" data-chart-mark={mark.id}>
					{mark.draw}
				</g>
			))}
			{drawn.over && <g aria-hidden className="db-chart-said">{drawn.over}</g>}
		</svg>
	);
});

type FramedProps = {
	database: Database;
	chart: Chart;
	frame: React.RefObject<HTMLDivElement | null>;
	/** null: not drawn yet, or cannot be (`wrong` says why). */
	drawn: Drawn | null;
	textures?: string;
	detail(mark: Mark): Detail;
	/** What the upright axis is of, and the other. */
	top: string;
	bottom: string;
	label: string;
	wrong: string;
	notes?: string[];
	/** The rows not in it, and what is said of them. */
	left: Row[];
	leftNote: string;
	legend: Array<{ group: ChartGroup; ink: object; at: number }>;
	centre?: ReactNode;
	beside?: ReactNode;
	table: ReactNode;
};

/** What every kind of chart has around it: its axes' names, its legend, the details of what is pointed at, the keys, what was clicked listed. */
function Framed({ database, chart, frame, drawn, textures, detail, top, bottom, label, wrong, notes = [], left, leftNote, legend, centre, beside, table }: FramedProps) {
	const root = useRef<HTMLDivElement>(null);
	const canvas = useRef<HTMLDivElement>(null);
	const latest = useRef(detail);
	latest.current = detail;
	/** The mark whose details are shown, and where (in the frame's pixels). */
	const [tip, setTip] = useState<{ id: string; x: number; y: number; under: boolean } | null>(null);
	const [picked, setPicked] = useState<Picked>(null);
	/** Clicked with the keys: they go on in the list. */
	const [keyed, setKeyed] = useState(false);
	const marks = drawn?.marks ?? [];
	/** A point is small, a line thin: the nearest is meant, not only what is just under the pointer. */
	const near = chart.kind === 'line' || chart.kind === 'scatter';
	const flat = chart.kind === 'scatter' || chart.kind === 'donut';
	const elementOf = (id: string) => canvas.current?.querySelector<SVGGElement>(`[data-chart-mark="${CSS.escape(id)}"]`) ?? null;

	// One of them is where Tab comes in: the one the keys were on last, else the first.
	useLayoutEffect(() => {
		const all = canvas.current?.querySelectorAll('[data-chart-mark]');
		if (all?.length && !canvas.current!.querySelector('[data-chart-mark][tabindex="0"]')) all[0]!.setAttribute('tabindex', '0');
	});
	useEffect(() => setTip(null), [drawn]);

	const show = (id: string | null) => {
		if (id === null) return setTip(null);
		if (tip?.id === id) return;
		const box = frame.current?.getBoundingClientRect();
		const at = elementOf(id)?.querySelector('[data-chart-shape]')?.getBoundingClientRect();
		if (!box || !at) return;
		// (Its middle, or as much of it as there is room to see.)
		const half = Math.min(110, box.width / 2);
		const y = chart.kind === 'donut' ? at.top + at.height / 2 - box.top : at.top - box.top;
		const under = y < 90;
		setTip({ id, x: Math.max(half, Math.min(box.width - half, at.left + at.width / 2 - box.left)), y: under ? (chart.kind === 'donut' ? y : at.bottom - box.top) : y, under });
	};
	const markAt = (event: { target: EventTarget; clientX: number; clientY: number }): string | null => {
		const on = (event.target as Element).closest?.('[data-chart-mark]')?.getAttribute('data-chart-mark') ?? null;
		const area = canvas.current?.querySelector('[data-chart-drawing]')?.getBoundingClientRect();
		if (!near || !area) return on;
		const [x, y] = [event.clientX - area.left, event.clientY - area.top];
		if (y < 0 || y > area.height) return null;
		let best: Mark | null = null;
		let far = Infinity;
		for (const mark of marks) {
			// (A line: the nearest along, then up and down.)
			const away = chart.kind === 'line' ? Math.abs(mark.x - x) * 1e4 + Math.abs(mark.y - y) : Math.hypot(mark.x - x, mark.y - y);
			if (away < far) [best, far] = [mark, away];
		}
		return chart.kind === 'scatter' && far > 28 ? null : (best?.id ?? null);
	};
	const pick = (id: string, byKey: boolean) => {
		setKeyed(byKey);
		setPicked((before) => (!byKey && before && before !== 'left' && before.mark === id ? null : { mark: id }));
	};
	const go = (event: KeyboardEvent<HTMLDivElement>) => {
		const from = (event.target as Element).closest?.('[data-chart-mark]')?.getAttribute('data-chart-mark');
		const at = marks.findIndex((mark) => mark.id === from);
		if (at < 0 || event.metaKey || event.ctrlKey || event.altKey) return;
		if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			return pick(marks[at]!.id, true);
		}
		if (event.key === 'Escape' && tip) {
			event.stopPropagation();
			return setTip(null);
		}
		const way = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
		let next: Mark | undefined;
		if (event.key === 'Home') next = marks[0];
		else if (event.key === 'End') next = marks.at(-1);
		else if (way && flat) next = marks[at + way];
		else if (way) {
			const { group, series } = marks[at]!;
			const along = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
			// Along the groups the same series, and across them the series of one; a chart not split has only the one way.
			const groups = marks.every((mark) => mark.series === 0) || along === (chart.kind !== 'bar');
			// (Up is up: a pile's next is over the one before, a line's as the legend has them.)
			const step = !groups && chart.kind === 'column' && chart.stacked ? -way : way;
			const line = marks.filter((mark) => (groups ? mark.series === series : mark.group === group));
			next = line[line.indexOf(marks[at]!) + (groups ? way : step)];
		} else return;
		event.preventDefault();
		event.stopPropagation();
		if (next) elementOf(next.id)?.focus();
	};
	const focused = (target: Element) => {
		const on = target.closest('[data-chart-mark]');
		if (!on) return;
		for (const each of canvas.current!.querySelectorAll('[data-chart-mark][tabindex="0"]')) if (each !== on) each.setAttribute('tabindex', '-1');
		on.setAttribute('tabindex', '0');
		if (!on.matches(':focus-visible')) return;
		on.querySelector('[data-chart-shape]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		show(on.getAttribute('data-chart-mark'));
	};

	const tipped = tip && marks.find((mark) => mark.id === tip.id);
	const said = tipped ? detail(tipped) : null;
	const chosen = picked && picked !== 'left' ? marks.find((mark) => mark.id === picked.mark) : undefined;
	const chosenOf = chosen ? detail(chosen) : null;
	const list = picked === 'left' ? (left.length ? { title: leftNote, rows: left } : null) : chosenOf ? { title: chosenOf.spoken, rows: chosenOf.rows } : null;
	const back = () => {
		const was = picked;
		setPicked(null);
		requestAnimationFrame(() => (was && was !== 'left' ? elementOf(was.mark) : root.current?.querySelector<HTMLElement>('[data-chart-left]'))?.focus({ preventScroll: true }));
	};
	const remarks = notes.filter(Boolean);
	return (
		<div ref={root} className="db-chart" data-database-chart={chart.kind}>
			{(top || legend.length > 0) && (
				<div className="db-chart-head" aria-hidden>
					<span className="db-chart-name" data-chart-measure>{top}</span>
					{legend.length > 0 && (
						<ul className="db-chart-legend" data-chart-legend>
							{legend.map(({ group, ink, at }) => (
								<li key={group.id}>
									{near ? <Swatch ink={ink} shape={at} /> : <Swatch ink={ink} texture={at} id={textures} />}
									<span title={group.label}>{group.label}</span>
								</li>
							))}
						</ul>
					)}
				</div>
			)}
			<div
				ref={frame}
				className={chart.kind === 'donut' ? 'db-chart-frame is-ring' : 'db-chart-frame'}
				onPointerMove={(event: PointerEvent) => event.pointerType !== 'touch' && show(markAt(event))}
				onPointerLeave={() => setTip(null)}
				onClick={(event: MouseEvent) => {
					// (Pressed by a screen reader: no place, the one it is on.)
					const id = event.detail === 0 ? ((event.target as Element).closest('[data-chart-mark]')?.getAttribute('data-chart-mark') ?? null) : markAt(event);
					if (id) pick(id, event.detail === 0);
				}}
				onKeyDown={go}
				onFocus={(event) => focused(event.target)}
				onBlur={() => setTip(null)}
			>
				{wrong && (
					<p className="db-note" role="status" data-chart-wrong>
						{wrong}
					</p>
				)}
				{drawn && (
					<div ref={canvas} className="db-chart-canvas">
						{drawn.left && (
							<svg width={drawn.left.width} height={drawn.height} aria-hidden data-chart-axis>
								{drawn.left.draw}
							</svg>
						)}
						<div className="db-chart-scroll" onScroll={() => tip && setTip(null)}>
							<Marks drawn={drawn} label={label} textures={textures} detail={latest} />
						</div>
						{centre && <div className="db-chart-centre" aria-hidden>{centre}</div>}
					</div>
				)}
				{drawn && beside}
				{tip && said && (
					<div className={tip.under ? 'db-chart-tip is-under' : 'db-chart-tip'} style={{ left: tip.x, top: tip.y }} aria-hidden data-chart-tip>
						<div className="db-chart-tip-title">{said.title}</div>
						{said.lines.map((line, index) => (
							<div key={index} className={line.on ? 'db-chart-tip-line is-on' : 'db-chart-tip-line'}>
								{line.ink && <Swatch ink={line.ink} shape={line.shape} />}
								<b>{line.value}</b>
								<span>{line.name}</span>
							</div>
						))}
					</div>
				)}
			</div>
			{bottom && !wrong && <div className="db-chart-name is-across" aria-hidden>{bottom}</div>}
			{(remarks.length > 0 || left.length > 0) && (
				<div className="db-chart-notes" data-chart-notes>
					{remarks.map((note) => <span key={note}>{note}</span>)}
					{left.length > 0 && (
						<button type="button" data-chart-left aria-expanded={picked === 'left'} onClick={(event) => { setKeyed(event.detail === 0); setPicked(picked === 'left' ? null : 'left'); }}>
							{leftNote}
						</button>
					)}
				</div>
			)}
			{list && <Listed key={picked === 'left' ? 'left' : picked!.mark} database={database} title={list.title} rows={list.rows} focus={keyed} close={back} />}
			<div className="db-chart-table" data-chart-table>{!wrong && table}</div>
		</div>
	);
}

/** The rows of what was clicked, each a line as in the list: opened, its menu, the values of the columns shown. */
function Listed({ database, title, rows, focus, close }: { database: Database; title: string; rows: Row[]; focus: boolean; close(): void }) {
	const [most, setMost] = useState(LISTED);
	const at = useRef<HTMLElement>(null);
	const rowMenu = useRowMenu(database);
	const card = useCards(database, rowMenu.ask);
	const columns: Column[] = database.config.columns.filter((column) => !column.hidden);
	useEffect(() => {
		if (focus) at.current?.querySelector<HTMLElement>('[data-chart-row]')?.focus();
		at.current?.scrollIntoView({ block: 'nearest' });
	}, []);
	return (
		<section
			ref={at}
			className="db-chart-list"
			aria-label={title}
			data-chart-list
			onKeyDown={(event) => {
				// (A row open beside it is closed first.)
				if (event.key !== 'Escape' || event.defaultPrevented || (event.target as Element).matches('input, textarea') || document.querySelector('[data-database-peek]')) return;
				event.preventDefault();
				event.stopPropagation();
				close();
			}}
		>
			{rowMenu.menu}
			<header className="db-chart-list-head">
				<span title={title}>{title}</span>
				<button type="button" className="db-icon-button" aria-label={t('收起')} title={t('收起')} data-chart-list-close onClick={close}>
					<X aria-hidden />
				</button>
			</header>
			<div className="db-list">
				{rows.slice(0, most).map((row) => (
					<article key={row.slug} data-chart-row={row.slug} className="db-list-row" {...card(row)}>
						<RowTitle row={row} database={database} />
						<div className="db-event-values">
							{columns.map((column) => <CardValue key={column.name} column={column} value={row.props[column.name]} />)}
						</div>
						<RowMore row={row} like={{}} database={database} />
					</article>
				))}
			</div>
			{!rows.length && <p className="db-note">{t('这里没有行。')}</p>}
			{rows.length > most && (
				<button type="button" className="db-day-more" data-chart-list-more onClick={() => setMost(most + 200)}>
					{t('还有 {count} 条', { count: rows.length - most })}
				</button>
			)}
		</section>
	);
}

/** A scatter without its two columns of numbers: what is missing, and one added here. */
function NoNumbers({ database, has }: { database: Database; has: string | null }) {
	const { config, change } = database;
	return (
		<div className="db-empty" data-chart-no-numbers>
			<p>{has ? t('散点图要两个数字属性，一个横着、一个竖着，现在只有「{name}」。', { name: has }) : t('散点图要两个数字属性，一个横着、一个竖着，这个数据库还没有数字属性。')}</p>
			<div className="db-empty-actions">
				<button type="button" className="db-chip is-on" data-chart-make-number onClick={() => change({ ...config, columns: [...config.columns, { name: freeColumnName(config, typeName('number')), type: 'number' }] })}>
					{t('加一个「数字」属性')}
				</button>
				<button type="button" className="db-chip" data-chart-use-columns onClick={() => change({ ...config, chart: { ...config.chart, kind: 'column' } })}>
					{t('换成竖柱')}
				</button>
			</div>
		</div>
	);
}
