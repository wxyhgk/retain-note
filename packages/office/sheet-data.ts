/**
 * What the workbook worker (sheet-worker.ts) sends the page for each sheet. Its cells are packed into typed arrays and one
 * string, so that taking in a sheet of a hundred thousand rows costs the page almost nothing (the arrays are handed over,
 * not copied).
 */

// From Kettu: src/renderer/src/features/files/sheet-data.ts (AGPL-3.0, THIRD_PARTY_NOTICES.md).

import type { DocumentFailure } from './bytes.ts';
import type { PreviewChoice, PreviewEncoding } from './preview-text.mjs';

/** Excel's own limits; a sheet is never larger. */
export const MAX_ROWS = 1_048_576;
export const MAX_COLS = 16_384;

/** The size of a column and a row the sheet sets nothing for, as Excel draws them. */
export const DEFAULT_COL = 64;
export const DEFAULT_ROW = 20;

/** Text, a number or date, a boolean or error: what decides how a cell aligns. */
export const TEXT = 0;
export const NUMBER = 1;
export const SIGNAL = 2;

export type ChartPoint = { row: number; col: number; x: number; y: number };
export type SheetChart = {
	from: ChartPoint;
	to?: ChartPoint;
	width: number;
	height: number;
	kind: 'column' | 'line' | 'pie';
	title: string;
	labels: string[];
	series: { name: string; values: number[] }[];
};

export interface SheetData {
	name: string;
	charts?: SheetChart[];
	chartWarning?: boolean;
	/** The full CSV/TSV may have non-ASCII text only past the preview's byte limit. */
	encoding?: PreviewEncoding;
	/** Rows and columns from A1 to the last cell the sheet uses. */
	rows: number;
	cols: number;
	/** The shown text of every non-empty cell, in row order and then column order, joined. */
	text: string;
	/** Where cell `i`'s text ends in `text`; it starts where cell `i - 1`'s does. */
	cellEnd: Uint32Array;
	cellCol: Uint16Array;
	cellKind: Uint8Array;
	/** The first cell of each row, `rows + 1` long, so row `r` holds cells `rowStart[r]` to `rowStart[r + 1]`. */
	rowStart: Uint32Array;
	/** Merged ranges as first row, first column, last row, last column, flat. */
	merges: Uint32Array;
	/** Pixels per column or row with 0 for a hidden one; null when the sheet sets none. */
	colWidths: Float32Array | null;
	rowHeights: Float32Array | null;
}

/** Encoding choices apply to delimited text only, never to native workbooks. */
export type SheetOptions = { delimiter?: string; encoding?: PreviewChoice };
export type SheetRequest = { bytes: Uint8Array } & SheetOptions;

export type SheetMessage = { kind: 'sheet'; sheet: SheetData } | { kind: 'done' } | { kind: 'failed'; reason: DocumentFailure };

/** The buffers of a sheet, handed to the page rather than copied. */
export function sheetBuffers(sheet: SheetData): ArrayBuffer[] {
	const buffers: ArrayBufferView[] = [sheet.cellEnd, sheet.cellCol, sheet.cellKind, sheet.rowStart, sheet.merges];
	if (sheet.colWidths) buffers.push(sheet.colWidths);
	if (sheet.rowHeights) buffers.push(sheet.rowHeights);
	return buffers.map((array) => array.buffer as ArrayBuffer);
}
