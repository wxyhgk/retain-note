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
	 * in `_meta.studio`), noted; an agent that says nothing has nothing noted.
	 */
	turnUsed(done) {
		const usage = done?.usage;
		const said = done?._meta?.studio ?? {};
		if (!usage || typeof usage !== 'object') return;
		const count = (value) => (Number.isFinite(value) && value >= 0 ? value : 0);
		this.note({
			...(typeof said.model === 'string' ? { model: said.model } : this.#modelSaid ? { model: this.#modelSaid } : {}),
			input: count(usage.inputTokens),
			output: count(usage.outputTokens),
			cacheRead: count(usage.cachedReadTokens),
			cacheWrite: count(usage.cachedWriteTokens),
			...(Number.isFinite(said.cost?.amount) ? { cost: said.cost.amount, currency: said.cost.currency || 'USD' } : {}),
			turn: true,
		});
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
