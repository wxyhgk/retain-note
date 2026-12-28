import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import JSZip from 'jszip';
import * as XLSX from 'xlsx';

import { createRetainNoteOps } from '../src/retainnote/ops/retainnote-ops.mjs';
import { createPagesCapability } from '../src/retainnote/server/capabilities/pages.mjs';
import { CapabilityRegistry } from '../src/retainnote/server/capabilities/registry.mjs';
import { ArticleRepository } from '../src/retainnote/server/articles/article-repository.mjs';
import { ArticleFilesText } from '../src/retainnote/server/articles/article-files-text.mjs';
import { DriveText } from '../src/retainnote/server/drive/drive-text.mjs';

// The files attached to the pages, for an AI: listed, searched and read (page-files.mjs), by the operations
// themselves, the command line, the MCP server and the panel's read-only one.

const root = fileURLToPath(new URL('..', import.meta.url));
const officeFixture = (name: string) => join(root, 'tests/e2e/fixtures/office', name);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAADElEQVR4nGNgIA0AAAAyAAGfZtxhAAAAAElFTkSuQmCC', 'base64');

type Read = {
	file: string; kind: string; readable?: false; reason?: string; text?: string; next?: number | null; lineCount?: number; from?: number; to?: number; encoding?: string;
	width?: number; height?: number; hiddenSheets?: string[]; otherSheets?: string[]; cutLines?: Array<{ line: number; length: number }>;
	sheets: Array<{ name?: string; rowCount: number; columnCount: number; headerRow: number; header: unknown[]; from: number; rows: unknown[][]; next: number | null; merges?: string[]; note?: string; cutRows?: number[] }>;
};

/** Notes of their own, with one page 《分子》 (slug `mol`) and another (`other`). */
async function notes(t: TestContext) {
	const base = mkdtempSync(join(tmpdir(), 'retainnote-page-files-'));
	const blog = join(base, 'blog');
	mkdirSync(join(base, 'notes'), { recursive: true });
	mkdirSync(blog);
	process.env.RETAINNOTE_BLOG_DIR = blog;
	process.env.RETAINNOTE_NOTES_DIR = join(base, 'notes');
	t.after(() => {
		rmSync(base, { recursive: true, force: true });
		delete process.env.RETAINNOTE_BLOG_DIR;
		delete process.env.RETAINNOTE_NOTES_DIR;
	});
	const ops = createRetainNoteOps({ root });
	await ops.createPage({ title: '分子', slug: 'mol', body: '前言。\n\n[数据](./assets/MR-TADF分子数据表.xlsx)\n' });
	await ops.createPage({ title: '别的', slug: 'other', body: '没有附件。' });
	const put = (slug: string, path: string, bytes: string | Uint8Array) => {
		const file = join(blog, slug, path);
		mkdirSync(join(file, '..'), { recursive: true });
		writeFileSync(file, bytes);
		return file;
	};
	const read = (args: Parameters<typeof ops.readPageFile>[0]) => ops.readPageFile(args) as Promise<unknown> as Promise<Read>;
	return { base, blog, ops, put, read };
}

/** A workbook as the note's: a sheet of molecules under a merged title, a second sheet, a hidden one. */
function workbook(): Uint8Array {
	const book = XLSX.utils.book_new();
	const molecules = XLSX.utils.aoa_to_sheet([
		['MR-TADF 分子', null, null, null],
		['名称', 'SMILES', 'ΔEst (eV)', '编号'],
		['DABNA-1', 'c1ccc2c(c1)B1c3ccccc3N(c3ccccc3)c3cccc(c31)N2c1ccccc1', 0.1234567890123, '007'],
		['甲', 'F/C=C\\F', null, '008'],
		[],
		['乙', 'O=C(O)c1ccccc1', 1e-7, null],
	]);
	molecules['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 3 } }, { s: { r: 2, c: 0 }, e: { r: 3, c: 0 } }];
	// Shown rounded; what is kept is not.
	molecules.C3!.z = '0.00';
	molecules.E3 = { t: 'n', f: 'C3*2', v: 0.2469135780246 };
	molecules.F3 = { t: 'n', v: 45000, z: 'yyyy-mm-dd' };
	molecules['!ref'] = 'A1:F6';
	XLSX.utils.book_append_sheet(book, molecules, '分子 数据');
	XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['溶剂', '介电常数'], ['甲苯', 2.38]]), '溶剂');
	XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['草稿']]), '藏起来的');
	book.Workbook = { Sheets: [{ Hidden: 0 }, { Hidden: 0 }, { Hidden: 1 }] };
	return new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

test('a page’s files listed: kind, size, time and the lines that use them; ai/, hidden files and links left out', async (t) => {
	const { base, blog, ops, put } = await notes(t);
	put('mol', 'assets/MR-TADF分子数据表.xlsx', workbook());
	put('mol', 'img/a.png', PNG);
	put('mol', 'ai/history/old.md', '旧');
	put('mol', 'assets/.secret', 'x');
	writeFileSync(join(base, 'outside.txt'), 'x');
	symlinkSync(join(base, 'outside.txt'), join(blog, 'mol/assets/link.txt'));
	const { files, total, next } = await ops.listFiles({ slug: 'mol' }) as { files: Array<Record<string, unknown>>; total: number; next: number | null };
	assert.deepEqual(files.map(({ path, kind }) => [path, kind]), [['assets/MR-TADF分子数据表.xlsx', 'table'], ['img/a.png', 'image']]);
	assert.deepEqual([total, next], [2, null]);
	const lines = readFileSync(join(blog, 'mol/index.md'), 'utf8').split('\n');
	assert.match(lines[(files[0]!.used as number[])[0]! - 1]!, /MR-TADF/u);
	assert.deepEqual(files[1]!.used, []);
	assert.equal(files[1]!.size, PNG.length);
	assert.ok(Math.abs(Date.now() - (files[1]!.modified as number)) < 60_000);
	assert.deepEqual((await ops.listFiles({ slug: 'other' })), { slug: 'other', files: [], total: 0, next: null });
	await assert.rejects(ops.listFiles({ slug: 'nowhere' }), { code: 'PAGE_NOT_FOUND' });
	await assert.rejects(ops.listFiles({}), { code: 'INVALID_ARGUMENTS' });
});

test('files found by name in every page: Chinese, spaces, case, full width, a wildcard; in pages', async (t) => {
	const { ops, put } = await notes(t);
	put('mol', 'assets/MR-TADF分子数据表.xlsx', workbook());
	put('mol', 'assets/实验 记录（一）.txt', 'x');
	put('other', 'assets/ＡＢＣ.csv', 'a,b\n');
	put('other', 'assets/e\u0301tude.txt', 'x');
	const named = async (name: string) => (await ops.listFiles({ name })).files.map((file) => `${(file as { slug: string }).slug}/${file.path}`);
	const table = ['mol/assets/MR-TADF分子数据表.xlsx'];
	for (const name of ['分子数据', 'mr-tadf', 'ＭＲ－ＴＡＤＦ', '数据 tadf', 'MR-TADF*.xlsx', '分子 数据表.XLSX']) assert.deepEqual(await named(name), table, name);
	for (const name of ['实验记录', '实验 记录', '记录(一)']) assert.deepEqual(await named(name), ['mol/assets/实验 记录（一）.txt'], name);
	assert.deepEqual(await named('abc'), ['other/assets/ＡＢＣ.csv']);
	assert.deepEqual(await named('étude'), ['other/assets/e\u0301tude.txt']);
	assert.deepEqual(await named('没有的'), []);
	for (let index = 0; index < 5; index += 1) put('other', `assets/run-${index}.log`, 'x');
	const first = await ops.listFiles({ name: 'run-', limit: 3 });
	assert.deepEqual([first.files.length, first.total, first.next], [3, 5, 3]);
	const second = await ops.listFiles({ name: 'run-', limit: 3, offset: first.next! });
	assert.deepEqual([second.files.map((file) => file.path), second.next], [['assets/run-3.log', 'assets/run-4.log'], null]);
});

test('a workbook read by its sheets: numbers whole, formulas worked out, dates, empty and merged cells', async (t) => {
	const { ops, put, read, blog } = await notes(t);
	put('mol', 'assets/MR-TADF分子数据表.xlsx', workbook());
	const whole = await read({ slug: 'mol', path: 'assets/MR-TADF分子数据表.xlsx' });
	assert.equal(whole.file, join(blog, 'mol', 'assets', 'MR-TADF分子数据表.xlsx'));
	assert.deepEqual(whole.sheets.map((sheet) => sheet.name), ['分子 数据', '溶剂']);
	assert.deepEqual(whole.hiddenSheets, ['藏起来的']);
	const [molecules, solvents] = whole.sheets;
	assert.deepEqual([molecules!.rowCount, molecules!.columnCount, molecules!.headerRow, molecules!.header], [6, 6, 1, ['MR-TADF 分子']]);
	assert.deepEqual(molecules!.rows, [
		['名称', 'SMILES', 'ΔEst (eV)', '编号'],
		['DABNA-1', 'c1ccc2c(c1)B1c3ccccc3N(c3ccccc3)c3cccc(c31)N2c1ccccc1', 0.1234567890123, '007', 0.2469135780246, '2023-03-15'],
		['甲', 'F/C=C\\F', null, '008'],
		[],
		['乙', 'O=C(O)c1ccccc1', 1e-7],
	]);
	assert.deepEqual([molecules!.from, molecules!.next, molecules!.merges], [2, null, ['A1:D1', 'A3:A4']]);
	assert.deepEqual([solvents!.header, solvents!.rows], [['溶剂', '介电常数'], [['甲苯', 2.38]]]);

	const column = await read({ slug: 'mol', path: 'MR-TADF分子数据表.xlsx', sheet: '分子数据', range: 'B3:B6' });
	assert.deepEqual(column.sheets[0]!.rows, [['c1ccc2c(c1)B1c3ccccc3N(c3ccccc3)c3cccc(c31)N2c1ccccc1'], ['F/C=C\\F'], [], ['O=C(O)c1ccccc1']]);
	assert.deepEqual(column.otherSheets, ['溶剂']);
	assert.deepEqual((await read({ slug: 'mol', path: 'assets/MR-TADF分子数据表.xlsx', sheet: '藏起来的' })).sheets[0]!.header, ['草稿']);
	await assert.rejects(ops.readPageFile({ slug: 'mol', path: 'assets/MR-TADF分子数据表.xlsx', sheet: '没有' }), (error: Error & { candidates?: unknown }) => /没有工作表/u.test(error.message) && Array.isArray(error.candidates));
	await assert.rejects(ops.readPageFile({ slug: 'mol', path: 'assets/MR-TADF分子数据表.xlsx', offset: 3 }), /用 sheet 说明/u);
	await assert.rejects(ops.readPageFile({ slug: 'mol', path: 'assets/MR-TADF分子数据表.xlsx', range: '乱写' }), /range/u);
});

test('a formula saved with no value is given as it is, and said; a workbook with a password or broken is said to be', async (t) => {
	const { put, read } = await notes(t);
	const zip = await JSZip.loadAsync(workbook());
	const part = 'xl/worksheets/sheet1.xml';
	const xml = await zip.file(part)!.async('string');
	assert.match(xml, /<v>0\.2469135780246<\/v>/u);
	zip.file(part, xml.replace('<v>0.2469135780246</v>', ''));
	put('mol', 'assets/a.xlsx', await zip.generateAsync({ type: 'uint8array' }));
	const sheet = (await read({ slug: 'mol', path: 'assets/a.xlsx' })).sheets[0]!;
	assert.equal(sheet.rows[1]![4], '=C3*2');
	assert.match(sheet.note!, /公式/u);
	put('mol', 'assets/broken.xlsx', 'PK\u0003\u0004 not a workbook');
	const broken = await read({ slug: 'mol', path: 'assets/broken.xlsx' });
	assert.deepEqual([broken.readable, typeof broken.reason, typeof broken.file], [false, 'string', 'string']);
	const name = Array.from('EncryptedPackage', (char) => [char.charCodeAt(0), 0]).flat();
	put('mol', 'assets/locked.xlsx', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, ...name, 0, 0]));
	assert.match((await read({ slug: 'mol', path: 'assets/locked.xlsx' })).reason!, /密码/u);
});

test('a long sheet a page at a time: every row once, the header each time, no page too large; a CSV as written', async (t) => {
	const { put, read } = await notes(t);
	const count = 3000;
	const rows = Array.from({ length: count }, (_, index) => [`分子 ${index + 1}`, 'C'.repeat((index % 40) + 1), index / 7]);
	const book = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['名称', 'SMILES', '能量'], ...rows]), '表');
	put('mol', 'assets/long.xlsx', new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer));
	const seen: unknown[][] = [];
	let offset: number | undefined;
	for (let pages = 0; pages < 50; pages += 1) {
		const page = await read({ slug: 'mol', path: 'assets/long.xlsx', limit: 1000, ...(offset ? { offset } : {}) });
		assert.ok(JSON.stringify(page, null, 2).length < 50_000);
		const sheet = page.sheets[0]!;
		assert.deepEqual([sheet.rowCount, sheet.header], [count + 1, ['名称', 'SMILES', '能量']]);
		seen.push(...sheet.rows);
		if (sheet.next === null) break;
		offset = sheet.next;
	}
	assert.deepEqual(seen, rows);
	const few = (await read({ slug: 'mol', path: 'assets/long.xlsx' })).sheets[0]!;
	assert.deepEqual([few.rows.length, few.next], [200, 202]);

	put('mol', 'assets/raw.csv', '编号,值,SMILES\n007,1.2300,=C\n12345678901234567890,1-2,"a\nb"\n');
	assert.deepEqual((await read({ slug: 'mol', path: 'assets/raw.csv' })).sheets.map(({ name, header, rows: cells }) => ({ name, header, cells })), [
		{ name: undefined, header: ['编号', '值', 'SMILES'], cells: [['007', '1.2300', '=C'], ['12345678901234567890', '1-2', 'a\nb']] },
	]);
	// One cell of a size no page holds: cut, said to be, and gone on from.
	put('mol', 'assets/wide.csv', `a,b\n${'x'.repeat(90_000)},1\n2,3\n`);
	const wide = (await read({ slug: 'mol', path: 'assets/wide.csv' })).sheets[0]!;
	assert.deepEqual([wide.cutRows, wide.rows[0]![1], wide.rows[1]], [[2], '1', ['2', '3']]);
	assert.ok(JSON.stringify(wide).length < 5000);
});

test('a workbook too large to be read whole: only the rows asked for, what it says of its length', async (t) => {
	const { put, read } = await notes(t);
	// Words no compression makes small: past 2 MB.
	const words = (seed: number) => Array.from({ length: 30 }, (_, at) => Math.sin(seed * 31 + at).toString(36).slice(3, 12)).join('');
	const book = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['a', 'b'], ...Array.from({ length: 16_000 }, (_, index) => [index + 1, words(index)])]), '大');
	const bytes = new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx', compression: true }) as ArrayBuffer);
	assert.ok(bytes.length > 2 * 1024 * 1024);
	put('mol', 'assets/big.xlsx', bytes);
	const sheet = (await read({ slug: 'mol', path: 'assets/big.xlsx', offset: 100, limit: 5 })).sheets[0]!;
	assert.deepEqual([sheet.rowCount, sheet.from, sheet.rows.map((row) => row[0]), sheet.next], [16_001, 100, [99, 100, 101, 102, 103], 105]);
	const last = (await read({ slug: 'mol', path: 'assets/big.xlsx', offset: 16_001 })).sheets[0]!;
	assert.deepEqual([last.rows.map((row) => row[0]), last.next], [[16_000], null]);
});

test('text, molecules, Word and PDF by lines; GBK; a picture’s size; what cannot be read says why and where it is', async (t) => {
	const { ops, put, read } = await notes(t);
	const xyz = '3\r\n水\r\nO 0 0 0.117\r\nH 0 0.757 -0.469\r\nH 0 -0.757 -0.469\r\n';
	put('mol', 'assets/water.xyz', xyz);
	const water = await read({ slug: 'mol', path: 'assets/water.xyz' });
	assert.deepEqual([water.text, water.lineCount, water.next], [xyz, 5, null]);
	const log = Array.from({ length: 5000 }, (_, index) => `line ${index + 1} ${'-'.repeat(20)}\n`);
	put('mol', 'assets/opt.log', log.join(''));
	const part = await read({ slug: 'mol', path: 'assets/opt.log', offset: 4000, limit: 2 });
	assert.deepEqual([part.text, part.from, part.to, part.next, part.lineCount], [log.slice(3999, 4001).join(''), 4000, 4001, 4002, 5000]);
	let all = '';
	for (let offset: number | null = 1; offset; ) {
		const page: Read = await read({ slug: 'mol', path: 'assets/opt.log', offset });
		assert.ok(page.text!.length <= 40_000);
		all += page.text;
		offset = page.next!;
	}
	assert.equal(all, log.join(''));
	put('mol', 'assets/gbk.txt', Buffer.from([0xb7, 0xd6, 0xd7, 0xd3, 0x0a])); // 分子
	assert.deepEqual([(await read({ slug: 'mol', path: 'assets/gbk.txt' })).text, (await read({ slug: 'mol', path: 'assets/gbk.txt' })).encoding], ['分子\n', 'gb18030']);
	put('mol', 'assets/one-line.json', `["${'字'.repeat(100_000)}"]`);
	const line = await read({ slug: 'mol', path: 'assets/one-line.json' });
	assert.deepEqual(line.cutLines, [{ line: 1, length: 100_004 }]);
	assert.ok(line.text!.length < 21_000);

	copyFileSync(officeFixture('report.docx'), join(put('mol', 'assets/x', ''), '..', '报告.docx'));
	assert.match((await read({ slug: 'mol', path: 'assets/报告.docx' })).text!, /水分子的几何优化报告/u);
	copyFileSync(officeFixture('report.pdf'), join(put('mol', 'assets/x', ''), '..', 'report.pdf'));
	const pdf = await read({ slug: 'mol', path: 'assets/report.pdf' });
	assert.ok(pdf.text || /pdftotext|没有文字/u.test(pdf.reason!));
	put('mol', 'img/a.png', PNG);
	const picture = await read({ slug: 'mol', path: 'img/a.png' });
	assert.deepEqual([picture.kind, picture.width, picture.height, picture.text], ['image', 3, 2, undefined]);
	for (const [name, bytes] of [['a.zip', 'PK\u0003\u0004\0\0'], ['old.doc', 'x'], ['calc.chk', '\0\u0001\u0002']] as const) {
		const file = put('mol', `assets/${name}`, bytes);
		const told = await read({ slug: 'mol', path: `assets/${name}` });
		assert.deepEqual([told.readable, Boolean(told.reason), told.file], [false, true, file], name);
	}
	// Past what is read of a workbook; a sparse file, so nothing is written.
	truncateSync(put('mol', 'assets/huge.xlsx', 'PK'), 30_000_000);
	assert.match((await read({ slug: 'mol', path: 'assets/huge.xlsx' })).reason!, /25 MB/u);
	await assert.rejects(ops.readPageFile({ slug: 'mol', path: 'assets/没有.csv' }), (error: Error & { code?: string; candidates?: unknown[] }) => error.code === 'FILE_NOT_FOUND' && error.candidates!.length > 0);
});

test('only the page’s own attached files can be read', async (t) => {
	const { base, blog, ops, put } = await notes(t);
	const outside = join(base, 'outside.txt');
	writeFileSync(outside, 'secret');
	put('other', 'assets/b.txt', 'secret');
	put('mol', 'assets/a.txt', 'a');
	put('mol', 'ai/history/old.md', 'secret');
	symlinkSync(outside, join(blog, 'mol/assets/link.txt'));
	mkdirSync(join(base, 'folder'));
	writeFileSync(join(base, 'folder/in.txt'), 'secret');
	symlinkSync(join(base, 'folder'), join(blog, 'mol/assets/linked'));
	for (const path of ['../other/assets/b.txt', 'assets/../../other/assets/b.txt', './../other/assets/b.txt', 'assets/../index.md', outside, 'C:\\Windows\\win.ini', 'assets\\a.txt', 'ai/history/old.md', 'index.md', 'assets/link.txt', 'link.txt', 'assets/linked/in.txt', 'assets', 'assets/', '', 'assets/a.txt\0'])
		await assert.rejects(ops.readPageFile({ slug: 'mol', path }), (error: { statusCode?: number }) => [400, 403, 404].includes(error.statusCode ?? 0), JSON.stringify(path));
	for (const slug of ['..', '../other', '.', 'mol/assets', '']) await assert.rejects(ops.readPageFile({ slug, path: 'assets/a.txt' }), { code: 'PAGE_NOT_FOUND' }, slug);
	assert.equal(((await ops.readPageFile({ slug: 'mol', path: './assets/a.txt' })) as unknown as Read).text, 'a');
	assert.deepEqual((await ops.searchFiles({ query: 'secret' })).files.map(({ slug, path }) => [slug, path]), [['other', 'assets/b.txt']]);
	// The page's folder of files a link itself: nothing of it.
	rmSync(join(blog, 'other/assets'), { recursive: true });
	symlinkSync(join(base, 'folder'), join(blog, 'other/assets'));
	assert.deepEqual((await ops.listFiles({ slug: 'other' })).files, []);
	await assert.rejects(ops.readPageFile({ slug: 'other', path: 'assets/in.txt' }));
	assert.deepEqual((await ops.searchFiles({ query: 'secret' })).files, []);
});

test('the words of the attached files searched: the lines, the sheet, a file just added; one not read yet is not called missing', async (t) => {
	const { base, blog, ops, put } = await notes(t);
	put('mol', 'assets/表.xlsx', workbook());
	put('mol', 'assets/opt.log', 'start\n SCF Done:  E(RB3LYP) =  -76.4089 A.U.\nNormal termination\n');
	const energy = await ops.searchFiles({ query: 'scf  ｒｂ３ｌｙｐ' });
	assert.deepEqual(energy, { files: [{ slug: 'mol', title: '分子', path: 'assets/opt.log', matches: 1, lines: [{ line: 2, text: 'SCF Done:  E(RB3LYP) =  -76.4089 A.U.' }] }], total: 1, next: null });
	const molecule = (await ops.searchFiles({ query: 'DABNA-1' })).files;
	assert.equal(molecule[0]!.lines[0]!.sheet, '分子 数据');
	assert.match(molecule[0]!.lines[0]!.text, /c1ccc2c/u);
	// At once after the last look: the file just put there, and one page's only.
	put('other', 'assets/new.log', 'E(RB3LYP) again\n');
	assert.deepEqual((await ops.searchFiles({ query: 'rb3lyp' })).files.map((file) => file.slug), ['mol', 'other']);
	assert.deepEqual((await ops.searchFiles({ query: 'rb3lyp', slug: 'other' })).files.map((file) => file.path), ['assets/new.log']);
	const paged = await ops.searchFiles({ query: 'rb3lyp', limit: 1 });
	assert.deepEqual([paged.files.length, paged.total, paged.next], [1, 2, 1]);
	put('other', 'assets/bad.docx', 'not a document');
	const { unread } = await ops.searchFiles({ query: '没有这个词' });
	assert.deepEqual([unread!.total, unread!.files[0]!.path], [1, 'assets/bad.docx']);

	put('other', 'assets/later.log', 'the rarest word\n');
	// Reading held up, then finished while the words are looked in: what was not read is still not called missing.
	const refresh = ArticleFilesText.prototype.refresh;
	const held = t.mock.method(ArticleFilesText.prototype, 'refresh', () => new Promise(() => {}));
	const early = await ops.searchFiles({ query: 'rarest', wait: 10 });
	held.mock.mockImplementation(async function (this: ArticleFilesText) {
		await new Promise((resolve) => setTimeout(resolve, 20));
	});
	const { texts } = DriveText.prototype;
	const slow = t.mock.method(DriveText.prototype, 'texts', async function (this: DriveText) {
		const kept = await texts.call(this);
		await new Promise((resolve) => setTimeout(resolve, 60));
		return kept;
	});
	assert.equal((await ops.searchFiles({ query: 'rarest', wait: 1 })).indexing, true);
	slow.mock.restore();
	held.mock.restore();
	assert.equal(ArticleFilesText.prototype.refresh, refresh);
	assert.deepEqual([early.files.length, early.indexing], [0, true]);
	assert.match(early.note!, /没读完/u);
	const text = new ArticleFilesText(blog, join(base, 'words'));
	assert.equal((await text.lines('rarest', { wait: 20_000 })).results.length, 1);
	const late = await ops.searchFiles({ query: 'rarest' });
	assert.deepEqual([late.files.length, 'indexing' in late], [1, false]);
});

test('read_page names the page’s files, and says nothing of them when there are none', async (t) => {
	const { ops, put } = await notes(t);
	const before = await ops.readPage({ slug: 'other' });
	assert.ok(!('files' in before));
	put('other', 'img/a.png', PNG);
	put('other', 'assets/数据.csv', 'a\n');
	const files = { total: 2, paths: ['assets/数据.csv', 'img/a.png'] };
	const { files: named, ...rest } = await ops.readPage({ slug: 'other' }) as { files: unknown };
	assert.deepEqual(named, files);
	assert.deepEqual(rest, before);
	for (const how of [{ outline: true }, { blocks: true }]) assert.deepEqual((await ops.readPage({ slug: 'other', ...how }) as { files: unknown }).files, files);
});

test('the three operations on the command line, over MCP, in the panel’s read-only MCP and in the control tree', async (t) => {
	const { blog, ops, put } = await notes(t);
	put('mol', 'assets/MR-TADF分子数据表.xlsx', workbook());
	const command = (...args: string[]) => JSON.parse(execFileSync(process.execPath, [join(root, 'bin/retainnote.mjs'), ...args], { encoding: 'utf8', env: process.env, timeout: 30_000 }));
	assert.equal(command('list-files', '--name', 'tadf').files[0].slug, 'mol');
	assert.equal(command('search-files', '--query', 'DABNA-1').files[0].path, 'assets/MR-TADF分子数据表.xlsx');
	assert.equal(command('read-page-file', '--slug', 'mol', '--path', 'assets/MR-TADF分子数据表.xlsx', '--range', 'B3:B3', '--sheet', '分子 数据').sheets[0].rows.length, 1);
	const refused = spawnSync(process.execPath, [join(root, 'bin/retainnote.mjs'), 'read-page-file', '--slug', 'mol', '--path', '../other/index.md'], { encoding: 'utf8', env: process.env });
	assert.equal(refused.status, 1);
	assert.ok(JSON.parse(refused.stderr).error);

	const calls = [
		{ name: 'list_files', arguments: { slug: 'mol' } },
		{ name: 'search_files', arguments: { query: 'DABNA-1' } },
		{ name: 'read_page_file', arguments: { slug: 'mol', path: 'assets/MR-TADF分子数据表.xlsx' } },
	];
	for (const panel of ['0', '1']) {
		const output = execFileSync(process.execPath, [join(root, 'bin/retainnote-mcp.mjs')], {
			encoding: 'utf8', timeout: 30_000, env: { ...process.env, RETAINNOTE_MCP_PANEL_READ_ONLY: panel },
			input: calls.map((params, id) => JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params })).join('\n') + '\n',
		});
		const answers = output.trim().split('\n').map((line) => JSON.parse(line)).sort((left, right) => left.id - right.id);
		assert.deepEqual(answers.map((answer) => answer.result.isError), [false, false, false]);
		const [listed, searched, whole] = answers.map((answer) => answer.result.structuredContent);
		assert.equal(listed.files[0].path, 'assets/MR-TADF分子数据表.xlsx');
		assert.equal(searched.files[0].slug, 'mol');
		assert.equal(whole.sheets[0].rows[2][1], 'F/C=C\\F');
	}

	const registry = new CapabilityRegistry();
	registry.register(createPagesCapability(new ArticleRepository(blog), ops));
	for (const { name, arguments: args } of calls) assert.ok(await registry.invoke(`pages.${name}`, args), name);
});

test('a workbook says of the pictures lying over its cells; a picture’s base64 in a file is not found by its letters', async (t) => {
	const { ops, put } = await notes(t);
	put('mol', 'assets/plain.xlsx', workbook());
	const zip = await JSZip.loadAsync(workbook());
	zip.file('xl/media/image1.png', PNG);
	zip.file('xl/media/image2.png', PNG);
	put('mol', 'assets/pictures.xlsx', new Uint8Array(await zip.generateAsync({ type: 'uint8array' })));
	const read = (path: string) => ops.readPageFile({ slug: 'mol', path, sheet: '溶剂' }) as Promise<any>;
	assert.equal((await read('assets/plain.xlsx')).pictures, undefined);
	const said = await read('assets/pictures.xlsx');
	assert.equal(said.pictures, 2);
	assert.match(said.picturesNote, /xl\/media/u);
	assert.equal(said.sheets.length, 1);

	const data = `aB3qzx${'Qk9PTUFSS3'.repeat(60)}`;
	put('mol', 'assets/page.html', `<p>说明 qzx 在这里</p>\n<img src="data:image/png;base64,${data}">\n`);
	const [page] = (await ops.searchFiles({ query: 'qzx' })).files.filter(({ path }: { path: string }) => path === 'assets/page.html') as Array<any>;
	assert.equal(page.matches, 1);
	assert.equal(JSON.stringify(page).includes('Qk9PTUFSS3'), false);
});
