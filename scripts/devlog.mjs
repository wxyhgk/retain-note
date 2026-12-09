#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const logs = join(root, 'docs', 'devlog');

const COLUMNS = {
	change: ['date', 'area', 'summary', 'why', 'change', 'commits', 'verify', 'status', 'next'],
	decision: ['date', 'id', 'title', 'choice', 'alternatives', 'why'],
};

const pad = (value) => String(value).padStart(2, '0');
const now = new Date();
const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

/** CSV text to rows (RFC 4180: quoted fields may hold commas, quotes doubled, and line breaks). */
function parse(text) {
	const rows = [];
	let row = [];
	let value = '';
	let quoted = false;
	for (let at = 0; at < text.length; at += 1) {
		const char = text[at];
		if (quoted) {
			if (char !== '"') value += char;
			else if (text[at + 1] === '"') { value += '"'; at += 1; }
			else quoted = false;
		} else if (char === '"') quoted = true;
		else if (char === ',') { row.push(value); value = ''; }
		else if (char === '\n') { row.push(value); rows.push(row); row = []; value = ''; }
		else if (char !== '\r') value += char;
	}
	if (value !== '' || row.length) { row.push(value); rows.push(row); }
	return rows.filter((line) => line.length > 1 || line[0] !== '');
}

/** A field as CSV writes it: quoted when it holds a comma, a quote or a line break. */
function field(value) {
	const text = String(value ?? '');
	return /[",\n\r]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function flags(argv) {
	const out = {};
	for (let at = 0; at < argv.length; at += 1) {
		const arg = argv[at];
		if (!arg.startsWith('--')) throw new Error(`不认识的参数：${arg}`);
		const key = arg.slice(2);
		const next = argv[at + 1];
		if (next === undefined || next.startsWith('--')) { out[key] = true; continue; }
		out[key] = next;
		at += 1;
	}
	return out;
}

async function add(kind, options) {
	const columns = COLUMNS[kind];
	if (!columns) throw new Error(`没有这种记录：${kind}`);
	const date = options.date ?? today;
	if (!/^\d{4}-\d{2}-\d{2}$/u.test(date)) throw new Error(`日期要写成 2026-12-09：${date}`);
	const file = kind === 'decision' ? join(logs, 'decisions.csv') : join(logs, `${date.slice(0, 7)}.csv`);
	const row = columns.map((column) => {
		const value = options[column] ?? (column === 'date' ? date : column === 'status' ? 'done' : '');
		if (value === true) throw new Error(`--${column} 后面要跟一个值`);
		return value;
	});
	for (const column of ['area', 'summary']) {
		if (kind === 'change' && !row[columns.indexOf(column)]) throw new Error(`缺 --${column}（这次改了什么）`);
	}
	for (const column of ['id', 'title', 'choice']) {
		if (kind === 'decision' && !row[columns.indexOf(column)]) throw new Error(`缺 --${column}（这个决定是什么）`);
	}
	await mkdir(logs, { recursive: true });
	let text = '';
	try {
		text = await readFile(file, 'utf8');
	} catch {
		text = `${columns.join(',')}\n`;
	}
	const lines = parse(text);
	const header = lines[0] ?? [];
	if (header.join(',') !== columns.join(',')) throw new Error(`${file} 的表头不是 ${columns.join(',')}`);
	const line = row.map(field).join(',');
	const next = text.endsWith('\n') || text === '' ? `${text}${line}\n` : `${text}\n${line}\n`;
	await writeFile(file, next);
	console.log(`${file}\n${line}`);
}

async function check() {
	await mkdir(logs, { recursive: true });
	const files = (await readdir(logs)).filter((name) => name.endsWith('.csv')).sort();
	if (!files.length) throw new Error('docs/devlog 里还没有 CSV');
	let rows = 0;
	for (const name of files) {
		const text = await readFile(join(logs, name), 'utf8');
		const lines = parse(text);
		const header = lines[0] ?? [];
		if (header.join(',') !== COLUMNS.change.join(',') && header.join(',') !== COLUMNS.decision.join(',')) throw new Error(`${name}: 表头和两种记录都对不上`);
		for (const [at, line] of lines.entries()) {
			if (line.length !== header.length) throw new Error(`${name}: 第 ${at + 1} 行有 ${line.length} 列，表头是 ${header.length}`);
		}
		rows += lines.length - 1;
		console.log(`ok ${name}: ${lines.length - 1} 行`);
	}
	console.log(`ok 共 ${rows} 行，${files.length} 个文件`);
}

function draft(options) {
	const since = options.since ?? today;
	const out = execFileSync('git', ['log', '--merges', `--since=${since}`, '--date=short', '--pretty=format:%h%x09%ad%x09%s'], { cwd: root, encoding: 'utf8' });
	const lines = out.split('\n').filter(Boolean).map((line) => {
		const [hash, date, subject] = line.split('\t');
		const branch = /Merge branch '([^']+)'/u.exec(subject ?? '')?.[1];
		return { date, summary: branch ?? subject ?? '', commits: hash };
	});
	if (!lines.length) { console.log('（这段时间没有合并提交）'); return; }
	for (const line of lines) {
		console.log([line.date, '', line.summary, '', '', line.commits, '', 'done', ''].map(field).join(','));
	}
}

const [command, ...rest] = process.argv.slice(2);
try {
	if (command === 'add') {
		const options = flags(rest);
		const kind = options.kind === 'decision' || options.kind === true ? 'decision' : 'change';
		await add(kind, options);
	} else if (command === 'check') {
		await check();
	} else if (command === 'draft') {
		draft(flags(rest));
	} else {
		console.log(`用法：
  node scripts/devlog.mjs add --area … --summary … [--why …] [--change …] [--commits …] [--verify …] [--status done] [--next …] [--date 2026-12-09]
  node scripts/devlog.mjs add --kind decision --id D1 --title … --choice … [--alternatives …] [--why …] [--date 2026-12-09]
  node scripts/devlog.mjs draft [--since 2026-12-01]
  node scripts/devlog.mjs check`);
		process.exitCode = 1;
	}
} catch (error) {
	console.error(error instanceof Error ? error.message : error);
	process.exitCode = 1;
}
