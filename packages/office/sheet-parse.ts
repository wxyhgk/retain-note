/**
 * A workbook read with SheetJS into each visible sheet's shown text, merges, column widths and row heights (sheet-data.ts):
 * what the workbook worker (sheet-worker.ts) does off the page's thread. Formulas keep the values they were saved with,
 * and no macro is read, so nothing in the file runs. Pure (tested in node).
 */

// From Kettu: src/renderer/src/features/files/sheet-worker.ts (AGPL-3.0, THIRD_PARTY_NOTICES.md).

import * as XLSX from 'xlsx';
import { holdsEncryptedPackage, isOle2, type DocumentFailure } from './bytes.ts';
import { DEFAULT_COL, DEFAULT_ROW, MAX_COLS, MAX_ROWS, NUMBER, SIGNAL, TEXT, type SheetData, type SheetOptions } from './sheet-data.ts';
import { previewText } from './preview-text.mjs';
import { chartReader, checkedArchive } from './sheet-charts.ts';

const ZIP_START = [0x50, 0x4b];

function kindOf(cell: XLSX.CellObject): number {
	if (cell.t === 'n' || cell.t === 'd') return NUMBER;
	return cell.t === 'b' || cell.t === 'e' ? SIGNAL : TEXT;
}

function textOf(cell: XLSX.CellObject): string {
	if (cell.w !== undefined) return cell.w;
	return cell.v === undefined || cell.v === null ? '' : String(cell.v);
}

/** Sizes in pixels by index, or null when the sheet sets none. */
function sizes<T>(entries: (T | null | undefined)[] | undefined, count: number, fallback: number, pixels: (entry: T) => number | undefined, hidden: (entry: T) => boolean | undefined): Float32Array | null {
	if (!entries?.some(Boolean)) return null;
	const out = new Float32Array(count).fill(fallback);
	for (let i = 0; i < Math.min(count, entries.length); i++) {
		const entry = entries[i];
		if (!entry) continue;
		out[i] = hidden(entry) ? 0 : (pixels(entry) ?? fallback);
	}
	return out;
}

export function packSheet(name: string, sheet: XLSX.WorkSheet, extra: Pick<SheetData, 'charts' | 'chartWarning'> = {}): SheetData {
	const data = (sheet['!data'] ?? []) as (XLSX.CellObject | undefined)[][];
	const end = sheet['!ref'] ? XLSX.utils.decode_range(sheet['!ref']).e : { r: -1, c: -1 };
	const charts = extra.charts ?? [];
	const rows = Math.min(MAX_ROWS, Math.max(end.r + 1, data.length, ...charts.map((chart) => (chart.to ?? chart.from).row + 1)));
	let widest = Math.max(end.c + 1, ...charts.map((chart) => (chart.to ?? chart.from).col + 1));
	for (const row of data) widest = Math.max(widest, row?.length ?? 0);
	const cols = Math.min(MAX_COLS, widest);

	const columns: number[] = [];
	const texts: string[] = [];
	const ends: number[] = [];
	const kinds: number[] = [];
	const rowStart = new Uint32Array(rows + 1);
	let length = 0;
	for (let r = 0; r < rows; r++) {
		rowStart[r] = columns.length;
		const row = data[r];
		if (!row) continue;
		for (let c = 0; c < Math.min(row.length, cols); c++) {
			const cell = row[c];
			if (!cell) continue;
			const text = textOf(cell);
			if (text === '') continue;
			length += text.length;
			texts.push(text);
			ends.push(length);
			columns.push(c);
			kinds.push(kindOf(cell));
		}
	}
	rowStart[rows] = columns.length;

	const merges = (sheet['!merges'] ?? []).flatMap(({ s, e }) => (s.r < rows && s.c < cols ? [s.r, s.c, Math.min(e.r, rows - 1), Math.min(e.c, cols - 1)] : []));
	return {
		name,
		...extra,
		rows,
		cols,
		text: texts.join(''),
		cellEnd: Uint32Array.from(ends),
		cellCol: Uint16Array.from(columns),
		cellKind: Uint8Array.from(kinds),
		rowStart,
		merges: Uint32Array.from(merges),
		colWidths: sizes(sheet['!cols'], cols, DEFAULT_COL, (col) => col.wpx, (col) => col.hidden),
		rowHeights: sizes(sheet['!rows'], rows, DEFAULT_ROW, (row) => row.hpx, (row) => row.hidden),
	};
}

/** Why a workbook could not be read, from what SheetJS threw. */
export function failureOf(error: unknown): DocumentFailure {
	const message = error instanceof Error ? error.message : '';
	return /password|encrypt/iu.test(message) ? 'encrypted' : 'invalid';
}

/**
 * Each visible sheet of a workbook (a chart sheet, a hidden one left out), handed to `each` as it is packed; a CSV or
 * TSV (`delimiter`) as one sheet. Throws what SheetJS throws; an encrypted file is said so without trying.
 */
export function parseWorkbook(bytes: Uint8Array, each: (sheet: SheetData) => void, { delimiter, encoding }: SheetOptions = {}): { failed: DocumentFailure } | null {
	const options: XLSX.ParsingOptions = { dense: true, cellStyles: true, cellFormula: false, cellHTML: false };
	if (delimiter) {
		// As text: SheetJS reads a CSV's bytes as Latin-1, which garbles everything else.
		const preview = previewText(bytes, { encoding });
		if (!preview) return { failed: 'invalid' };
		const book = XLSX.read(preview.text, { ...options, type: 'string', FS: delimiter } as XLSX.ParsingOptions);
		const name = book.SheetNames[0];
		if (name && book.Sheets[name]) each({ ...packSheet(name, book.Sheets[name]), encoding: preview.encoding });
		return null;
	}
	if (isOle2(bytes) && holdsEncryptedPackage(bytes)) return { failed: 'encrypted' };
	const archive = ZIP_START.every((byte, i) => bytes[i] === byte);
	const input = archive ? checkedArchive(bytes) : bytes;
	if (!input) return { failed: 'invalid' };
	// A workbook archive says which sheets are hidden without parsing them; any other is read whole.
	const visible = archive
		? (() => {
				const index = XLSX.read(input, { type: 'array', sheets: [] } as XLSX.ParsingOptions);
				return index.SheetNames.flatMap((_, i) => (index.Workbook?.Sheets?.[i]?.Hidden ? [] : [i]));
			})()
		: undefined;
	const book = XLSX.read(input, { ...options, type: 'array', bookFiles: archive, ...(visible ? { sheets: visible } : {}) });
	const charts = chartReader(book);
	book.SheetNames.forEach((name, i) => {
		const sheet = book.Sheets[name];
		// A chart sheet has no cells.
		if (!sheet || book.Workbook?.Sheets?.[i]?.Hidden || (sheet as { '!type'?: string })['!type'] === 'chart') return;
		each(packSheet(name, sheet, charts(name, sheet)));
	});
	return null;
}
