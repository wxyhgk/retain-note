import assert from 'node:assert/strict';
import test from 'node:test';

import * as XLSX from 'xlsx';

import { holdsEncryptedPackage, isOle2 } from '../bytes.ts';
import { DEFAULT_COL, sheetBuffers, type SheetData } from '../sheet-data.ts';
import { cellText, columnName, firstCellFrom, indexAt, makeAxis, mergesIn, sizeOf, startOf, textAt } from '../sheet-layout.ts';
import { failureOf, parseWorkbook } from '../sheet-parse.ts';
import { genericFor } from '../word.ts';

/** A workbook of two visible sheets (a merge, column widths, a number) and a hidden one, as bytes. */
function workbook(): Uint8Array {
	const book = XLSX.utils.book_new();
	const first = XLSX.utils.aoa_to_sheet([
		['能量表', null, null],
		['方法', '能量', '备注'],
		['B3LYP', -76.4, '优化'],
	]);
	first['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 2 } }];
	first['!cols'] = [{ wpx: 120 }, { wpx: 80, hidden: true }];
	XLSX.utils.book_append_sheet(book, first, '能量');
	XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['x'], [true]]), '其他');
	XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['secret']]), '藏起来的');
	book.Workbook = { Sheets: [{ Hidden: 0 }, { Hidden: 0 }, { Hidden: 1 }] };
	return new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

function parsed(bytes: Uint8Array, delimiter?: string): SheetData[] {
	const sheets: SheetData[] = [];
	assert.equal(parseWorkbook(bytes, (sheet) => sheets.push(sheet), { delimiter }), null);
	return sheets;
}

test('a workbook: its visible sheets, their cells packed, merges and column widths kept, a hidden one left out', () => {
	const sheets = parsed(workbook());
	assert.deepEqual(sheets.map((sheet) => sheet.name), ['能量', '其他']);
	const [energy] = sheets;
	assert.equal(energy!.rows, 3);
	assert.equal(energy!.cols, 3);
	assert.equal(textAt(energy!, 0, 0), '能量表');
	assert.equal(textAt(energy!, 0, 1), null);
	assert.equal(textAt(energy!, 2, 1), '-76.4');
	// A number aligns right (1), text left (0); a boolean centred (2).
	assert.equal(energy!.cellKind[firstCellFrom(energy!, 2, 1)], 1);
	assert.equal(energy!.cellKind[firstCellFrom(energy!, 2, 0)], 0);
	assert.equal(sheets[1]!.cellKind[firstCellFrom(sheets[1]!, 1, 0)], 2);
	assert.deepEqual([...energy!.merges], [0, 0, 0, 2]);
	assert.deepEqual(mergesIn(energy!, 0, 5, 1, 1), [[0, 0, 0, 2]]);
	assert.deepEqual(mergesIn(energy!, 1, 5, 0, 5), []);
	// Widths in pixels; a hidden column 0 wide; one not set the default.
	assert.deepEqual([...energy!.colWidths!], [120, 0, DEFAULT_COL]);
	// Its arrays handed over, not copied.
	assert.equal(sheetBuffers(energy!).length, 6);
});

test('a CSV and a TSV read as UTF-8 text (not Latin-1), one sheet each', () => {
	const csv = parsed(new TextEncoder().encode('﻿名字,值\n氢,1.008\n'), ',');
	assert.equal(csv.length, 1);
	assert.equal(textAt(csv[0]!, 0, 0), '名字');
	assert.equal(textAt(csv[0]!, 1, 1), '1.008');
	const tsv = parsed(new TextEncoder().encode('a\tb,c\n1\t2\n'), '\t');
	assert.equal(textAt(tsv[0]!, 0, 1), 'b,c');
	assert.equal(tsv[0]!.cols, 2);
});

test('a password-protected file is said to be one before it is parsed; what SheetJS throws, told apart', () => {
	const name = Array.from('EncryptedPackage', (char) => [char.charCodeAt(0), 0]).flat();
	const locked = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, ...name, 0, 0]);
	assert.equal(isOle2(locked), true);
	assert.equal(holdsEncryptedPackage(locked), true);
	assert.equal(holdsEncryptedPackage(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 1, 2, 3])), false);
	assert.equal(isOle2(new Uint8Array([0x50, 0x4b, 3, 4])), false);
	assert.deepEqual(parseWorkbook(locked, () => assert.fail('no sheet')), { failed: 'encrypted' });
	assert.equal(failureOf(new Error('File is password-protected')), 'encrypted');
	assert.equal(failureOf(new Error('Unsupported file')), 'invalid');
});

test('the grid: where rows and columns lie, which is at a place, column letters', () => {
	const even = makeAxis(100, null, 20);
	assert.equal(even.total, 2000);
	assert.equal(startOf(even, 3), 60);
	assert.equal(indexAt(even, 59), 2);
	assert.equal(indexAt(even, 99_999), 99);
	const sized = makeAxis(4, Float32Array.from([10, 0, 30]), 64);
	assert.equal(sized.total, 104);
	assert.equal(sizeOf(sized, 1), 0);
	assert.equal(sizeOf(sized, 3), 64);
	assert.equal(indexAt(sized, 10), 2, 'a hidden column holds no place');
	assert.equal(indexAt(sized, 41), 3);
	assert.deepEqual([0, 25, 26, 701, 702].map(columnName), ['A', 'Z', 'AA', 'ZZ', 'AAA']);
});

test("a cell's text from the packed sheet", () => {
	const sheet = parsed(new TextEncoder().encode('a,,c\n,b\n'), ',')[0]!;
	assert.equal(cellText(sheet, 0), 'a');
	assert.equal(textAt(sheet, 0, 2), 'c');
	assert.equal(textAt(sheet, 1, 1), 'b');
	assert.equal(textAt(sheet, 1, 0), null);
	assert.equal(textAt(sheet, 9, 0), null);
});

test("a Word document's missing font stands in for by the closest generic family", () => {
	assert.equal(genericFor('"Times New Roman"'), 'serif');
	assert.equal(genericFor('宋体, SimSun'), 'serif'); // i18n-ignore
	assert.equal(genericFor('Consolas'), 'monospace');
	assert.equal(genericFor('Calibri'), 'sans-serif');
});
