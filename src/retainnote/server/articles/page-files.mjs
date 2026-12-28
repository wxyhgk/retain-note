import { open } from 'node:fs/promises';
import { TextDecoder } from 'node:util';

import { findArticleReferences } from '@blog/markdown/articles/article-references.mjs';
import { PUBLISHED_FOLDERS } from '@blog/markdown/articles/rules.mjs';
import { fileKind } from '@blog/markdown/files/file-kinds.mjs';
import { OFFICE_PREVIEW_LIMIT } from '@blog/office/bytes.ts';
import { officeKind, tableSource } from '@blog/office/kinds.mjs';
import { previewText } from '@blog/office/preview-text.mjs';
import { readSheetValues, sheetRange } from '@blog/office/sheet-values.ts';
import { t } from '@blog/i18n/index.mjs';
import { articleBundlePaths, resolveInside } from '../../../articles/bundle-paths.mjs';
import { extractText, findPdftotext, MAX_SOURCE_BYTES } from '../drive/drive-text.mjs';
import { assertPublicResourceRoot, validateResourcePath } from '../files/file-repository.mjs';
import { normalized } from './article-files-text.mjs';
import { pictureFileSize } from './picture-sizes.mjs';

/**
 * The files attached to the pages (their img/ and assets/), for an AI to list and read (list_files, read_page_file): an
 * AI told only of the page looked for its workbook all over the disk, and then had nothing to read it with. Which files
 * there are and what may be opened is FileRepository's and ArticleFileManager's to say; nothing is written here.
 */

/** How much of a file is given at once, as JSON (a tool's result is kept to 60 000 characters by pi). */
const PART = 40_000;
/** Rows of a sheet given at once unless asked otherwise, and at most. */
const ROWS = 200;
const MAX_ROWS = 1000;
/** Sheets of a workbook whose rows are given together; more are only named. */
const MAX_SHEETS = 20;
/** A workbook up to this size is read whole, its rows counted; of a larger one only the rows up to those asked for. */
const WHOLE_WORKBOOK = 2 * 1024 * 1024;
/** Text up to this size is read to its end to count its lines; a larger file only as far as asked. */
const WHOLE_TEXT = 8 * 1024 * 1024;

const kindOf = (path) => (officeKind(path) === 'sheet' ? 'table' : fileKind(path));

function mistaken(message, hint, candidates) {
	return Object.assign(new Error(message), { statusCode: 400, code: 'INVALID_ARGUMENTS', ...(hint ? { hint } : {}), ...(candidates ? { candidates } : {}) });
}

/** The lines of the page's text each file is named on: its links, pictures and `@file`, and its path written in code. */
function linesNaming(source) {
	const references = findArticleReferences(source);
	const lineAt = (offset) => source.slice(0, offset).split('\n').length;
	return (path) => {
		const written = path.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
		// Not another page's file of the same path (`../other/assets/a.csv`), nor a longer name.
		const plain = new RegExp(`(?<![\\p{L}\\p{N}_./-])(?:\\./)?${written}(?![\\p{L}\\p{N}_]|\\.[\\p{L}\\p{N}])`, 'gu');
		const at = [...references.filter((reference) => reference.path === path).map((reference) => reference.start), ...[...source.matchAll(plain)].map((match) => match.index)];
		return [...new Set(at.map(lineAt))].sort((left, right) => left - right);
	};
}

/** A name as it is looked for: spaces aside too (`分子 数据.xlsx` is found by 分子数据). */
const nameKey = (name) => normalized(name).replace(/\s+/gu, '');
/** What tells whether a file is one asked for: every word of `name` in its name (`*` as a space), or in its path when the word is one. */
function namedBy(name) {
	const words = normalized(name).split(/[\s*?]+/u).filter(Boolean);
	return (path) => words.every((word) => nameKey(word.includes('/') ? path : path.slice(path.lastIndexOf('/') + 1)).includes(word));
}

/** What a page has attached, in a few words for the AI's context: pictures only counted, they are seen in its text. */
export function filesSaid(paths, most = 5) {
	const pictures = paths.filter((path) => kindOf(path) === 'image').length;
	const others = paths.filter((path) => kindOf(path) !== 'image');
	const said = [];
	if (others.length) said.push(others.slice(0, most).join('、'));
	if (others.length > most) said.push(`共 ${paths.length} 个，用 list_files 看`); // i18n-ignore: for the AI
	else if (pictures) said.push(`${pictures} 张图片`); // i18n-ignore: for the AI
	return said.join('；');
}

/** The paths of a page's attached files (`FileRepository.list`), the ones that are not pictures first. */
export async function attachedPaths(files, slug) {
	const listed = await files.list(slug);
	const paths = PUBLISHED_FOLDERS.flatMap((folder) => listed[folder].filter((path) => !path.split('/').some((name) => name.startsWith('.'))).map((path) => `${folder}/${path}`));
	const picture = (path) => Number(kindOf(path) === 'image');
	return paths.sort((left, right) => picture(left) - picture(right) || left.localeCompare(right, 'zh-CN', { numeric: true }));
}

export class PageFiles {
	/**
	 * @param {{
	 *   files: import('../files/file-repository.mjs').FileRepository,
	 *   manager: import('../files/file-manager.mjs').ArticleFileManager,
	 *   articles: import('./article-repository.mjs').ArticleRepository,
	 * }} services
	 */
	constructor({ files, manager, articles }) {
		this.files = files;
		this.manager = manager;
		this.articles = articles;
	}

	/** A page's attached files: where, of which kind, how large, when changed, the lines of its text that name them. */
	async #of(slug, wanted) {
		const entries = (await this.manager.list(slug)).filter((entry) => entry.kind === 'file' && PUBLISHED_FOLDERS.includes(entry.path.split('/')[0]) && wanted(entry.path));
		if (!entries.length) return [];
		const naming = linesNaming((await this.articles.read(slug)).source);
		return entries.map(({ path, size, modified }) => ({ path, kind: kindOf(path), size, modified: Math.round(modified), used: naming(path) }));
	}

	/** The files of the page `slug`, or, without one, those of every page whose name holds `name`. */
	async list({ slug, name = '', offset = 0, limit = 50 } = {}) {
		if (!slug && !name.trim()) throw mistaken(t('slug（一页的附件）和 name（在所有页面里按文件名找）至少给一个'));
		const wanted = namedBy(name);
		const from = Math.max(0, Math.trunc(Number(offset)) || 0);
		const most = Math.max(1, Math.min(Math.trunc(Number(limit)) || 50, 200));
		const paged = (found) => ({ total: found.length, next: from + most < found.length ? from + most : null });
		if (slug) {
			const found = await this.#of(slug, wanted);
			return { slug, files: found.slice(from, from + most), ...paged(found) };
		}
		// By name alone first: only the pages of those given are read.
		const found = [];
		for (const page of await this.articles.list()) {
			const paths = await attachedPaths(this.files, page.slug).catch(() => []);
			found.push(...paths.filter(wanted).map((path) => ({ page, path })));
		}
		const given = found.slice(from, from + most);
		const details = new Map();
		for (const { page } of given) if (!details.has(page.slug)) details.set(page.slug, new Map((await this.#of(page.slug, wanted)).map((entry) => [entry.path, entry])));
		return { files: given.flatMap(({ page, path }) => {
			const entry = details.get(page.slug).get(path);
			return entry ? [{ slug: page.slug, title: page.title, ...entry }] : [];
		}), ...paged(found) };
	}

	/** The path of the file meant by `asked`: as given, or, not there, the one file of the page of that name. */
	async #located(slug, asked) {
		if (typeof asked !== 'string' || !asked.trim()) throw mistaken(t('要给附件的路径（path），比如 assets/数据.xlsx'));
		const segments = validateResourcePath(asked.trim().replace(/^(?:\.\/)+/u, ''));
		const path = segments.join('/');
		if (segments.length > 1) assertPublicResourceRoot(segments[0]);
		const paths = await attachedPaths(this.files, slug);
		if (paths.includes(path)) return path;
		const same = paths.filter((entry) => nameKey(segments.length > 1 ? entry : entry.slice(entry.lastIndexOf('/') + 1)) === nameKey(path));
		if (same.length === 1) return same[0];
		// A link has its own refusal, said by what opens files.
		if (!same.length && segments.length > 1) {
			const opened = await this.files.open(slug, segments[0], segments.slice(1).join('/')).catch((error) => {
				if (error?.statusCode !== 404) throw error;
			});
			await opened?.handle.close();
		}
		throw Object.assign(mistaken(same.length ? t('这一页有几个叫 {path} 的附件：给完整的路径', { path }) : t('这一页没有附件 {path}', { path }), t('用 list_files 看这一页有哪些附件'), (same.length ? same : paths).slice(0, 20).map((entry) => ({ path: entry }))), same.length ? {} : { code: 'FILE_NOT_FOUND', statusCode: 404 });
	}

	/**
	 * What is in an attached file: a workbook's or CSV's rows, the words of a PDF or Word file, the text of any other,
	 * a part at a time; of what has none, what it is and why it cannot be read. Always with where it is (`file`), for
	 * a program to be given.
	 * @param {{ slug: string, path: string, sheet?: string, range?: string, offset?: number, limit?: number }} asked
	 */
	async read({ slug, path: asked, sheet, range, offset, limit }) {
		const path = await this.#located(slug, asked);
		const [folder, ...rest] = path.split('/');
		const { handle, size, modified } = await this.files.open(slug, folder, rest.join('/'));
		const file = resolveInside(articleBundlePaths(this.files.blogRoot, slug).directory, folder, ...rest);
		const about = { slug, path, kind: kindOf(path), size, modified: Math.round(modified), file };
		const cannot = (reason) => ({ ...about, readable: false, reason });
		const from = Number.isInteger(offset) && offset > 0 ? offset : undefined;
		const most = Number.isInteger(limit) && limit > 0 ? limit : undefined;
		try {
			const table = tableSource(path);
			if ((sheet !== undefined || range !== undefined) && !table) throw mistaken(t('只有表格能给 sheet 和 range'));
			if (table && size <= OFFICE_PREVIEW_LIMIT) return this.#table(about, cannot, new Uint8Array(await handle.readFile()), table, { sheet, range, from, most });
			if (table?.sheet) return cannot(t('表格超过 {limit} MB，不在这里读：用程序读 file 指的文件', { limit: OFFICE_PREVIEW_LIMIT / 1_000_000 }));
			if (about.kind === 'image') {
				const pixels = await pictureFileSize(file);
				return { ...about, ...(pixels ?? {}), note: t('图片不给内容：要看就用读图片的工具打开 file') };
			}
			const office = officeKind(path);
			if (office === 'old') return cannot(t('旧版 Office 文件（.doc、.ppt）读不了：先另存为 .docx 或 .pptx'));
			if (about.kind === 'pdf' || office) {
				const pdftotext = findPdftotext();
				if (about.kind === 'pdf' && !pdftotext) return cannot(t('读 PDF 的文字要用 pdftotext（poppler），这台电脑上没有找到'));
				if (size > MAX_SOURCE_BYTES) return cannot(t('文件超过 {limit} MB，不在这里读：用程序读 file 指的文件', { limit: MAX_SOURCE_BYTES / 1024 / 1024 }));
				let text;
				try {
					text = await extractText(file, { pdftotext });
				} catch (error) {
					return cannot(t('读不了：{message}', { message: error instanceof Error ? error.message : String(error) }));
				}
				if (!text) return cannot(about.kind === 'pdf' ? t('这个 PDF 里没有文字，多半是扫描的图片') : t('文件里没有文字'));
				return { ...about, ...(await linesFrom([text], { from, most, whole: true })) };
			}
			const head = Buffer.alloc(Math.min(size, 64 * 1024));
			const { bytesRead } = await handle.read(head, 0, head.length, 0);
			const decoded = previewText(head.subarray(0, bytesRead), { partial: size > bytesRead });
			if (!decoded) return cannot(t('不是文字文件，没有能读它的工具：要用就让程序读 file 指的文件'));
			return { ...about, encoding: decoded.encoding, ...(await linesFrom(decodedChunks(handle, decoded.encoding), { from, most, whole: size <= WHOLE_TEXT })) };
		} finally {
			await handle.close();
		}
	}

	#table(about, cannot, bytes, { sheet: workbook, delimiter }, { sheet: asked, range: written, from, most }) {
		const range = written === undefined ? null : sheetRange(String(written));
		if (written !== undefined && !range) throw mistaken(t('range 写成 B2:D20、A:C 或 2:10'));
		const limit = Math.min(most ?? ROWS, MAX_ROWS);
		const start = Math.max(from ? from - 1 : 0, range?.top ?? 0);
		// One row past those given tells whether more follow; one more for the header above them.
		const maxRows = bytes.length > WHOLE_WORKBOOK ? start + limit + 2 : undefined;
		const key = asked === undefined ? null : nameKey(asked);
		const read = readSheetValues(bytes, {
			...(workbook ? {} : { delimiter }),
			...(maxRows ? { maxRows } : {}),
			// A hidden sheet only by its name.
			wanted: (name, hidden) => (key === null || !workbook ? !hidden : nameKey(name) === key),
		});
		if ('failed' in read) return cannot(read.failed === 'encrypted' ? t('表格有密码，打不开') : t('不是能读的表格文件（坏了，或者解开后太大）'));
		const visible = read.names.filter(({ hidden }) => !hidden).map(({ name }) => name);
		const hidden = read.names.filter((entry) => entry.hidden).map(({ name }) => name);
		if (workbook && key !== null && !read.sheets.length) throw mistaken(t('没有工作表「{sheet}」', { sheet: String(asked) }), undefined, [...visible, ...hidden].map((name) => ({ sheet: name })));
		if (read.sheets.length > 1 && (from || range)) throw mistaken(t('有几个工作表：用 sheet 说明读哪一个'), undefined, visible.map((name) => ({ sheet: name })));
		let room = PART;
		const sheets = read.sheets.slice(0, MAX_SHEETS).map((sheet) => {
			const page = rowsOf(sheet, { start, limit, range, room });
			room = Math.max(0, room - page.cost);
			return { ...(workbook ? { name: sheet.name } : {}), ...page.given };
		});
		return {
			...about,
			sheets,
			...(read.sheets.length > MAX_SHEETS ? { moreSheets: read.sheets.slice(MAX_SHEETS).map(({ name }) => name) } : {}),
			...(key !== null && visible.length > 1 ? { otherSheets: visible.filter((name) => nameKey(name) !== key) } : {}),
			...(hidden.length ? { hiddenSheets: hidden } : {}),
		};
	}
}

/** What a value takes of a page of JSON, on a line of its own as the results are written. */
const costOf = (value) => JSON.stringify(value).length + 14;

/** A row too large for a page of its own: its long cells cut, then only the first of them. */
function fitted(cells, room) {
	const kept = [];
	let cost = 0;
	for (const cell of cells) {
		const value = typeof cell === 'string' && cell.length > 1000 ? `${cell.slice(0, 1000)}…` : cell;
		cost += costOf(value);
		if (kept.length && cost > room) break;
		kept.push(value);
	}
	return kept;
}

/**
 * A page of a sheet: its header (the first row that holds anything) with every page, the rows from `start` (from 0) as
 * arrays of values, an empty row as an empty one so that `from` and their place give each row's number.
 */
function rowsOf(sheet, { start, limit, range, room }) {
	const left = range?.left ?? 0;
	const right = Math.min(sheet.cols - 1, range?.right ?? Infinity);
	const cellsOf = (row) => {
		const cells = [];
		for (let col = left; col <= right; col += 1) cells.push(sheet.value(row, col));
		while (cells.length && cells.at(-1) === null) cells.pop();
		return cells;
	};
	const cut = [];
	let cost = 200;
	const take = (row, cells, most = PART / 2) => {
		const whole = cells.reduce((sum, cell) => sum + costOf(cell), 20);
		if (whole <= most) return { cells, cost: whole };
		cut.push(row + 1);
		const short = fitted(cells, most);
		return { cells: short, cost: short.reduce((sum, cell) => sum + costOf(cell), 20) };
	};
	let headerRow = 0;
	while (headerRow < sheet.rows && !cellsOf(headerRow).length) headerRow += 1;
	const header = take(headerRow, cellsOf(headerRow), Math.min(PART / 2, room));
	cost += header.cost;
	const end = Math.min(sheet.rows, (range?.bottom ?? Infinity) + 1);
	// The header is given apart: the rows begin after it, unless those before were asked for.
	const first = start > 0 ? start : headerRow + 1;
	const rows = [];
	let at = first;
	for (; at < end && rows.length < limit; at += 1) {
		const row = take(at, cellsOf(at));
		if (cost + row.cost > room && (rows.length || room < PART)) {
			if (cut.at(-1) === at + 1) cut.pop();
			break;
		}
		cost += row.cost;
		rows.push(row.cells);
	}
	const merges = sheet.merges.filter((merge) => (merge.to >= first && merge.from < at) || (merge.from <= headerRow && merge.to >= headerRow)).map(({ ref }) => ref);
	return {
		cost,
		given: {
			rowCount: sheet.rows,
			columnCount: sheet.cols,
			...(sheet.rows ? { headerRow: headerRow + 1, header: header.cells } : {}),
			from: first + 1,
			rows,
			next: at < end ? at + 1 : null,
			...(merges.length ? { merges: merges.slice(0, 50) } : {}),
			...(cut.length ? { cutRows: cut } : {}),
			...(sheet.uncomputed ? { note: t('有的公式没有存算好的值，给的是公式本身（= 开头）') } : {}),
		},
	};
}

/** A file's text as it is decoded, a chunk at a time: a log of any size takes no more memory than one. */
async function* decodedChunks(handle, encoding) {
	const decoder = new TextDecoder(encoding);
	for await (const chunk of handle.createReadStream({ start: 0, autoClose: false })) yield decoder.decode(chunk, { stream: true });
	yield decoder.decode();
}

/**
 * The lines from `from` (counted from 1) as they are written, as many as fit a page (`most` at most); `whole`: read on to
 * count them all. A line longer than a page is cut, and said to be.
 */
async function linesFrom(chunks, { from = 1, most = Infinity, whole }) {
	let line = 1;
	let current = '';
	let length = 0;
	let started = false;
	let text = '';
	let cost = 0;
	let next = null;
	let last = from - 1;
	const cut = [];
	const ended = () => {
		if (line >= from && next === null) {
			const long = length > current.length;
			const costs = JSON.stringify(current).length;
			if (text && (cost + costs > PART || line - from >= most)) next = line;
			else {
				text += long ? `${current}…\n` : current;
				cost += costs;
				last = line;
				if (long) cut.push({ line, length });
			}
		}
		line += 1;
		current = '';
		length = 0;
		started = false;
	};
	reading: for await (const chunk of chunks) {
		for (let at = 0; at < chunk.length; ) {
			const newline = chunk.indexOf('\n', at);
			const end = newline === -1 ? chunk.length : newline + 1;
			started = true;
			length += end - at;
			// Only what a page can hold of one line is kept.
			if (line >= from && next === null && current.length < PART / 2) current += chunk.slice(at, Math.min(end, at + PART / 2 - current.length));
			at = end;
			if (newline !== -1) ended();
			if (next !== null && !whole) break reading;
		}
	}
	if (started && !(next !== null && !whole)) ended();
	return {
		...(whole || next === null ? { lineCount: line - 1 } : {}),
		from,
		to: last,
		next,
		text,
		...(cut.length ? { cutLines: cut, note: t('太长的行只给了开头：要全部就让程序读 file 指的文件') } : {}),
	};
}
