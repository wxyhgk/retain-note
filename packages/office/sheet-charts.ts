// Inspired by Kettu src/shared/xlsx-preview.ts, xlsx-read.ts and artifact-sheet.ts.
// Use the parts SheetJS already unpacked in the worker and the same dense
// cells as the grid. Never follow external links, evaluate formulas, or draw
// from a chart cache that may no longer match the saved cell values.
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import type { WorkBook, WorkSheet, CellObject } from 'xlsx';
import { MAX_COLS, MAX_ROWS, type ChartPoint, type SheetChart, type SheetData } from './sheet-data.ts';

const MB = 1024 * 1024;
const MAX_CHARTS = 24;
const MAX_POINTS = 500;

/** Inspect ZIP metadata before either SheetJS pass. Reject split archives,
 * ZIP64 and implausibly large declared expansions in this preview. */
export function checkedArchive(bytes: Uint8Array): Uint8Array | null {
	const input = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const short = (offset: number) => input.getUint16(offset, true);
	const word = (offset: number) => input.getUint32(offset, true);
	const extras = (offset: number, size: number) => {
		const end = offset + size;
		if (end > bytes.length) return false;
		while (offset + 4 <= end) {
			if (short(offset) === 1) return false; // ZIP64 could override the checked sizes.
			offset += 4 + short(offset + 2);
		}
		return offset === end;
	};
	let bounded: Uint8Array | null = null;
	for (let end = bytes.length - 22; end >= Math.max(0, bytes.length - 65557); end--) {
		if (word(end) !== 0x06054b50 || end + 22 + short(end + 20) !== bytes.length) continue;
		const count = short(end + 10);
		let offset = word(end + 16);
		if (word(end + 4) || count !== short(end + 8) || count > 16384 || offset + word(end + 12) !== end) return null;
		let expanded = 0;
		for (let i = 0; i < count; i++) {
			if (offset + 46 > end || word(offset) !== 0x02014b50) return null;
			const size = word(offset + 24);
			const compressed = word(offset + 20);
			const local = word(offset + 42);
			if (size > 96 * MB || (expanded += size) > 160 * MB || local + 30 > end || word(local) !== 0x04034b50) return null;
			const extra = local + 30 + short(local + 26);
			if (extra + short(local + 28) + compressed > end || !extras(extra, short(local + 28)) || !extras(offset + 46 + short(offset + 28), short(offset + 30))) return null;
			if (word(local + 18) && word(local + 18) !== compressed) return null;
			if (word(local + 22) && word(local + 22) !== size) return null;
			if (short(local + 8) === 0 && compressed !== size) return null;
			if (short(local + 8) === 8 && !size && compressed > 2) return null;
			// A streamed zip uses a data descriptor and zeros here. Without a
			// local length SheetJS grows its inflate buffer without a bound.
			if (!word(local + 22) && size) {
				if (!(short(local + 6) & 8)) return null;
				bounded ??= new Uint8Array(bytes);
				const copy = new DataView(bounded.buffer);
				copy.setUint32(local + 22, size, true);
				copy.setUint32(local + 18, compressed, true);
			}
			offset += 46 + short(offset + 28) + short(offset + 30) + short(offset + 32);
		}
		return offset === end ? bounded ?? bytes : null;
	}
	return null;
}

type Xml = { [key: string]: Xml | Xml[] | string | undefined };
type Files = Record<string, { content?: Uint8Array }>;
type Extra = Pick<SheetData, 'charts' | 'chartWarning'>;
const parser = new XMLParser({
	ignoreAttributes: false, removeNSPrefix: true, parseTagValue: false, processEntities: false,
	maxNestedTags: 48, trimValues: true,
});

function check(valid: unknown): asserts valid {
	if (!valid) throw new Error('Unsupported chart or invalid workbook relationship');
}

function children(parent: Xml, key: string): Xml[] {
	const value = parent[key];
	return Array.isArray(value) ? value : typeof value === 'object' && value ? [value] : [];
}

function node(parent: Xml, ...path: string[]): Xml {
	return path.reduce((next, key) => children(next, key)[0] ?? {}, parent);
}

function text(parent: Xml, key: string): string {
	const value = parent[key];
	const raw = typeof value === 'string' ? value : node(parent, key)['#text'];
	if (typeof raw !== 'string') return '';
	return raw.replace(/&(amp|lt|gt|quot|apos);/gu, (entity) => {
		const entities: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" };
		return entities[entity]!;
	});
}

function relations(source: string, read: (path: string) => Xml, type: string): Map<string, string> {
	const dir = source.slice(0, source.lastIndexOf('/') + 1);
	const rels = read(dir + '_rels/' + source.slice(dir.length) + '.rels');
	const results = new Map<string, string>();
	for (const relation of children(node(rels, 'Relationships'), 'Relationship')) {
		if (!text(relation, '@_Type').endsWith('/' + type) || text(relation, '@_TargetMode').toLowerCase() === 'external') continue;
		const target = text(relation, '@_Target');
		if (!target || /[:\\?#\0]/u.test(target)) continue;
		const parts = target.startsWith('/') ? [] : dir.split('/').filter(Boolean);
		for (const part of target.split('/')) {
			if (part === '..') check(parts.pop());
			else if (part && part !== '.') parts.push(part);
		}
		if (parts[0] === 'xl') results.set(text(relation, '@_Id'), parts.join('/'));
	}
	return results;
}

function px(emu: string): number {
	const value = Number(emu) / 9525;
	check(Number.isFinite(value) && value >= 0 && value <= 4096);
	return value;
}

function point(at: Xml): ChartPoint {
	check(text(at, 'row') && text(at, 'col'));
	const row = Number(text(at, 'row'));
	const col = Number(text(at, 'col'));
	check(Number.isInteger(row) && row >= 0 && row < MAX_ROWS && Number.isInteger(col) && col >= 0 && col < MAX_COLS);
	return { row, col, x: px(text(at, 'colOff')), y: px(text(at, 'rowOff')) };
}

function position(anchor: Xml) {
	const from = point(node(anchor, 'from'));
	if (anchor.to) {
		const to = point(node(anchor, 'to'));
		check(to.row >= from.row && to.col >= from.col && to.row - from.row <= 300 && to.col - from.col <= 120);
		return { from, to, width: 0, height: 0 };
	}
	const size = node(anchor, 'ext');
	const width = px(text(size, '@_cx'));
	const height = px(text(size, '@_cy'));
	check(width && height);
	return { from, width, height };
}

function address(reference: string) {
	const match = /^\$?([A-Z]{1,3})\$?([1-9]\d{0,6})$/iu.exec(reference);
	check(match);
	const col = [...match[1]!.toUpperCase()].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0) - 1;
	const row = Number(match[2]) - 1;
	check(row < MAX_ROWS && col < MAX_COLS);
	return { row, col };
}

/** Only a single column or row of this sheet is meaningful here. */
function range(formula: string, name: string, sheet: WorkSheet, visibleOnly: boolean) {
	const separator = formula.lastIndexOf('!');
	if (separator >= 0) {
		const source = formula.slice(0, separator).replace(/^'|'$/gu, '').replaceAll("''", "'");
		check(source.toLowerCase() === name.toLowerCase());
	}
	const parts = formula.slice(separator + 1).split(':');
	check(parts.length <= 2);
	const first = address(parts[0]!);
	const last = address(parts[1] ?? parts[0]!);
	const rows = last.row - first.row;
	const cols = last.col - first.col;
	check(rows >= 0 && cols >= 0 && !(rows && cols) && rows + cols < MAX_POINTS);
	const cells = sheet['!data'] as (CellObject | undefined)[][] | undefined;
	return Array.from({ length: rows + cols + 1 }, (_, i) => {
		const row = first.row + (rows ? i : 0);
		const col = first.col + (cols ? i : 0);
		const cell = cells?.[row]?.[col];
		const hidden = visibleOnly && !!(sheet['!cols']?.[col]?.hidden || sheet['!rows']?.[row]?.hidden);
		return { value: cell?.t === 'n' ? cell.v : undefined, label: String(cell?.w ?? cell?.v ?? '').slice(0, 100), hidden };
	});
}

function readChart(anchor: Xml, part: Xml, name: string, sheet: WorkSheet): SheetChart {
	const chart = node(part, 'chartSpace', 'chart');
	const plot = node(chart, 'plotArea');
	const keys = Object.keys(plot).filter((key) => key.endsWith('Chart'));
	check(keys.length === 1 && ['barChart', 'lineChart', 'pieChart'].includes(keys[0]!) && children(plot, keys[0]!).length === 1);
	const graph = node(plot, keys[0]!);
	const kind = plot.barChart ? 'column' : plot.lineChart ? 'line' : 'pie';
	check(text(node(graph, 'barDir'), '@_val') !== 'bar');
	check(!/stacked/iu.test(text(node(graph, 'grouping'), '@_val')));
	const visibleOnly = !/^(?:0|false)$/iu.test(text(node(chart, 'plotVisOnly'), '@_val'));
	const resolve = (formula: string) => range(formula, name, sheet, visibleOnly);
	const titleText = (tx: Xml): string => {
		const formula = text(node(tx, 'strRef'), 'f');
		if (formula) return resolve(formula)[0]?.label ?? '';
		return (text(tx, 'v') || children(node(tx, 'rich'), 'p').flatMap((p) => children(p, 'r').map((run) => text(run, 't'))).join('')).slice(0, 100);
	};
	const sources = children(graph, 'ser');
	check(sources.length && sources.length <= (kind === 'pie' ? 1 : 8));
	let points = 0;
	let labels: string[] = [];
	const series: SheetChart['series'] = [];
	for (const source of sources) {
		const data = resolve(text(node(source, 'val', 'numRef'), 'f'));
		check((points += data.length) <= MAX_POINTS);
		if (data.every((cell) => cell.hidden)) continue;
		const category = node(source, 'cat');
		const formula = text(node(category, 'strRef'), 'f') || text(node(category, 'numRef'), 'f');
		const categories = formula ? resolve(formula) : null;
		check(!source.cat || categories?.length === data.length);
		const names: string[] = [];
		const values: number[] = [];
		data.forEach(({ value, hidden }, i) => {
			if (hidden || categories?.[i]?.hidden) return;
			// No saved numeric result (including uncached formulas) is never a zero.
			check(typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1e100 && (kind !== 'pie' || value >= 0));
			values.push(value);
			names.push(categories?.[i]?.label || String(i + 1));
		});
		check(values.length && (kind !== 'pie' || values.some((value) => value > 0)));
		if (series.length) check(names.length === labels.length && names.every((value, i) => value === labels[i]));
		labels = names;
		series.push({ name: titleText(node(source, 'tx')), values });
	}
	check(series.length);
	return { ...position(anchor), kind, title: titleText(node(chart, 'title', 'tx')), labels, series };
}

export function chartReader(book: WorkBook): (name: string, sheet: WorkSheet) => Extra {
	const files = (book as WorkBook & { files?: Files }).files;
	if (!files || !Object.keys(files).some((path) => /^xl\/(?:charts|drawings)\/[^/]+\.xml$/u.test(path))) return () => ({});
	let budget = 8 * MB;
	let remaining = MAX_CHARTS;
	const read = (path: string): Xml => {
		const bytes = files[path]?.content;
		check(bytes && bytes.length <= MB && (budget -= bytes.length) >= 0);
		const xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
		check(!/<!DOCTYPE|<!ENTITY/iu.test(xml) && XMLValidator.validate(xml) === true);
		return parser.parse(xml) as Xml;
	};
	const paths = new Map<string, string>();
	try {
		const workbook = 'xl/workbook.xml';
		const targets = relations(workbook, read, 'worksheet');
		for (const entry of children(node(read(workbook), 'workbook', 'sheets'), 'sheet')) {
			const target = targets.get(text(entry, '@_id'));
			if (target) paths.set(text(entry, '@_name'), target);
		}
	} catch {
		return () => ({ chartWarning: true });
	}
	return (name, sheet) => {
		const path = paths.get(name);
		if (!path) return { chartWarning: true };
		const charts: SheetChart[] = [];
		let chartWarning = false;
		try {
			const rel = path.replace(/([^/]+)$/u, '_rels/$1.rels');
			if (!files[rel]) return {};
			for (const drawing of relations(path, read, 'drawing').values()) {
				const links = relations(drawing, read, 'chart');
				if (!links.size) continue;
				const root = node(read(drawing), 'wsDr');
				const anchors = [...children(root, 'oneCellAnchor'), ...children(root, 'twoCellAnchor')];
				if (root.absoluteAnchor) chartWarning = true;
				for (const anchor of anchors) {
					const ref = node(anchor, 'graphicFrame', 'graphic', 'graphicData', 'chart');
					if (!Object.keys(ref).length) continue;
					check(remaining-- > 0);
					try {
						const target = links.get(text(ref, '@_id'));
						check(target);
						charts.push(readChart(anchor, read(target), name, sheet));
					} catch {
						chartWarning = true;
					}
				}
			}
		} catch {
			chartWarning = true;
		}
		return { ...(charts.length ? { charts } : {}), ...(chartWarning ? { chartWarning } : {}) };
	};
}
