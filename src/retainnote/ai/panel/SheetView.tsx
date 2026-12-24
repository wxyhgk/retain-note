import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { t } from '@blog/i18n/index.mjs';
import type { DocumentFailure } from '@blog/office/bytes.ts';
import { DEFAULT_COL, DEFAULT_ROW, type SheetData, type SheetOptions } from '@blog/office/sheet-data.ts';
import type { PreviewEncoding } from '@blog/office/preview-text.mjs';
import { cellText, columnName, firstCellFrom, indexAt, makeAxis, mergesIn, sizeOf, startOf, textAt, type Axis } from '@blog/office/sheet-layout.ts';
import { MAX_ZOOM, MIN_ZOOM, stepZoom, wheelZoom, zoomScroll, zoomShortcut, type ZoomAnchor } from '@blog/office/sheet-zoom.ts';
import { readSheets } from '@blog/office/sheets.ts';
import { cn } from '@retainnote/lib/utils';
import { SheetChartView } from './SheetChartView';

/**
 * A workbook (or a CSV) in the AI panel's file view: its visible sheets, a tab each, drawn as a grid of the cells' shown
 * text with their merges, column widths and row heights. Read off the page's thread (@blog/office/sheets.ts); the grid
 * draws only the rows and columns in view, so a sheet of a hundred thousand rows scrolls like a short one.
 */

// From Kettu: src/renderer/src/features/files/sheet-viewer.tsx (AGPL-3.0, THIRD_PARTY_NOTICES.md): its stage and grid;
// use RetainNote's own tabs and SVG chart rendering.

const HEAD_HEIGHT = 22;
/** A short sheet still fills the view as a sheet does. */
const MIN_ROWS = 60;
const MIN_COLS = 16;
/** Rows and columns drawn beyond the view, so a scroll shows no blank edge before it catches up. */
const OVERSCAN = 4;
/** What is drawn changes only a chunk at a time, as every change to the page costs a restyle. */
const ROW_CHUNK = 24;
const COL_CHUNK = 4;

/** Where each sheet was left (another file and back, ←: the place it was at). */
type Viewport = { top: number; left: number; zoom: number };
const positions = new Map<string, Viewport>();

export function SheetView({ url, name, delimiter, encoding, onEncoding, onFailed }: SheetOptions & { url: string; name: string; onEncoding?(encoding: PreviewEncoding): void; onFailed(reason: DocumentFailure, message?: string): void }) {
	const [sheets, setSheets] = useState<SheetData[]>([]);
	const [done, setDone] = useState(false);
	const [active, setActive] = useState(0);
	const activeTab = useRef<HTMLButtonElement>(null);
	const switching = useRef(false);
	useLayoutEffect(() => {
		// Each sheet gets its own grid. When its controls remount, keep the chosen
		// tab reachable, including on long horizontally scrolled lists of sheets.
		if (!switching.current) return;
		switching.current = false;
		activeTab.current?.focus({ preventScroll: true });
		activeTab.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}, [active]);
	// Its handler outlives a render: the latest one.
	const failed = useRef(onFailed);
	failed.current = onFailed;

	useEffect(() => {
		setSheets([]);
		setDone(false);
		setActive(0);
		return readSheets(url, { delimiter, encoding }, {
			sheet: (sheet) => {
				if (sheet.encoding) onEncoding?.(sheet.encoding);
				setSheets((held) => [...held, sheet]);
			},
			done: () => setDone(true),
			failed: (reason, message) => failed.current(reason, message),
		});
	}, [url, delimiter, encoding, onEncoding]);

	if (done && sheets.length === 0) return <p className="ai-file-note">{t('这个表格没有可见的工作表')}</p>;
	const sheet = sheets[active];
	if (!sheet) return <p className="ai-file-note">{t('正在读…')}</p>;
	const placeKey = `${url}\0${sheet.name}`;
	return (
		<SheetGrid key={placeKey} sheet={sheet} placeKey={placeKey}>
			{(sheets.length > 1 || !delimiter) && (
				<div className="ai-book-tabs" role="tablist" aria-label={t('{name} 的工作表', { name })}>
					{sheets.map((each, index) => (
						<button key={each.name} ref={index === active ? activeTab : undefined} type="button" role="tab" aria-selected={index === active} className={cn('ai-book-tab', index === active && 'is-on')} onClick={() => {
							switching.current = active !== index;
							setActive(index);
						}}>
							{each.name}
						</button>
					))}
				</div>
			)}
		</SheetGrid>
	);
}

/** The rows and columns drawn: the ones in view and a margin around them. */
type Drawn = { r0: number; r1: number; c0: number; c1: number };

function SheetGrid({ sheet, placeKey, children }: { sheet: SheetData; placeKey: string; children: ReactNode }) {
	const box = useRef<HTMLDivElement>(null);
	const [drawn, setDrawn] = useState<Drawn | null>(null);
	const [zoom, setZoom] = useState(() => positions.get(placeKey)?.zoom ?? 1);
	const pending = useRef<{ left: number; top: number; point?: ZoomAnchor; zoom: number } | null>(null);
	const layout = useMemo(() => {
		const rows = Math.max(sheet.rows, MIN_ROWS);
		const cols = Math.max(sheet.cols, MIN_COLS);
		return {
			rows: makeAxis(rows, sheet.rowHeights, DEFAULT_ROW, zoom),
			cols: makeAxis(cols, sheet.colWidths, DEFAULT_COL, zoom),
			headWidth: Math.round(Math.max(40, String(rows).length * 8 + 20) * zoom),
			headHeight: Math.round(HEAD_HEIGHT * zoom),
		};
	}, [sheet, zoom]);
	const previous = useRef(layout);
	const rescale = useCallback((change: (scale: number) => number, point?: ZoomAnchor) => {
		const element = box.current;
		if (!element) return;
		const next = change(pending.current?.zoom ?? zoom);
		pending.current = next === zoom ? null : { left: element.scrollLeft, top: element.scrollTop, point, zoom: next };
		setZoom(next);
	}, [zoom]);
	const step = (by: -1 | 0 | 1) => rescale((scale) => stepZoom(scale, by));

	useLayoutEffect(() => {
		const element = box.current;
		if (!element) return;
		const wheel = (event: WheelEvent) => {
			if ((!event.ctrlKey && !event.metaKey) || event.altKey || !event.deltaY || !element.matches(':focus-within')) return;
			event.preventDefault();
			event.stopPropagation();
			const rect = element.getBoundingClientRect();
			rescale((scale) => wheelZoom(scale, event.deltaY, event.deltaMode), { x: event.clientX - rect.left, y: event.clientY - rect.top });
		};
		element.addEventListener('wheel', wheel, { passive: false });
		return () => element.removeEventListener('wheel', wheel);
	}, [rescale]);

	const measure = useCallback(() => {
		const element = box.current;
		if (!element) return;
		const { rows, cols } = layout;
		const first = (axis: Axis, offset: number, chunk: number) => Math.floor(Math.max(0, indexAt(axis, offset) - OVERSCAN) / chunk) * chunk;
		const last = (axis: Axis, offset: number, chunk: number) => Math.min(axis.count - 1, Math.ceil((indexAt(axis, offset) + OVERSCAN + 1) / chunk) * chunk - 1);
		const next: Drawn = {
			r0: first(rows, element.scrollTop, ROW_CHUNK),
			r1: last(rows, element.scrollTop + element.clientHeight, ROW_CHUNK),
			c0: first(cols, element.scrollLeft, COL_CHUNK),
			c1: last(cols, element.scrollLeft + element.clientWidth, COL_CHUNK),
		};
		setDrawn((held) => (held && held.r0 === next.r0 && held.r1 === next.r1 && held.c0 === next.c0 && held.c1 === next.c1 ? held : next));
	}, [layout]);

	useLayoutEffect(() => {
		const element = box.current;
		const change = pending.current;
		const saved = change ? zoomScroll(previous.current, layout, change, change.point) : positions.get(placeKey);
		pending.current = null;
		previous.current = layout;
		if (element && saved) {
			element.scrollTop = saved.top;
			element.scrollLeft = saved.left;
			positions.set(placeKey, { left: element.scrollLeft, top: element.scrollTop, zoom });
		}
		measure();
	}, [placeKey, measure, layout, zoom]);

	useEffect(() => {
		const element = box.current;
		if (!element) return;
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	}, [measure]);

	const { rows, cols, headWidth, headHeight } = layout;
	const columnHeads: ReactNode[] = [];
	const rowHeads: ReactNode[] = [];
	const cells: ReactNode[] = [];
	if (drawn) {
		const { r0, r1, c0, c1 } = drawn;
		const merges = mergesIn(sheet, r0, r1, c0, c1);
		for (let c = c0; c <= c1; c++) {
			if (sizeOf(cols, c) === 0) continue;
			columnHeads.push(
				<div key={c} className="ai-book-head" style={{ left: headWidth + startOf(cols, c), width: sizeOf(cols, c), height: headHeight }}>
					{columnName(c)}
				</div>,
			);
		}
		for (let r = r0; r <= r1; r++) {
			const height = sizeOf(rows, r);
			if (height === 0) continue;
			const top = headHeight + startOf(rows, r);
			rowHeads.push(
				<div key={r} className="ai-book-head is-row" style={{ top, width: headWidth, height }}>
					{r + 1}
				</div>,
			);
			let next = r < sheet.rows ? firstCellFrom(sheet, r, c0) : 0;
			const end = r < sheet.rows ? sheet.rowStart[r + 1]! : 0;
			for (let c = c0; c <= c1; c++) {
				const width = sizeOf(cols, c);
				const held = next < end && sheet.cellCol[next] === c ? next++ : -1;
				if (width === 0) continue;
				if (merges.some((m) => r >= m[0] && r <= m[2] && c >= m[1] && c <= m[3])) continue;
				cells.push(
					<div key={`${r}:${c}`} className="ai-book-cell" data-kind={held < 0 ? undefined : sheet.cellKind[held]} style={{ left: headWidth + startOf(cols, c), top, width, height }}>
						{held < 0 ? null : cellText(sheet, held)}
					</div>,
				);
			}
		}
		for (const [r, c, r2, c2] of merges) {
			const text = textAt(sheet, r, c);
			const index = r < sheet.rows ? firstCellFrom(sheet, r, c) : 0;
			cells.push(
				<div
					key={`m${r}:${c}`}
					className="ai-book-cell is-merged"
					data-kind={text === null ? undefined : sheet.cellKind[index]}
					style={{ left: headWidth + startOf(cols, c), top: headHeight + startOf(rows, r), width: startOf(cols, c2 + 1) - startOf(cols, c), height: startOf(rows, r2 + 1) - startOf(rows, r) }}
				>
					{text}
				</div>,
			);
		}
	}

	const percent = `${Math.round(zoom * 100)}%`;
	const grid = (
		<div
			ref={box}
			tabIndex={0}
			role="group"
			aria-label={sheet.name}
			className="ai-book-scroll"
			style={{ fontSize: `calc(var(--retainnote-fs-caption) * ${zoom})`, '--book-zoom': zoom } as React.CSSProperties}
			onScroll={(event) => {
				const { scrollTop, scrollLeft } = event.currentTarget;
				positions.set(placeKey, { top: scrollTop, left: scrollLeft, zoom });
				measure();
			}}
		>
			<div className="ai-book-sizer" style={{ width: headWidth + cols.total, height: headHeight + rows.total }}>
				<div className="ai-book-cells">{cells}</div>
				{sheet.charts?.map((chart, i) => <SheetChartView key={i} chart={chart} layout={layout} zoom={zoom} />)}
				<div className="ai-book-bar is-top">{columnHeads}</div>
				<div className="ai-book-bar is-left" style={{ width: headWidth }}>
					{rowHeads}
				</div>
				<div className="ai-book-corner" style={{ width: headWidth, height: headHeight }} />
			</div>
		</div>
	);
	return (
		<div className="ai-book" onKeyDown={(event) => {
			const command = zoomShortcut(event.nativeEvent);
			if (command === null) return;
			event.preventDefault();
			event.stopPropagation();
			step(command);
		}}>
			<div className="ai-book-controls">
				{children}
				<div className="ai-book-zoom" role="group" aria-label={t('表格缩放')}>
					<button type="button" aria-label={t('缩小表格')} disabled={zoom <= MIN_ZOOM} onClick={() => step(-1)}>−</button>
					<button type="button" title={t('恢复原始大小')} onClick={() => step(0)}>{percent}</button>
					<button type="button" aria-label={t('放大表格')} disabled={zoom >= MAX_ZOOM} onClick={() => step(1)}>+</button>
				</div>
			</div>
			{sheet.chartWarning && <div className="ai-book-warning" role="status">{t('部分图表无法预览。可在原文件中查看。')}</div>}
			<div className="ai-book-stage" role="tabpanel">{grid}</div>
		</div>
	);
}
