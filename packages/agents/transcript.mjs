import { randomUUID } from 'node:crypto';

import { trimmedDiff } from './item-text.mjs';

/**
 * A conversation's transcript (AgentSession, agent-session.mjs, has one): its items in order, found by id, and what
 * its agent says over ACP made into items — its words and its thinking (a message's chunks added to it), each tool it
 * calls as it goes, its plan, a notice, its context compacted. Each change told by `tell` as a follower of the
 * conversation is sent it (`item`, `append`; @blog/agent-protocol/conversation.ts `ConversationEvent`).
 *
 * What the items are: @blog/agent-protocol's `ConversationItem`. What is not an item (its title, its model and modes,
 * what it used) is the session's.
 */
export class Transcript {
	/** @type {Array<Record<string, any>>} */
	items = [];
	/** @type {Map<string, Record<string, any>>} */
	#byId = new Map();

	/** @param {(event: Record<string, any>) => void} tell */
	constructor(tell) {
		this.tell = tell;
	}

	/** @param {string} id */
	get(id) {
		return this.#byId.get(id);
	}

	/** @param {string} id */
	has(id) {
		return this.#byId.has(id);
	}

	/** These items, as kept (a conversation read back): no follower told. */
	reset(items) {
		this.items = items;
		this.#byId = new Map(items.map((item) => [item.id, item]));
	}

	/** Those with these ids taken out: no follower told (the session says what went, `gone`). */
	remove(ids) {
		this.items = this.items.filter((item) => !ids.has(item.id));
		for (const id of ids) this.#byId.delete(id);
	}

	add(item) {
		this.items.push(item);
		this.#byId.set(item.id, item);
		this.tell({ type: 'item', item });
	}

	/** `item` put just after the one with the id `after` (followers told where), or at the end. */
	addAfter(after, item) {
		const at = after ? this.items.findIndex((entry) => entry.id === after) : -1;
		if (at < 0 || at === this.items.length - 1) return this.add(item);
		this.items.splice(at + 1, 0, item);
		this.#byId.set(item.id, item);
		this.tell({ type: 'item', item, after });
	}

	/** `item` in place of the one with its id (`known`), or added. */
	put(item, known) {
		const at = known ? this.items.findIndex((entry) => entry.id === item.id) : -1;
		if (at < 0) return this.add(item);
		this.items[at] = item;
		this.#byId.set(item.id, item);
		this.tell({ type: 'item', item });
	}

	/**
	 * An ACP `session/update` that is of the transcript, made into items: true; one that is not (its title, its options,
	 * what it used; a picture, which the session keeps first): false, left to the session.
	 */
	update(update) {
		switch (update.sessionUpdate) {
			case 'agent_message_chunk':
				if (update.content?.type === 'image') return false;
				this.words('message', update);
				return true;
			case 'agent_thought_chunk':
				this.words('thought', update);
				return true;
			case 'tool_call':
			case 'tool_call_update':
				this.tool(update);
				return true;
			case 'plan':
				this.put({ kind: 'plan', id: 'plan', entries: update.entries ?? [] }, true);
				return true;
			case 'notice':
				this.add({ kind: 'notice', id: randomUUID(), severity: update.severity, title: update.title, description: update.description ?? '', ...(update._meta?.studio?.passing ? { passing: true } : {}), ...(retryOf(update._meta?.studio?.retry) ?? {}) });
				return true;
			// Its context compacted (what was said before made a summary): a line, the summary under it.
			case 'compaction_update': {
				const id = `compaction-${update.compactionId}`;
				const before = this.#byId.get(id);
				this.put({ kind: 'compaction', id, status: update.status ?? 'in_progress', error: update.error ?? '', summary: before?.summary ?? '' }, Boolean(before));
				return true;
			}
			case 'compaction_summary_chunk': {
				const id = `compaction-${update.compactionId}`;
				const before = this.#byId.get(id) ?? { kind: 'compaction', id, status: 'in_progress', error: '', summary: '' };
				this.put({ ...before, summary: before.summary + (update.content?.text ?? '') }, this.#byId.has(id));
				return true;
			}
			default:
				return false;
		}
	}

	/** Its words or thinking: added to the last item if that is the same (the same message), else a new one. */
	words(kind, update) {
		const text = update.content?.type === 'text' ? update.content.text : '';
		if (!text) return;
		const last = this.items.at(-1);
		if (last?.kind === kind && (!update.messageId || last.messageId === update.messageId)) {
			last.text += text;
			this.tell({ type: 'append', id: last.id, text });
			return;
		}
		this.add({ kind, id: randomUUID(), messageId: update.messageId ?? null, text });
	}

	/** A tool call, made or changed: its fields as they now are; what a command prints added to its output. */
	tool(update) {
		const known = this.#byId.get(update.toolCallId);
		const item = known ? { ...known } : { kind: 'tool', id: update.toolCallId, title: '', toolKind: 'other', status: 'pending', content: [], locations: [], rawInput: null, output: '', exitCode: null };
		for (const [field, key] of [['title', 'title'], ['toolKind', 'kind'], ['status', 'status'], ['content', 'content'], ['locations', 'locations'], ['rawInput', 'rawInput'], ['rawOutput', 'rawOutput']]) {
			if (update[key] !== undefined && update[key] !== null) item[field] = update[key];
		}
		// A change kept as the change, not the whole file twice (a long article's every edit was its text, before and after).
		if (Array.isArray(update.content)) item.content = item.content.map(trimmedDiff);
		// Codex streams what a command prints beside the update, the client having no terminal of its own.
		const printed = update._meta?.terminal_output_delta?.data;
		if (typeof printed === 'string') item.output += printed;
		const exit = update._meta?.terminal_exit;
		if (exit) item.exitCode = exit.exit_code ?? null;
		// Subagents it runs (pi-agent.mjs subagentsOf), each as it is now: shown apart, not folded in with the steps.
		const subagents = update._meta?.studio?.subagents;
		if (Array.isArray(subagents)) item.subagents = subagents;
		// When it began and ended: how long a command took, said beside it (as vibex says it, of the long ones only).
		item.startedAt ??= Date.now();
		if (['completed', 'failed', 'interrupted'].includes(item.status)) item.endedAt ??= Date.now();
		this.put(item, Boolean(known));
	}
}

/**
 * A model tried again, as pi tells it (pi-agent.mjs auto_retry_start, in _meta): which try, of how many, after how long,
 * from when; kept on the notice for the panel to count down. Nothing when it is not told so.
 */
function retryOf(told) {
	const { attempt, max, delayMs, at } = told ?? {};
	if (![attempt, max, delayMs, at].every((value) => Number.isFinite(value))) return null;
	return { retry: { attempt, max, delayMs, at } };
}
