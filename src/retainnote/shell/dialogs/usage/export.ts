// From Kettu: src/renderer/src/features/usage/export.ts (adapted)
//
// 用量 › 导出: what the chosen range used, whole (nothing folded into 其他), as CSV (a table: the sum, each model, each
// AI, then each hour, day, week or month the trend is drawn by) or JSON (the same, and the hours of the day), built in
// the page and downloaded. Kettu saves through its desktop's dialog; here the browser downloads it (the Mac app too).

import type { UsageHour } from '../../../api/ai.ts';
import { addDays, periodIndex, periodStarts, type DayRange, type TrendUnit } from './model.ts';

export type UsageExportFormat = 'csv' | 'json';

export interface UsageExportInput {
	/** The hours, all of them: those in the range are counted. */
	hours: readonly UsageHour[];
	range: DayRange;
	/** What the series is summed by: the trend's unit. */
	unit: TrendUnit;
	firstDay: number;
	/** What a model's name is when its AI said none. */
	unknownModel: string;
	exportedAt?: number;
	timezone?: string;
}

/** A sum of what was used. */
interface Parts {
	turns: number;
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	tokens: number;
	cost: Record<string, number>;
}

interface Row extends Parts {
	key: string;
	name: string;
	/** The AIs with any in the row, the most tokens first (their names). */
	agents: string[];
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/u;
const COUNTS = ['turns', 'input', 'output', 'cacheRead', 'cacheWrite', 'tokens'] as const;

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Local YYYY-MM-DD of a time. */
export function isoLocalDay(at: number): string {
	const date = new Date(at);
	return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function isoLocalHour(at: number): string {
	const date = new Date(at);
	return `${isoLocalDay(at)} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** The file's name, without its extension, for the range. */
export function usageExportFileName(range: DayRange): string {
	const start = isoLocalDay(range.from);
	const end = isoLocalDay(addDays(range.to, -1));
	return start === end ? `retainnote-usage-${start}` : `retainnote-usage-${start}-to-${end}`;
}

/** A text cell as RFC 4180 has it, what a spreadsheet would take for a formula (=, +, -, @) made text by a leading '. */
export function csvTextCell(value: string): string {
	const safe = FORMULA_PREFIX.test(value) ? `'${value}` : value;
	return /[",\r\n]/u.test(safe) ? `"${safe.replace(/"/gu, '""')}"` : safe;
}

function csvNumberCell(value: number | null, digits?: number): string {
	if (value === null || !Number.isFinite(value)) return '';
	return digits === undefined ? String(value) : String(round(value, digits));
}

const round = (value: number, digits: number) => Number(value.toFixed(digits));

function empty(): Parts {
	return { turns: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, tokens: 0, cost: {} };
}

function addInto(sum: Parts, hour: Parts): void {
	for (const key of COUNTS) sum[key] += hour[key];
	for (const [currency, amount] of Object.entries(hour.cost)) sum.cost[currency] = (sum.cost[currency] ?? 0) + amount;
}

/** The rows of a breakdown, the most tokens first, then the most turns. */
function breakdown(hours: readonly UsageHour[], keyOf: (hour: UsageHour) => string, nameOf: (hour: UsageHour) => string): Row[] {
	const rows = new Map<string, Row & { byAgent: Map<string, number> }>();
	for (const hour of hours) {
		const key = keyOf(hour);
		let row = rows.get(key);
		if (!row) rows.set(key, (row = { ...empty(), key, name: nameOf(hour), agents: [], byAgent: new Map() }));
		addInto(row, hour);
		const agent = hour.agentName || hour.agent;
		row.byAgent.set(agent, (row.byAgent.get(agent) ?? 0) + hour.tokens);
	}
	return [...rows.values()]
		.sort((a, b) => b.tokens - a.tokens || b.turns - a.turns)
		.map(({ byAgent, ...row }) => ({ ...row, agents: [...byAgent.keys()].sort((a, b) => byAgent.get(b)! - byAgent.get(a)!) }));
}

function buildRows(input: UsageExportInput) {
	const { range, unit, firstDay, unknownModel } = input;
	const hours = input.hours.filter((hour) => hour.at >= range.from && hour.at < range.to);
	const total = empty();
	for (const hour of hours) addInto(total, hour);
	const starts = periodStarts(range, unit, firstDay);
	const series = breakdown(
		hours,
		(hour) => String(starts[periodIndex(starts, hour.at)]),
		(hour) => {
			const start = starts[periodIndex(starts, hour.at)]!;
			return unit === 'hour' ? isoLocalHour(start) : isoLocalDay(start);
		},
	).sort((a, b) => Number(a.key) - Number(b.key));
	const currencies = [...new Set(hours.flatMap((hour) => Object.keys(hour.cost)))].sort();
	return {
		hours,
		total,
		currencies,
		models: breakdown(hours, (hour) => hour.model, (hour) => hour.model || unknownModel),
		agents: breakdown(hours, (hour) => hour.agent, (hour) => hour.agentName || hour.agent),
		series,
	};
}

const share = (row: Parts, total: Parts) => (total.tokens > 0 ? row.tokens / total.tokens : null);
const SERIES_SECTION: Record<TrendUnit, string> = { hour: 'hourly', day: 'daily', week: 'weekly', month: 'monthly' };

/** The range's usage as UTF-8 CSV (with a BOM, for Excel): a row for the sum, each model, each AI and each period. */
export function formatUsageCsv(input: UsageExportInput): string {
	const data = buildRows(input);
	const headers = ['section', 'name', 'key', 'agents', 'total_tokens', 'input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens', 'turns', ...data.currencies.map((currency) => `cost_${currency.toLowerCase()}`), 'share_percent'];
	const lines = [headers.join(',')];
	const push = (section: string, row: Row) => {
		const part = share(row, data.total);
		lines.push(
			[
				csvTextCell(section),
				csvTextCell(row.name),
				csvTextCell(row.key),
				csvTextCell(row.agents.join('; ')),
				csvNumberCell(row.tokens),
				csvNumberCell(row.input),
				csvNumberCell(row.output),
				csvNumberCell(row.cacheRead),
				csvNumberCell(row.cacheWrite),
				csvNumberCell(row.turns),
				...data.currencies.map((currency) => csvNumberCell(row.cost[currency] ?? 0, 6)),
				csvNumberCell(part === null ? null : part * 100, 2),
			].join(','),
		);
	};
	const start = isoLocalDay(input.range.from);
	const end = isoLocalDay(addDays(input.range.to, -1));
	push('summary', { ...data.total, key: start === end ? start : `${start}..${end}`, name: 'RetainNote', agents: data.agents.map((agent) => agent.name) });
	for (const row of data.models) push('model', row);
	for (const row of data.agents) push('agent', row);
	for (const row of data.series) push(SERIES_SECTION[input.unit], { ...row, key: row.name });
	return `﻿${lines.join('\r\n')}\r\n`;
}

/** The range's usage as JSON: the sums, each model and AI, each period, and each hour of the day. */
export function formatUsageJson(input: UsageExportInput): string {
	const data = buildRows(input);
	const parts = (row: Parts) => ({
		tokens: row.tokens,
		input: row.input,
		output: row.output,
		cacheRead: row.cacheRead,
		cacheWrite: row.cacheWrite,
		turns: row.turns,
		cost: Object.fromEntries(Object.entries(row.cost).map(([currency, amount]) => [currency, round(amount, 6)])),
	});
	const shared = (row: Parts) => {
		const part = share(row, data.total);
		return part === null ? null : round(part, 4);
	};
	const timeOfDay = Array.from({ length: 24 }, (_, hour) => ({ hour, ...parts(empty()) }));
	for (const hour of data.hours) {
		const bucket = timeOfDay[new Date(hour.at).getHours()]!;
		for (const key of COUNTS) bucket[key] += hour[key];
		for (const [currency, amount] of Object.entries(hour.cost)) bucket.cost[currency] = round((bucket.cost[currency] ?? 0) + amount, 6);
	}
	const payload = {
		schemaVersion: 1,
		exportedAt: new Date(input.exportedAt ?? Date.now()).toISOString(),
		timezone: input.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
		range: { from: isoLocalDay(input.range.from), to: isoLocalDay(addDays(input.range.to, -1)) },
		totals: parts(data.total),
		breakdowns: {
			models: data.models.map((row) => ({ key: row.key, name: row.name, agents: row.agents, ...parts(row), share: shared(row) })),
			agents: data.agents.map((row) => ({ key: row.key, name: row.name, ...parts(row), share: shared(row) })),
		},
		series: { unit: input.unit, points: data.series.map((row) => ({ at: row.name, agents: row.agents, ...parts(row), share: shared(row) })) },
		timeOfDay,
	};
	return `${JSON.stringify(payload, null, 2)}\n`;
}

/** The report downloaded as a file (an `<a download>` of a blob, as 导出小程序包 has it). */
export function downloadUsage(format: UsageExportFormat, input: UsageExportInput): string {
	const name = `${usageExportFileName(input.range)}.${format}`;
	const content = format === 'csv' ? formatUsageCsv(input) : formatUsageJson(input);
	const url = URL.createObjectURL(new Blob([content], { type: format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json' }));
	const link = document.createElement('a');
	link.href = url;
	link.download = name;
	document.body.append(link);
	link.click();
	link.remove();
	window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
	return name;
}
