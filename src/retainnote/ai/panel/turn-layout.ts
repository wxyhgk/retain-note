import type { ConversationItem, TurnRecord } from '@blog/agent-protocol/conversation.ts';

/**
 * How a conversation is laid out in rows (Transcript.tsx): what is said as it is, each stretch of work (the items
 * between what is said) one row; over each finished turn's work, a row saying how it went and how long it took, which
 * folds all of that turn's work at once (its answers stay); where the AI or its model changed from the turn before, a
 * line saying so. The whole-turn rules after DeepSeek Harness's conversation-nodes README (MIT; THIRD_PARTY_NOTICES.md):
 * a turn going on, stopped or failed is not folded; nor one the author said something in between in after its work
 * began; a turn with no work has no such row.
 */

/** Items that are work toward an answer (thinking, tools, the plan): a stretch of them is one row, opened where it is. */
export const WORK_KINDS = new Set(['thought', 'tool', 'plan']);

type UserItem = Extract<ConversationItem, { kind: 'user' }>;
type Attachment = Extract<ConversationItem, { kind: 'attachment' }>;

/** The row over a finished turn's work: what began it, its record, whether it can be folded, whether it is open. */
export type TurnHead = { id: string; turn: TurnRecord; foldable: boolean; open: boolean };
/** A line where the AI or its model changed: before what was said with the new one. */
export type SwitchLine = { id: string; agent: string; model: string };

type ItemRow = { item: ConversationItem; attachments?: Attachment[] };
export type Row = { work: ConversationItem[] } | ItemRow | { head: TurnHead } | { switched: SwitchLine };

export const rowKey = (row: Row): string => ('work' in row ? row.work[0]!.id : 'item' in row ? row.item.id : 'head' in row ? `head:${row.head.id}` : `switched:${row.switched.id}`);

/** Whether an item is of a turn's work: its steps, and subagents at work (each a row of its own). */
const isWork = (item: ConversationItem) => WORK_KINDS.has(item.kind);

/** What begins a turn: what the author said, not in between (插话). */
const begins = (item: ConversationItem): item is UserItem => item.kind === 'user' && !item.steer;

/**
 * The rows: `open(id, latest)` says whether the finished turn begun by `id` shows its work (`latest`: it is the
 * conversation's last turn, shown open till something more is said, unless the author folded it).
 */
export function laidOut(items: ConversationItem[], open: (id: string, latest: boolean) => boolean = () => true): Row[] {
	const rows: Row[] = [];
	const lastBegun = items.findLast(begins);
	// Where the next turn begins, after each item (one pass from the end: a long conversation laid out at each step).
	const nextBegun = new Array<number>(items.length);
	for (let at = items.length - 1, next = items.length; at >= 0; at -= 1) {
		nextBegun[at] = next;
		if (begins(items[at]!)) next = at;
	}
	let before: TurnRecord | null = null;
	let shown = true;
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
			if (!turn?.endedAt) continue;
			// Its items, to the next thing the author says to begin another.
			const own = items.slice(at + 1, nextBegun[at]);
			const first = own.findIndex(isWork);
			if (first < 0) continue;
			// Something said in between after its work began: its stretches folded one by one, not all at once.
			const between = own.slice(first).some((entry) => entry.kind === 'user' && entry.steer);
			const foldable = turn.ended === 'done' && !between;
			const isOpen = !foldable || open(item.id, item === lastBegun);
			rows.push({ head: { id: item.id, turn, foldable, open: isOpen } });
			shown = isOpen;
			continue;
		}
		if (isWork(item) && !shown) continue;
		const last = rows.at(-1);
		// Subagents at work: in the conversation, not folded in with the steps.
		if (!isWork(item) || (item.kind === 'tool' && item.subagents)) rows.push({ item });
		else if (last && 'work' in last) last.work.push(item);
		else rows.push({ work: [item] });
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
