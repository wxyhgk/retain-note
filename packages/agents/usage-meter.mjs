/**
 * What a conversation's turns used, as its agent says it (AgentSession, agent-session.mjs, has one): each turn's tokens
 * when it ends (ACP's `usage`), and what the conversation's cost grew by as the agent says the whole of it (Claude
 * Code's `usage_update`). Each is handed to `note` (the session adds whose it is and notes it in the host's usage log);
 * what an agent does not say is not made up.
 */
export class UsageMeter {
	/** What its agent last said the conversation has cost (in this adapter: a new one starts again from nothing). */
	#costSaid = null;
	/**
	 * The model its agent last said it used (Claude Code, with what the conversation cost: `_meta['_claude/model']`), for
	 * the turn's tokens said just after, so that both are one model's.
	 */
	#modelSaid = null;

	/** @param {(entry: { model?: string, input?: number, output?: number, cacheRead?: number, cacheWrite?: number, cost?: number, currency?: string, turn?: boolean }) => void} note */
	constructor(note) {
		this.note = note;
	}

	/** A new adapter: what it says the conversation cost is counted from nothing. */
	restart() {
		this.#costSaid = null;
		this.#modelSaid = null;
	}

	/**
	 * What a turn used, as its agent says it with its answer (ACP's `usage`; pi's in this process also its cost and model,
	 * in `_meta.retainnote`), noted and returned; an agent that says nothing has nothing noted (null).
	 */
	turnUsed(done) {
		const usage = done?.usage;
		const said = done?._meta?.retainnote ?? {};
		if (!usage || typeof usage !== 'object') return null;
		const count = (value) => (Number.isFinite(value) && value >= 0 ? value : 0);
		const entry = {
			...(typeof said.model === 'string' ? { model: said.model } : this.#modelSaid ? { model: this.#modelSaid } : {}),
			input: count(usage.inputTokens),
			output: count(usage.outputTokens),
			cacheRead: count(usage.cachedReadTokens),
			cacheWrite: count(usage.cachedWriteTokens),
			...(Number.isFinite(said.cost?.amount) ? { cost: said.cost.amount, currency: said.cost.currency || 'USD' } : {}),
			turn: true,
		};
		this.note(entry);
		// Preserve the distinction between a reported zero and an omitted metric.
		return { ...entry, cacheReported: said.cacheReported !== false && Number.isFinite(usage.cachedReadTokens) && usage.cachedReadTokens >= 0 && Number.isFinite(usage.inputTokens) && usage.inputTokens >= 0 };
	}

	/**
	 * What the conversation has cost so far, as its agent says it (Claude Code: the whole of it, each turn): what it grew
	 * by noted. Less than before is an agent started again, counting from nothing.
	 */
	costGrew(update) {
		const cost = update.cost;
		if (!cost || !Number.isFinite(cost.amount)) return;
		const before = this.#costSaid;
		this.#costSaid = cost;
		const grown = before && before.currency === cost.currency && cost.amount >= before.amount ? cost.amount - before.amount : cost.amount;
		const model = update._meta?.['_claude/model'];
		if (typeof model === 'string' && model) this.#modelSaid = model;
		if (grown > 0) this.note({ ...(typeof model === 'string' ? { model } : {}), cost: grown, currency: cost.currency || 'USD' });
	}
}

/**
 * What a turn used, kept with it (the `turn` of what the author said: @blog/agent-protocol/conversation.ts TurnUsage):
 * `before`, what it used already (a turn gone on with: 重试, 继续, adds to it); `entry`, what its agent said with its
 * answer (UsageMeter.turnUsed); `spent`, what the conversation's cost grew by meanwhile (Claude Code says its cost
 * apart, the whole of it). Null when nothing is known: what an agent does not say is not made up.
 * @param {import('@blog/agent-protocol/conversation.ts').TurnUsage | undefined | null} before
 * @param {{ model?: string, input?: number, output?: number, cacheRead?: number, cacheWrite?: number, cacheReported?: boolean, cost?: number, currency?: string } | null} entry
 * @param {{ cost: number, currency: string } | null} [spent]
 * @returns {import('@blog/agent-protocol/conversation.ts').TurnUsage | null}
 */
export function addTurnUsage(before, entry, spent = null) {
	const cost = entry && Number.isFinite(entry.cost) ? { amount: entry.cost, currency: entry.currency || 'USD' } : spent && spent.cost > 0 ? { amount: spent.cost, currency: spent.currency || 'USD' } : null;
	if (!entry && !cost) return before ?? null;
	const sum = (key) => (before?.[key] ?? 0) + (entry?.[key] ?? 0);
	const costs = [before?.cost, cost].filter(Boolean);
	// Costs of one currency added; of two (never so far), the latest kept.
	const total = costs.length === 2 && costs[0].currency === costs[1].currency ? { amount: costs[0].amount + costs[1].amount, currency: costs[1].currency } : (costs.at(-1) ?? null);
	const model = entry?.model || before?.model;
	return {
		input: sum('input'),
		output: sum('output'),
		cacheRead: sum('cacheRead'),
		cacheWrite: sum('cacheWrite'),
		...(entry?.cacheReported !== undefined || before?.cacheReported !== undefined
			? { cacheReported: (!before?.tokens || before.cacheReported === true) && (!entry || entry.cacheReported === true) }
			: {}),
		...(model ? { model } : {}),
		...(total ? { cost: total } : {}),
		// Whether its agent said its tokens (Claude Code may say only what it cost).
		...((before?.tokens || entry) ? { tokens: true } : {}),
	};
}
