import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { t } from '@blog/i18n/index.mjs';
import type { DocumentFailure } from '@blog/office/bytes.ts';
import { DEFAULT_COL, DEFAULT_ROW, type SheetData } from '@blog/office/sheet-data.ts';
import { cellText, columnName, firstCellFrom, indexAt, makeAxis, mergesIn, sizeOf, startOf, textAt, type Axis } from '@blog/office/sheet-layout.ts';
import { readSheets } from '@blog/office/sheets.ts';
import { cn } from '@retainnote/lib/utils';

/**
 * A workbook (or a CSV) in the AI panel's file view: its visible sheets, a tab each, drawn as a grid of the cells' shown
 * text with their merges, column widths and row heights. Read off the page's thread (@blog/office/sheets.ts); the grid
 * draws only the rows and columns in view, so a sheet of a hundred thousand rows scrolls like a short one.
 */

// From Kettu: src/renderer/src/features/files/sheet-viewer.tsx (AGPL-3.0, THIRD_PARTY_NOTICES.md): its stage and grid;
// Base UI's tabs as the file view's own, its charts left out.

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
const positions = new Map<string, { top: number; left: number }>();

export function SheetView({ url, name, delimiter, onFailed }: { url: string; name: string; delimiter?: string; onFailed(reason: DocumentFailure, message?: string): void }) {
	const [sheets, setSheets] = useState<SheetData[]>([]);
	const [done, setDone] = useState(false);
	const [active, setActive] = useState(0);
	// Its handler outlives a render: the latest one.
	const failed = useRef(onFailed);
	failed.current = onFailed;

	useEffect(() => {
		setSheets([]);
		setDone(false);
		setActive(0);
		return readSheets(url, { delimiter }, {
			sheet: (sheet) => setSheets((held) => [...held, sheet]),
			done: () => setDone(true),
			failed: (reason, message) => failed.current(reason, message),
		});
	}, [url, delimiter]);

	if (done && sheets.length === 0) return <p className="ai-file-note">{t('这个表格没有可见的工作表')}</p>;
	const sheet = sheets[active];
	if (!sheet) return <p className="ai-file-note">{t('正在读…')}</p>;
	return (
		<div className="ai-book">
			{(sheets.length > 1 || !delimiter) && (
				<div className="ai-book-tabs" role="tablist" aria-label={t('{name} 的工作表', { name })}>
					{sheets.map((each, index) => (
						<button key={each.name} type="button" role="tab" aria-selected={index === active} className={cn('ai-book-tab', index === active && 'is-on')} onClick={() => setActive(index)}>
							{each.name}
						</button>
					))}
				</div>
			)}
			<div className="ai-book-stage" role="tabpanel">
				<SheetGrid key={sheet.name} sheet={sheet} placeKey={`${url}\0${sheet.name}`} />
			</div>
		</div>
	);
}

/** The rows and columns drawn: the ones in view and a margin around them. */
type Drawn = { r0: number; r1: number; c0: number; c1: number };

function SheetGrid({ sheet, placeKey }: { sheet: SheetData; placeKey: string }) {
	const box = useRef<HTMLDivElement>(null);
	const [drawn, setDrawn] = useState<Drawn | null>(null);
	const layout = useMemo(() => {
		const rows = Math.max(sheet.rows, MIN_ROWS);
		const cols = Math.max(sheet.cols, MIN_COLS);
		return { rows: makeAxis(rows, sheet.rowHeights, DEFAULT_ROW), cols: makeAxis(cols, sheet.colWidths, DEFAULT_COL), headWidth: Math.max(40, String(rows).length * 8 + 20) };
	}, [sheet]);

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
		const saved = positions.get(placeKey);
		if (element && saved) {
			element.scrollTop = saved.top;
			element.scrollLeft = saved.left;
		}
		measure();
	}, [placeKey, measure]);

	useEffect(() => {
		const element = box.current;
		if (!element) return;
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	}, [measure]);

	const { rows, cols, headWidth } = layout;
	const columnHeads: ReactNode[] = [];
	const rowHeads: ReactNode[] = [];
	const cells: ReactNode[] = [];
	if (drawn) {
		const { r0, r1, c0, c1 } = drawn;
		const merges = mergesIn(sheet, r0, r1, c0, c1);
		for (let c = c0; c <= c1; c++) {
			if (sizeOf(cols, c) === 0) continue;
			columnHeads.push(
				<div key={c} className="ai-book-head" style={{ left: headWidth + startOf(cols, c), width: sizeOf(cols, c), height: HEAD_HEIGHT }}>
					{columnName(c)}
				</div>,
			);
		}
		for (let r = r0; r <= r1; r++) {
			const height = sizeOf(rows, r);
			if (height === 0) continue;
			const top = HEAD_HEIGHT + startOf(rows, r);
			rowHeads.push(
				<div key={r} className="ai-book-head is-row" style={{ top, width: headWidth, height }}>
					{r + 1}
				</div>,
			);
			let next = r < sheet.rows ? firstCellFrom(sheet, r, c0) : 0;
			const end = r < sheet.rows ? sheet.rowStart[r + 1]! : 0;
			for (let c = c0; c <= c1; c++) {
				const width = sizeOf(cols, c);
				if (width === 0) continue;
				const held = next < end && sheet.cellCol[next] === c ? next++ : -1;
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
					style={{ left: headWidth + startOf(cols, c), top: HEAD_HEIGHT + startOf(rows, r), width: startOf(cols, c2 + 1) - startOf(cols, c), height: startOf(rows, r2 + 1) - startOf(rows, r) }}
				>
					{text}
				</div>,
			);
		}
	}

	return (
		<div
			ref={box}
			tabIndex={0}
			role="group"
			aria-label={sheet.name}
			className="ai-book-scroll"
			onScroll={(event) => {
				const { scrollTop, scrollLeft } = event.currentTarget;
				positions.set(placeKey, { top: scrollTop, left: scrollLeft });
				measure();
			}}
		>
			<div className="ai-book-sizer" style={{ width: headWidth + cols.total, height: HEAD_HEIGHT + rows.total }}>
				<div className="ai-book-cells">{cells}</div>
				<div className="ai-book-bar is-top">{columnHeads}</div>
				<div className="ai-book-bar is-left" style={{ width: headWidth }}>
					{rowHeads}
				</div>
				<div className="ai-book-corner" style={{ width: headWidth, height: HEAD_HEIGHT }} />
			</div>
		</div>
	);
}
