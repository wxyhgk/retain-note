/**
 * A workbook's cells as the values it keeps, for an AI to read (src/retainnote/server/articles/page-files.mjs), where
 * sheet-parse.ts gives the text shown: a number shown as `0.12` is the number itself here, `007` typed as text stays
 * text, a date is written out, a formula is the value it was saved with. Pure (tested in node).
 */

import * as XLSX from 'xlsx';
import type { DocumentFailure } from './bytes.ts';
import { failureOf, openWorkbook } from './sheet-parse.ts';

export type SheetValue = string | number | boolean | null;

export type ValueSheet = {
	name: string;
	/** Up to the last cell that holds something; what the file says of itself when only its first rows were read. */
	rows: number;
	cols: number;
	/** What a cell keeps (row and column from 0); null for an empty one. */
	value(row: number, col: number): SheetValue;
	/** Merged ranges (`A2:A5`): only the first cell of one has a value. */
	merges: { ref: string; from: number; to: number }[];
	/** A formula was saved with no value (a program wrote the file, no Excel worked it out): given as `=…`. */
	uncomputed: boolean;
};

const ERRORS: Record<number, string> = { 0: '#NULL!', 7: '#DIV/0!', 15: '#VALUE!', 23: '#REF!', 29: '#NAME?', 36: '#NUM!', 42: '#N/A', 43: '#GETTING_DATA' };

const two = (value: number) => String(value).padStart(2, '0');

/** A date's serial number written out, without a time zone put in it; null for one that is none (a length of time). */
function dateOf(serial: number, format: string, date1904: boolean): string | null {
	// `[h]:mm` counts hours, past a day too: no moment.
	if (/\[(?:h+|m+|s+)\]/iu.test(format)) return null;
	const at = XLSX.SSF.parse_date_code(serial, { date1904 });
	if (!at) return null;
	const time = `${two(at.H)}:${two(at.M)}:${two(Math.floor(at.S))}`;
	if (serial < 1) return time;
	const day = `${String(at.y).padStart(4, '0')}-${two(at.m)}-${two(at.d)}`;
	return serial % 1 ? `${day} ${time}` : day;
}

/** A cell with no value: only formatted, or a formula nobody worked out (SheetJS puts a 0 in that one). */
const unkept = (cell: XLSX.CellObject) => cell.t === 'z' || cell.v === undefined || cell.v === null || (Boolean(cell.f) && cell.v === '');

function valueOf(cell: XLSX.CellObject | undefined, date1904: boolean): SheetValue {
	if (!cell) return null;
	if (unkept(cell)) return cell.f ? `=${cell.f}` : null;
	if (cell.t === 'e') return ERRORS[Number(cell.v)] ?? cell.w ?? '#ERROR';
	if (cell.v instanceof Date) return cell.v.toISOString();
	if (cell.t === 'n' && typeof cell.v === 'number' && typeof cell.z === 'string' && XLSX.SSF.is_date(cell.z)) return dateOf(cell.v, cell.z, date1904) ?? cell.v;
	return cell.v === '' || cell.v === undefined ? null : cell.v;
}

/**
 * The sheets of a workbook `wanted` picks (a chart sheet left out), and the name of every sheet. `maxRows`: no more of
 * each sheet's rows are kept in memory. A CSV or TSV (`delimiter`) is one sheet, every cell the text written.
 */
export function readSheetValues(
	bytes: Uint8Array,
	{ delimiter, maxRows, wanted = (_, hidden) => !hidden }: { delimiter?: string; maxRows?: number; wanted?: (name: string, hidden: boolean) => boolean } = {},
): { failed: DocumentFailure } | { names: { name: string; hidden: boolean }[]; sheets: ValueSheet[] } {
	let opened;
	try {
		// No shown text worked out (cellText), the formats kept to tell a date from a number (cellNF), a formula with no
		// value kept (sheetStubs), not left out as an empty cell.
		opened = openWorkbook(bytes, { dense: true, cellText: false, cellNF: true, cellHTML: false, sheetStubs: true, ...(delimiter ? { raw: true } : {}), ...(maxRows ? { sheetRows: maxRows } : {}) }, { delimiter }, wanted);
	} catch (error) {
		return { failed: failureOf(error) };
	}
	if ('failed' in opened) return opened;
	const { book, hidden } = opened;
	const date1904 = Boolean(book.Workbook?.WBProps?.date1904);
	const names = book.SheetNames.map((name, at) => ({ name, hidden: hidden(at) }));
	const sheets = names.flatMap(({ name, hidden: isHidden }) => {
		const sheet = book.Sheets[name] as (XLSX.WorkSheet & { '!type'?: string; '!fullref'?: string }) | undefined;
		if (!sheet || !wanted(name, isHidden) || sheet['!type'] === 'chart') return [];
		const data = (sheet['!data'] ?? []) as (XLSX.CellObject | undefined)[][];
		let rows = 0;
		let cols = 0;
		let uncomputed = false;
		data.forEach((row, r) => row?.forEach((cell, c) => {
			if (valueOf(cell, date1904) === null) return;
			rows = r + 1;
			cols = Math.max(cols, c + 1);
			uncomputed ||= Boolean(cell?.f && unkept(cell));
		}));
		// Only its first rows read: how many there are is what the file says of itself.
		if (sheet['!fullref']) {
			const { e: end } = XLSX.utils.decode_range(sheet['!fullref']);
			rows = Math.max(rows, end.r + 1);
			cols = Math.max(cols, end.c + 1);
		}
		return [{
			name,
			rows,
			cols,
			value: (row: number, col: number) => valueOf(data[row]?.[col], date1904),
			merges: (sheet['!merges'] ?? []).map((range) => ({ ref: XLSX.utils.encode_range(range), from: range.s.r, to: range.e.r })),
			uncomputed,
		}];
	});
	return { names, sheets };
}

/** `B2:D20`, `A:C`, `2:10` or one cell as rows and columns from 0 (an end left open is Infinity); null when it is none. */
export function sheetRange(written: string): { top: number; left: number; bottom: number; right: number } | null {
	const ends = written.trim().replaceAll('$', '').toUpperCase().split(':');
	if (ends.length > 2 || ends.some((end) => !/^(?=.)[A-Z]{0,3}(?:[1-9]\d{0,6})?$/u.test(end))) return null;
	const [first, last] = [ends[0]!, ends[1] ?? ends[0]!].map((end) => ({ col: /^[A-Z]+/u.exec(end)?.[0], row: /\d+$/u.exec(end)?.[0] })) as [{ col?: string; row?: string }, { col?: string; row?: string }];
	const column = (name: string) => XLSX.utils.decode_col(name);
	const range = {
		top: first.row ? Number(first.row) - 1 : 0,
		left: first.col ? column(first.col) : 0,
		bottom: last.row ? Number(last.row) - 1 : Infinity,
		right: last.col ? column(last.col) : Infinity,
	};
	return range.top <= range.bottom && range.left <= range.right ? range : null;
}
