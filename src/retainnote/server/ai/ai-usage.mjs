import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { t } from '@blog/i18n/index.mjs';

/**
 * What the AI panel's conversations used (设置 › AI › 用量), across them all: each time an agent says what a turn took
 * (its tokens, ACP's `usage` of a prompt's answer; pi's, its messages' own) or what the conversation has cost so far
 * (`usage_update`'s `cost`, kept here as what it grew by), a line of JSON in the RetainNote's cache (out of git). Only what
 * an agent says: nothing is guessed for one that says nothing (Codex says no cost; an agent of the author's may say
 * nothing at all).
 *
 * Read whole when asked: a line is about 250 bytes, a few hundred turns a week a few MB a year.
 */

/** The ranges asked for, in local days with today the last (`all`: since the first line). */
const RANGES = { '7d': 7, '30d': 30, '90d': 90, all: null };
const COUNTS = ['input', 'output', 'cacheRead', 'cacheWrite'];

/**
 * @typedef {{ conversation: string, agent: string, agentName?: string, model?: string, input?: number, output?: number, cacheRead?: number, cacheWrite?: number, cost?: number, currency?: string, turn?: boolean }} UsageEntry
 * @typedef {{ turns: number, conversations: number, input: number, output: number, cacheRead: number, cacheWrite: number, tokens: number, cost: Record<string, number> }} UsageTotal
 */

export class AiUsage {
	#writing = Promise.resolve();

	/**
	 * @param {string} file where the lines are kept (`.retainnote-cache/ai-usage.jsonl` of the project)
	 * @param {{ now?: () => Date }} [options]
	 */
	constructor(file, { now = () => new Date() } = {}) {
		this.file = file;
		this.now = now;
	}

	/** Notes one, now; what is not a count is left out (not written as 0). Never throws: a line lost is no turn lost. */
	record(entry) {
		const line = { at: this.now().toISOString(), conversation: String(entry.conversation ?? ''), agent: String(entry.agent ?? ''), ...(entry.agentName ? { agentName: String(entry.agentName) } : {}), ...(entry.model ? { model: String(entry.model) } : {}) };
		for (const key of COUNTS) if (Number.isFinite(entry[key]) && entry[key] >= 0) line[key] = entry[key];
		if (Number.isFinite(entry.cost) && entry.cost > 0) Object.assign(line, { cost: entry.cost, currency: String(entry.currency || 'USD') });
		if (entry.turn) line.turn = true;
		this.#writing = this.#writing
			.then(async () => {
				await mkdir(dirname(this.file), { recursive: true });
				await appendFile(this.file, `${JSON.stringify(line)}\n`);
			})
			.catch(() => {});
	}

	/** Resolves once what was noted is written. */
	settled() {
		return this.#writing;
	}

	/**
	 * What was used in the last 7, 30 or 90 days, or ever (`all`): the sums, those of the range before (null for `all`), per
	 * model and per AI (the most tokens first), and the turns by day of the week (Monday first) and hour, in the server's
	 * time (the author's: the RetainNote runs on their Mac). The days are whole local days, today the last (since
	 * 2026-12-07: before, the 7 × 24 hours up to now), so that the sums are those of the trend's bars (UsageSettings.tsx),
	 * which are days.
	 * @param {string} range
	 * @param {{folders: {id: string, name: string, parent: string | null}[], chats: Record<string, {folder?: string | null}>}} [library]
	 */
	async query(range, library) {
		if (!Object.hasOwn(RANGES, range)) throw Object.assign(new Error(t('用量的范围只能是 7d、30d、90d 或 all')), { statusCode: 400 });
		await this.#writing;
		const days = RANGES[range];
		const now = this.now();
		const to = now.getTime();
		const from = days === null ? -Infinity : new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1 - days).getTime();
		const before = days === null ? null : new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1 - 2 * days).getTime();
		const total = empty();
		const previous = before === null ? null : empty();
		const models = new Map();
		const agents = new Map();
		// Kettu usage/model.ts projectRows, grouped by current conversation folder
		// here. Read one snapshot for the range, never duplicate a child in its parent.
		const folders = new Map();
		const byId = new Map(library?.folders.map(folder => [folder.id, folder]));
		function folderName(id) {
			const path = [];
			const seen = new Set();
			for (let folder = byId.get(id); folder && !seen.has(folder.id); folder = byId.get(folder.parent)) {
				seen.add(folder.id);
				path.unshift(folder.name);
			}
			return path.join(' / ') || t('未分类');
		}
		const hours = Array.from({ length: 7 }, () => new Array(24).fill(0));
		for (const line of await this.#lines()) {
			const at = Date.parse(line.at);
			if (!Number.isFinite(at) || at > to) continue;
			if (at < from) {
				if (previous && at >= before) add(previous, line);
				continue;
			}
			add(total, line);
			const agentName = line.agentName || line.agent || '?';
			add(group(models, `${line.agent}\n${line.model ?? ''}`, { name: line.model || t('（没说模型）'), agent: agentName }), line);
			add(group(agents, line.agent, { name: agentName }), line);
			const placement = library?.chats[line.conversation]?.folder;
			const folder = byId.has(placement) ? placement : null;
			if (!folders.has(folder)) folders.set(folder, empty({ id: folder, name: folderName(folder) }));
			add(folders.get(folder), line);
			if (line.turn) {
				const when = new Date(at);
				hours[(when.getDay() + 6) % 7][when.getHours()] += 1;
			}
		}
		const listed = (groups) => [...groups.values()].map(finish).sort((a, b) => b.tokens - a.tokens || b.turns - a.turns);
		return { range, from: Number.isFinite(from) ? new Date(from).toISOString() : null, to: new Date(to).toISOString(), total: finish(total), previous: previous && finish(previous), models: listed(models), agents: listed(agents), folders: listed(folders), hours };
	}

	/**
	 * Everything ever used, by the hour (the server's local hour: the browser on the same Mac sums its days from them),
	 * AI and model: what the trend, the year's days and the hours of the day are drawn from (UsageSettings.tsx), whatever
	 * the range, so asked once. A few hundred hours a month of a few AIs: far less than the lines.
	 * @returns {Promise<{ now: string, hours: Array<{ at: number, agent: string, agentName: string, model: string } & Omit<UsageTotal, 'conversations'>> }>}
	 */
	async series() {
		await this.#writing;
		const to = this.now().getTime();
		const hours = new Map();
		for (const line of await this.#lines()) {
			const at = Date.parse(line.at);
			if (!Number.isFinite(at) || at > to) continue;
			// The local hour's start, from the minutes past it (not setMinutes(0): an hour the clocks repeat would land on
			// the first of the two).
			const when = new Date(at);
			const hour = at - (when.getMinutes() * 60_000 + when.getSeconds() * 1000 + when.getMilliseconds());
			const agent = String(line.agent ?? '');
			const model = String(line.model ?? '');
			const sum = group(hours, `${hour}\n${agent}\n${model}`, { at: hour, agent, agentName: String(line.agentName || agent || '?'), model });
			add(sum, line);
		}
		const listed = [...hours.values()].map(finish).map(({ conversations, ...hour }) => hour).sort((a, b) => a.at - b.at);
		return { now: new Date(to).toISOString(), hours: listed };
	}

	async #lines() {
		let text = '';
		try {
			text = await readFile(this.file, 'utf8');
		} catch {
			return [];
		}
		const lines = [];
		for (const row of text.split('\n')) {
			if (!row.trim()) continue;
			try {
				const line = JSON.parse(row);
				if (line && typeof line === 'object' && typeof line.at === 'string') lines.push(line);
			} catch {
				// A line cut off (the RetainNote stopped as it wrote): passed over.
			}
		}
		return lines;
	}
}

/** @returns {UsageTotal & { ids: Set<string> }} */
function empty(extra = {}) {
	return { ...extra, turns: 0, conversations: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, tokens: 0, cost: {}, ids: new Set() };
}

function group(groups, key, extra) {
	if (!groups.has(key)) groups.set(key, empty(extra));
	return groups.get(key);
}

function add(sum, line) {
	if (line.turn) sum.turns += 1;
	if (line.conversation) sum.ids.add(line.conversation);
	for (const key of COUNTS) {
		const count = Number(line[key]);
		if (Number.isFinite(count) && count > 0) {
			sum[key] += count;
			sum.tokens += count;
		}
	}
	const cost = Number(line.cost);
	if (Number.isFinite(cost) && cost > 0) {
		const currency = String(line.currency || 'USD');
		sum.cost[currency] = (sum.cost[currency] ?? 0) + cost;
	}
}

function finish({ ids, ...sum }) {
	const cost = Object.fromEntries(Object.entries(sum.cost).map(([currency, amount]) => [currency, Math.round(amount * 1e6) / 1e6]));
	return { ...sum, conversations: ids.size, cost };
}
