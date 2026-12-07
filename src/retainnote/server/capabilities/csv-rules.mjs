import { z } from 'astro/zod';
import { parseDelimited } from '../../files/table-text.ts';
import { refuse } from '../refusal.mjs';
import { t } from '@blog/i18n/index.mjs';

export const CSV_LIMIT = 512 * 1024;
const ROW_LIMIT = 10_000;
const ISSUE_LIMIT = 100;
const JSON_OPTIONS = { jitless: true };
const column = z.string().min(1).max(80);
const check = z.enum(['non-empty', 'integer', 'number', 'unique']);
const issueCode = z.enum(['header', 'required-column', 'row-width', 'empty-data', ...check.options]);
const document = z.strictObject({
	id: z.string().max(48).regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u),
	version: z.number().int().positive(),
	title: z.string().trim().min(1).max(100),
	columns: z.array(z.strictObject({ name: column, checks: z.array(check).max(check.options.length) })).min(1).max(32),
	examples: z.array(z.strictObject({
		csv: z.string().min(1).max(4096),
		expect: z.array(issueCode).max(issueCode.options.length),
	})).min(2).max(8),
});

export const csvRuleSchema = z.toJSONSchema(document);
export const RULE_LIMIT = 256 * 1024;

export function validateRulePack(input) {
	const parsed = document.safeParse(input, JSON_OPTIONS);
	if (!parsed.success) {
		const fields = parsed.error.issues.map(({ path }) => path.join('.') || '$').slice(0, 8);
		throw refuse(400, t('规则字段不符合要求：{fields}', { fields: fields.join(', ') }));
	}
	const pack = parsed.data;
	if (new Set(pack.columns.map(({ name }) => name)).size !== pack.columns.length ||
		pack.columns.some(({ name, checks }) => name.trim() !== name || !name.trim() || new Set(checks).size !== checks.length)) {
		throw refuse(400, t('列名和同一列的检查项必须唯一，列名不能留有首尾空格'));
	}
	if (!pack.examples.some(({ expect }) => !expect.length) || !pack.examples.some(({ expect }) => expect.length)) {
		throw refuse(400, t('请至少提供一个通过样例和一个失败样例'));
	}
	const examples = pack.examples.map(({ csv, expect }, index) => {
		const result = checkCsv(pack, csv);
		const actual = [...new Set(result.issues.map(({ code }) => code))].sort();
		if (result.truncated || JSON.stringify(actual) !== JSON.stringify([...expect].sort())) {
			throw refuse(422, t('第 {index} 个样例未达到预期，实际检查结果：{actual}', {
				index: index + 1, actual: actual.join(', ') || t('通过'),
			}));
		}
		return { expect, actual };
	});
	return { pack, examples };
}

const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u;
const INTEGER = /^[+-]?\d+$/u;

export function checkCsv(pack, csv) {
	if (Buffer.byteLength(csv) > CSV_LIMIT) throw refuse(413, t('CSV 超过 512 KiB'));
	let table;
	try {
		table = parseDelimited(csv, ',', { strict: true });
	} catch {
		throw refuse(422, t('CSV 引号格式不正确'));
	}
	if (table.length > ROW_LIMIT + 1) throw refuse(413, t('CSV 超过 10000 条数据记录'));
	const [first = [], ...rows] = table;
	const header = first.map((value) => value.trim());
	const issues = [];
	let count = 0;
	const report = (code, row, column) => {
		count += 1;
		if (issues.length < ISSUE_LIMIT) issues.push({ code, row, ...(column === undefined ? {} : { column }) });
	};
	if (!header.length || header.some((value) => !value) || new Set(header).size !== header.length) report('header', 1);
	if (rows.length === 0) report('empty-data', 1);
	const columns = pack.columns.flatMap(({ name, checks }) => {
		const index = header.indexOf(name);
		if (index >= 0) return [{ name, index, checks, seen: new Set() }];
		report('required-column', 1, name);
		return [];
	});
	for (const [index, row] of rows.entries()) {
		const record = index + 2;
		if (row.length !== header.length) report('row-width', record);
		for (const { name, index: cell, checks, seen } of columns) {
			const value = row[cell]?.trim() ?? '';
			for (const code of checks) {
				if (code === 'non-empty' && !value ||
					code === 'integer' && value && (!INTEGER.test(value) || !Number.isSafeInteger(Number(value))) ||
					code === 'number' && value && (!DECIMAL.test(value) || !Number.isFinite(Number(value))) ||
					code === 'unique' && value && seen.has(value)) report(code, record, name);
			}
			if (value && checks.includes('unique')) seen.add(value);
		}
	}
	return { ok: count === 0, rows: rows.length, issueCount: count, issues, truncated: count > issues.length };
}
