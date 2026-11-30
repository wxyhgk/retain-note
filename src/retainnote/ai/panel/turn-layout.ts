import type { ConversationItem, TurnRecord } from '@blog/agent-protocol/conversation.ts';

import { exitedOnly } from './tool-words.ts';

/**
 * How a conversation is laid out in rows (Transcript.tsx): what is said as it is, each stretch of work (the items
 * between what is said) one row; over each finished turn's work, a row saying how it went, how long it took and how
 * many steps, which folds the turn to its answer (its work and what it said between the steps; after Open Vetta's
 * AgentMessageFold and codeg's CompletedTurnContent, both Apache-2.0: THIRD_PARTY_NOTICES.md); where the AI or its
 * model changed from the turn before, a line saying so. A turn done is folded till it is opened; one stopped or failed
 * is open till it is folded (what was cut off is what one wants to see). After DeepSeek Harness's conversation-nodes
 * README (MIT): a turn going on is not folded, nor one the author said something in between in after its work began;
 * a turn with no work has no such row.
 */

/** Items that are work toward an answer (thinking, tools, the plan): a stretch of them is one row, opened where it is. */
export const WORK_KINDS = new Set(['thought', 'tool', 'plan']);

type UserItem = Extract<ConversationItem, { kind: 'user' }>;
type Attachment = Extract<ConversationItem, { kind: 'attachment' }>;

/**
 * The row over a finished turn's work: what began it, its record, whether it can be folded, whether it is open; how
 * many steps it took (tool calls), how many of them failed.
 */
export type TurnHead = { id: string; turn: TurnRecord; foldable: boolean; open: boolean; steps: number; failed: number };
/** A line where the AI or its model changed: before what was said with the new one. */
export type SwitchLine = { id: string; agent: string; model: string };

type ItemRow = { item: ConversationItem; attachments?: Attachment[] };
/**
 * A stretch of work: its steps shown as they are (a turn kept, going on or opened), or `loose`, folded into a line of
 * its own (said before turns were kept, 2026-11-25: no turn to fold it with).
 */
export type WorkRow = { work: ConversationItem[]; loose?: true };
export type Row = WorkRow | ItemRow | { head: TurnHead } | { switched: SwitchLine };

export const rowKey = (row: Row): string => ('work' in row ? row.work[0]!.id : 'item' in row ? row.item.id : 'head' in row ? `head:${row.head.id}` : `switched:${row.switched.id}`);

/** Whether an item is of a turn's work: its steps, and subagents at work (each a row of its own). */
const isWork = (item: ConversationItem) => WORK_KINDS.has(item.kind);

/** What begins a turn: what the author said, not in between (插话). */
const begins = (item: ConversationItem): item is UserItem => item.kind === 'user' && !item.steer;

/**
 * The steps of these items that failed: tool calls that did, not one that ran and only exited other than 0, nor one the
 * author would not allow (its leave asked, answered no).
 */
function failedSteps(own: ConversationItem[]): number {
	const refused = new Set(own.flatMap((entry) => (entry.kind === 'permission' && entry.toolCallId && entry.options.find((option) => option.optionId === entry.chosen)?.kind.startsWith('reject') ? [entry.toolCallId] : [])));
	return own.filter((item) => item.kind === 'tool' && item.status === 'failed' && !exitedOnly(item) && !refused.has(item.id)).length;
}

/**
 * The rows: `open(id, otherwise)` says whether the finished turn begun by `id` shows its work, as the author left it,
 * `otherwise` when they have not (done: folded; stopped or failed: open). Folded, a turn shows what it began with and
 * its answer: its work, what it said between the steps and the leave it asked for them are not laid out.
 */
export function laidOut(items: ConversationItem[], open: (id: string, otherwise: boolean) => boolean = (_, otherwise) => otherwise): Row[] {
	const rows: Row[] = [];
	// Where the next turn begins, after each item (one pass from the end: a long conversation laid out at each step).
	const nextBegun = new Array<number>(items.length);
	for (let at = items.length - 1, next = items.length; at >= 0; at -= 1) {
		nextBegun[at] = next;
		if (begins(items[at]!)) next = at;
	}
	let before: TurnRecord | null = null;
	/** Whether the turn's work is shown, and to where in it what is not work is hidden with it (folded). */
	let shown = true;
	let hiddenTo = -1;
	/** Whether the turn the stretches are of is kept (said since 2026-11-25): its stretches shown as they are. */
	let kept = false;
	for (let at = 0; at < items.length; at += 1) {
		const item = items[at]!;
		if (begins(item)) {
			const turn = item.turn;
			// Another AI, or another model of it, than the turn before.
			if (turn?.agent && before?.agent && (turn.agent.id !== before.agent.id || (turn.model?.value ?? '') !== (before.model?.value ?? ''))) {
				rows.push({ switched: { id: item.id, agent: turn.agent.name, model: turn.model?.name ?? '' } });
			}
			if (turn) before = turn;
			rows.push({ item });
			shown = true;
			hiddenTo = -1;
			kept = Boolean(turn);
			if (!turn?.endedAt) continue;
			// Its items, to the next thing the author says to begin another.
			const own = items.slice(at + 1, nextBegun[at]);
			const first = own.findIndex(isWork);
			if (first < 0) continue;
			// Something said in between after its work began: its stretches shown as they are, not folded at once.
			const between = own.slice(first).some((entry) => entry.kind === 'user' && entry.steer);
			const foldable = !between;
			const isOpen = !foldable || open(item.id, turn.ended === 'stopped' || turn.ended === 'failed');
			rows.push({ head: { id: item.id, turn, foldable, open: isOpen, steps: own.filter((entry) => entry.kind === 'tool').length, failed: failedSteps(own) } });
			shown = isOpen;
			// Folded: what it said before its last step (between the steps) with them; its answer after them stays.
			hiddenTo = shown ? -1 : at + 1 + own.findLastIndex(isWork);
			continue;
		}
		// Folded: its steps (not subagents: what they found is what was waited for), the leave it asked for them
		// (answered), what it said before its last step.
		if (!shown && ((isWork(item) && !(item.kind === 'tool' && item.subagents)) || (item.kind === 'permission' && Boolean(item.chosen)) || (item.kind === 'message' && at < hiddenTo))) continue;
		const last = rows.at(-1);
		// Subagents at work: in the conversation, not folded in with the steps.
		if (!isWork(item) || (item.kind === 'tool' && item.subagents)) rows.push({ item });
		else if (last && 'work' in last) last.work.push(item);
		else rows.push(kept ? { work: [item] } : { work: [item], loose: true });
	}
	return placeAttachments(rows);
}

/** Keep live output visible. Once a turn ends, put its files beneath its last answer, when it has one. */
function placeAttachments(rows: Row[]): Row[] {
	let turn: UserItem | undefined;
	let answer: ItemRow | undefined;
	let files: Attachment[] = [];
	const moved = new Set<Attachment>();
	function finish(historical: boolean): void {
		if (answer && files.length && (historical || turn?.turn?.endedAt || !turn?.turn)) {
			answer.attachments = files;
			for (const file of files) moved.add(file);
		}
		answer = undefined;
		files = [];
	}
	for (const row of rows) {
		if (!('item' in row)) continue;
		const { item } = row;
		if (begins(item)) {
			finish(true);
			turn = item;
		} else if (turn && item.kind === 'message') answer = row;
		else if (turn && item.kind === 'attachment') files.push(item);
	}
	finish(false);
	return moved.size ? rows.filter((row) => !('item' in row && row.item.kind === 'attachment' && moved.has(row.item))) : rows;
}

/** The turn an item is of: what began it (its id), or null (said before any turn). */
export function turnOf(items: ConversationItem[], id: string): string | null {
	const at = items.findIndex((item) => item.id === id);
	if (at < 0) return null;
	return items.slice(0, at + 1).findLast(begins)?.id ?? null;
}

/**
 * The finished turns, by the answer that ends each (its last answer): their records, to say under it who answered, how
 * long it took, what it used; `worked`, whether the turn did more than answer (steps). Turns not kept (conversations of
 * before 2026-11-25), or going on: none.
 */
export function turnsEnded(items: ConversationItem[]): Map<string, { turn: TurnRecord; worked: boolean }> {
	const ended = new Map<string, { turn: TurnRecord; worked: boolean }>();
	let turn: TurnRecord | null = null;
	let answer: string | null = null;
	let worked = false;
	const close = () => {
		if (turn?.endedAt && answer) ended.set(answer, { turn, worked });
	};
	for (const item of items) {
		if (begins(item)) {
			close();
			turn = item.turn ?? null;
			answer = null;
			worked = false;
		} else if (item.kind === 'message') answer = item.id;
		else if (isWork(item)) worked = true;
	}
	close();
	return ended;
}
