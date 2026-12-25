// @ts-check
import { randomUUID } from 'node:crypto';

import { trimmedDiff } from './item-text.mjs';

/** @typedef {import('@blog/agent-protocol/conversation.ts').ConversationItem} ConversationItem */
/** @typedef {import('./conversation-events.ts').TranscriptEvent} TranscriptEvent */
/** @typedef {Extract<ConversationItem, { kind: 'tool' }>} ToolItem */
/** @typedef {Extract<ConversationItem, { kind: 'compaction' }>} CompactionItem */
/** @typedef {import('@agentclientprotocol/sdk/unstable').SessionUpdate} SessionUpdate */
/** @typedef {Omit<import('@agentclientprotocol/sdk').ToolCallUpdate, '_meta' | 'status'> & {
 *   status?: ToolItem['status'] | null,
 *   _meta?: { claudeCode?: { toolName?: string }, terminal_output_delta?: { data?: unknown }, terminal_exit?: { exit_code?: number | null }, retainnote?: { subagents?: ToolItem['subagents'] } } | null
 * }} ToolUpdate */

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
	/** @type {ConversationItem[]} */
	items = [];
	/** @type {Map<string, ConversationItem>} */
	#byId = new Map();

	/** @param {(event: TranscriptEvent) => void} tell */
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

	/** These items, as kept (a conversation read back): no follower told.
	 * @param {ConversationItem[]} items
	 */
	reset(items) {
		this.items = items;
		this.#byId = new Map(items.map((item) => [item.id, item]));
	}

	/** Those with these ids taken out: no follower told (the session says what went, `gone`).
	 * @param {Set<string>} ids
	 */
	remove(ids) {
		this.items = this.items.filter((item) => !ids.has(item.id));
		for (const id of ids) this.#byId.delete(id);
	}

	/** @param {ConversationItem} item */
	add(item) {
		this.thoughtEnds();
		this.items.push(item);
		this.#byId.set(item.id, item);
		this.tell({ type: 'item', item });
	}

	/** `item` put just after the one with the id `after` (followers told where), or at the end.
	 * @param {string | null | undefined} after
	 * @param {ConversationItem} item
	 */
	addAfter(after, item) {
		const at = after ? this.items.findIndex((entry) => entry.id === after) : -1;
		if (!after || at < 0 || at === this.items.length - 1) return this.add(item);
		this.thoughtEnds();
		this.items.splice(at + 1, 0, item);
		this.#byId.set(item.id, item);
		this.tell({ type: 'item', item, after });
	}

	/** `item` in place of the one with its id (`known`), or added.
	 * @param {ConversationItem} item
	 * @param {boolean} known
	 */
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
	 * @param {SessionUpdate} update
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
			case 'notice': {
				const meta = /** @type {{ passing?: unknown, retry?: unknown } | undefined} */ (update._meta?.retainnote);
				this.add({ kind: 'notice', id: randomUUID(), severity: update.severity, title: update.title, description: update.description ?? '', ...(meta?.passing ? { passing: true } : {}), ...(retryOf(meta?.retry) ?? {}) });
				return true;
			}
			// Its context compacted (what was said before made a summary): a line, the summary under it.
			case 'compaction_update': {
				const id = `compaction-${update.compactionId}`;
				const before = this.#byId.get(id);
				this.put({ kind: 'compaction', id, status: update.status ?? 'in_progress', error: update.error ?? '', summary: before?.kind === 'compaction' ? before.summary : '' }, Boolean(before));
				return true;
			}
			case 'compaction_summary_chunk': {
				const id = `compaction-${update.compactionId}`;
				const existing = this.#byId.get(id);
				/** @type {CompactionItem} */
				const before = existing?.kind === 'compaction' ? existing : { kind: 'compaction', id, status: 'in_progress', error: '', summary: '' };
				const content = update.content;
				const text = content && 'text' in content ? content.text ?? '' : '';
				this.put({ ...before, summary: before.summary + text }, Boolean(existing));
				return true;
			}
			default:
				return false;
		}
	}

	/** Its words or thinking: added to the last item if that is the same (the same message), else a new one.
	 * @param {'message' | 'thought'} kind
	 * @param {import('@agentclientprotocol/sdk/unstable').ContentChunk} update
	 */
	words(kind, update) {
		const text = update.content?.type === 'text' ? update.content.text : '';
		if (!text) return;
		const last = this.items.at(-1);
		if (last?.kind === kind && (!update.messageId || last.messageId === update.messageId)) {
			last.text += text;
			this.tell({ type: 'append', id: last.id, text });
			return;
		}
		this.add({ kind, id: randomUUID(), messageId: update.messageId ?? null, text, ...(kind === 'thought' ? { startedAt: Date.now() } : {}) });
	}

	/**
	 * The thought being written, if the last item is one, ended now (something else came after it, or its turn is
	 * over): how long it thought, said by its row (思考了 12 秒).
	 */
	thoughtEnds() {
		const last = this.items.at(-1);
		if (last?.kind !== 'thought' || !last.startedAt || last.endedAt) return;
		const ended = { ...last, endedAt: Date.now() };
		this.items[this.items.length - 1] = ended;
		this.#byId.set(ended.id, ended);
		this.tell({ type: 'item', item: ended });
	}

	/** A tool call, made or changed: its fields as they now are; what a command prints added to its output.
	 * @param {ToolUpdate} update
	 */
	tool(update) {
		const known = this.#byId.get(update.toolCallId);
		/** @type {ToolItem} */
		const item = known?.kind === 'tool' ? { ...known } : { kind: 'tool', id: update.toolCallId, title: '', toolKind: 'other', status: 'pending', content: [], locations: [], rawInput: null, output: '', exitCode: null };
		if (update.title != null) item.title = update.title;
		if (update.kind != null) item.toolKind = update.kind;
		if (update.status != null) item.status = update.status;
		if (update.content != null) item.content = update.content;
		if (update.locations != null) item.locations = update.locations;
		if (update.rawInput != null) item.rawInput = update.rawInput;
		const toolName = update._meta?.claudeCode?.toolName ?? item.title;
		if (/\bconfigure_chat_model\b|(?:^|__)configure_chat_model(?:$|\W)/u.test(toolName)) item.rawInput = null;
		if (update.rawOutput != null) item.rawOutput = update.rawOutput;
		// A change kept as the change, not the whole file twice (a long article's every edit was its text, before and after).
		if (Array.isArray(update.content)) item.content = item.content.map(trimmedDiff);
		// Codex streams what a command prints beside the update, the client having no terminal of its own.
		const printed = update._meta?.terminal_output_delta?.data;
		if (typeof printed === 'string') item.output += printed;
		const exit = update._meta?.terminal_exit;
		if (exit) item.exitCode = exit.exit_code ?? null;
		// Subagents it runs (pi-agent.mjs subagentsOf), each as it is now: shown apart, not folded in with the steps.
		const subagents = update._meta?.retainnote?.subagents;
		if (Array.isArray(subagents)) item.subagents = subagents;
		// When it began and ended: how long a command took, said beside it (as vibex says it, of the long ones only).
		item.startedAt ??= Date.now();
		if (['completed', 'failed', 'interrupted'].includes(item.status)) item.endedAt ??= Date.now();
		// Only more printed: followers told what was added (`output`), not the call whole again with all it printed so far
		// (a long command's every line was all of its output again; after Kettu's `entry.appendOutput`).
		if (known?.kind === 'tool' && typeof printed === 'string' && printed && onlyOutputGrew(known, item)) return this.grow(item, printed);
		this.put(item, Boolean(known));
	}

	/** `item` (a tool call already here) in its place, followers told only the text added to its output.
	 * @param {ToolItem} item
	 * @param {string} text
	 */
	grow(item, text) {
		const at = this.items.findIndex((entry) => entry.id === item.id);
		if (at < 0) return this.add(item);
		this.items[at] = item;
		this.#byId.set(item.id, item);
		this.tell({ type: 'output', id: item.id, text });
	}
}

/**
 * Whether `after` is `before` with only more of its output: every other field the same (the same value, or the same
 * array, not changed by the update).
 * @param {ToolItem} before
 * @param {ToolItem} after
 */
function onlyOutputGrew(before, after) {
	if (after.output.length <= before.output.length || !after.output.startsWith(before.output)) return false;
	const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
	for (const key of keys) if (key !== 'output' && /** @type {any} */ (before)[key] !== /** @type {any} */ (after)[key]) return false;
	return true;
}

/**
 * A model tried again, as pi tells it (pi-agent.mjs auto_retry_start, in _meta): which try, of how many, after how long,
 * from when; kept on the notice for the panel to count down. Nothing when it is not told so.
 * @param {unknown} told
 */
function retryOf(told) {
	const { attempt, max, delayMs, at } = /** @type {Partial<Record<'attempt' | 'max' | 'delayMs' | 'at', unknown>>} */ (told ?? {});
	if (typeof attempt !== 'number' || typeof max !== 'number' || typeof delayMs !== 'number' || typeof at !== 'number' || ![attempt, max, delayMs, at].every(Number.isFinite)) return null;
	return { retry: { attempt, max, delayMs, at } };
}
