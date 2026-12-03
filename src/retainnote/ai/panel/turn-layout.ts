import type { ConversationItem, TurnRecord } from '@blog/agent-protocol/conversation.ts';

/**
 * How a conversation is laid out in rows (Transcript.tsx): what is said as it is; a turn's work (its thoughts, tool
 * calls, plan, the words it said between them, what it asked) one row, a reply, as codeg draws one (its
 * CompletedTurnContent and message-list-view, Apache-2.0; THIRD_PARTY_NOTICES.md): a capsule saying what it did
 * (执行过程 12 步 · 1 次失败 · 1 分钟 4 秒) over a timeline of its steps; its answer, the words after its last step, under
 * it. The turn going on shows its steps; done, or stopped, it is folded to the capsule and the answer (or what it
 * ended with: 已停止, the files it changed), each opened again by its capsule (Transcript.tsx says which is open). A
 * turn stopped on a step folds too (the author's call, 2026-12-01: codeg would not, only its capsule being left).
 * Where the AI or its model changed from the turn before, a line saying so.
 */

/** Items that are work toward an answer (thinking, tools, the plan). */
export const WORK_KINDS = new Set(['thought', 'tool', 'plan']);
/** Items drawn on a reply's timeline: its work, the words between its steps, what it asked, what was said of it. */
const RAIL_KINDS = new Set(['message', 'thought', 'tool', 'plan', 'permission', 'question', 'notice', 'compaction']);

type UserItem = Extract<ConversationItem, { kind: 'user' }>;
type Attachment = Extract<ConversationItem, { kind: 'attachment' }>;

/**
 * The capsule over a turn's steps: what began it, its record (none for a turn of before 2026-11-25), whether it is
 * going on, whether it can be folded and is open; `stretches`, the items of each stretch of its timeline (one, unless
 * something was said in between): what the capsule counts is the whole turn's, not only the stretch it heads.
 */
export type ReplyHead = { id: string; turn: TurnRecord | null; live: boolean; foldable: boolean; open: boolean; stretches: ConversationItem[][] };
/**
 * A reply's steps (its timeline): under a capsule, or, after something said in between, going on from the one above.
 * `live`: its turn goes on (the latest turn, not ended); `tail`: the turn's last stretch, the one being written while it
 * goes on (what comes next joins it). A stretch something was said after is over, whatever its turn does: nothing in it
 * is 正在, no ring turns at its end (2026-12-03: 「正在思考」 and a turning ring left above an interjection).
 */
export type Reply = { key: string; head: ReplyHead | null; items: ConversationItem[]; live: boolean; tail: boolean };
/** A line where the AI or its model changed: before what was said with the new one. */
export type SwitchLine = { id: string; agent: string; model: string };

type Changed = Extract<ConversationItem, { kind: 'changes' }>;
/** An item's row; an answer's, with the files the turn made (`attachments`) and what it changed (`changes`) under it. */
type ItemRow = { item: ConversationItem; attachments?: Attachment[]; changes?: Changed };
/** The 子 AI given work in a turn (TeamCard.tsx): at the end of the turn begun by `id`. */
export type TeamLine = { id: string };
export type Row = ItemRow | { reply: Reply } | { switched: SwitchLine } | { team: TeamLine };

export const rowKey = (row: Row): string => ('reply' in row ? `reply:${row.reply.key}` : 'item' in row ? row.item.id : 'team' in row ? `team:${row.team.id}` : `switched:${row.switched.id}`);
const NO_TEAMS: ReadonlySet<string> = new Set();

/** Whether an item is of a turn's work. */
const isWork = (item: ConversationItem) => WORK_KINDS.has(item.kind);

/** What begins a turn: what the author said, not in between (插话). */
const begins = (item: ConversationItem): item is UserItem => item.kind === 'user' && !item.steer;

/**
 * The rows: `open(id, otherwise, live)` says whether the turn begun by `id` shows its steps, as the author left it,
 * `otherwise` when they have not (the latest turn open, those before folded: codeg's rounds); `live`, it goes on still.
 */
export function laidOut(items: ConversationItem[], open: (id: string, otherwise: boolean, live: boolean) => boolean = (_, otherwise) => otherwise, teams: ReadonlySet<string> = NO_TEAMS): Row[] {
	const rows: Row[] = [];
	const lastBegun = items.findLast(begins);
	let before: TurnRecord | null = null;
	let at = 0;
	// Said before any turn (a conversation gone on from another): its work as a timeline of its own, open.
	const first = items.findIndex(begins);
	layTurn(rows, items.slice(0, first < 0 ? items.length : first), null, open);
	at = first < 0 ? items.length : first;
	while (at < items.length) {
		const item = items[at] as UserItem;
		let next = at + 1;
		while (next < items.length && !begins(items[next]!)) next += 1;
		const turn = item.turn;
		// Another AI, or another model of it, than the turn before.
		if (turn?.agent && before?.agent && (turn.agent.id !== before.agent.id || (turn.model?.value ?? '') !== (before.model?.value ?? ''))) {
			rows.push({ switched: { id: item.id, agent: turn.agent.name, model: turn.model?.name ?? '' } });
		}
		if (turn) before = turn;
		rows.push({ item });
		layTurn(rows, items.slice(at + 1, next), { user: item, latest: item === lastBegun }, open);
		// The 子 AI it gave work to (`teams`: the turns that did), their card at its end.
		if (teams.has(item.id)) rows.push({ team: { id: item.id } });
		at = next;
	}
	return placeAttachments(rows);
}

/** A turn's own items laid out: its steps (and what is said among them) a reply's timeline, its answer after. */
function layTurn(rows: Row[], own: ConversationItem[], begun: { user: UserItem; latest: boolean } | null, open: (id: string, otherwise: boolean, live: boolean) => boolean): void {
	const lastWork = own.findLastIndex(isWork);
	if (lastWork < 0) {
		for (const item of own) rows.push({ item });
		return;
	}
	const turn = begun?.user.turn ?? null;
	// Going on: the latest turn, not ended. (An earlier one never ended, cut off by RetainNote going away and not gone on
	// with, is not going on while a later one is.)
	const live = Boolean(turn && !turn.endedAt && begun?.latest);
	// Going on, all of it is on the timeline (its words after a step may be its answer or one more step: not known
	// yet); done, its words after its last step are its answer, under the timeline.
	// (The leave asked for a step, and a question, after its last step: of the timeline still, said on its row.)
	const lastAsked = own.findLastIndex((item) => item.kind === 'permission' || item.kind === 'question');
	const spanEnd = live ? own.length : Math.max(lastWork, lastAsked) + 1;
	const span = own.slice(0, spanEnd);
	const after = own.slice(spanEnd);
	const between = span.some((item) => item.kind === 'user' && item.steer);
	const foldable = Boolean(begun) && !between;
	const isOpen = !foldable || open(begun!.user.id, begun!.latest, live);
	const stretches: ConversationItem[][] = [];
	const head: ReplyHead | null = begun ? { id: begun.user.id, turn, live, foldable, open: isOpen, stretches } : null;
	if (!isOpen) {
		// Folded: the capsule (its steps kept with it, to count and to find), what is not of the timeline after it.
		const items = span.filter((item) => RAIL_KINDS.has(item.kind));
		stretches.push(items);
		rows.push({ reply: { key: head!.id, head, items, live, tail: true } });
		for (const item of span) if (!RAIL_KINDS.has(item.kind)) rows.push({ item });
	} else {
		let segment: Reply | null = null;
		let latest: Reply | null = null;
		let headed = false;
		for (const item of span) {
			if (RAIL_KINDS.has(item.kind)) {
				if (!segment) {
					segment = { key: headed || !head ? `${item.id}` : head.id, head: headed ? null : head, items: [], live, tail: false };
					headed = true;
					stretches.push(segment.items);
					rows.push({ reply: segment });
					latest = segment;
				}
				segment.items.push(item);
			} else {
				// Something said in between, a file: the timeline goes on under it.
				segment = null;
				rows.push({ item });
			}
		}
		if (latest) latest.tail = true;
	}
	for (const item of after) rows.push({ item });
}

/**
 * Keep live output visible. Once a turn ends, put its files beneath its last answer, when it has one; and what it
 * changed (✎ 改了 3 个文件, come after that answer) at the end of the row under it, not on a line of its own.
 */
function placeAttachments(rows: Row[]): Row[] {
	let turn: UserItem | undefined;
	let answer: ItemRow | undefined;
	let files: Attachment[] = [];
	let changed: Changed | undefined;
	const moved = new Set<ConversationItem>();
	function finish(historical: boolean): void {
		const over = historical || Boolean(turn?.turn?.endedAt) || !turn?.turn;
		if (answer && files.length && over) {
			answer.attachments = files;
			for (const file of files) moved.add(file);
		}
		if (answer && changed && over) {
			answer.changes = changed;
			moved.add(changed);
		}
		answer = undefined;
		files = [];
		changed = undefined;
	}
	for (const row of rows) {
		if (!('item' in row)) continue;
		const { item } = row;
		if (begins(item)) {
			finish(true);
			turn = item;
		} else if (turn && item.kind === 'message') {
			answer = row;
			changed = undefined;
		} else if (turn && item.kind === 'attachment') files.push(item);
		// What it changed, after its answer (one only: a second one is said on a line of its own).
		else if (turn && item.kind === 'changes' && answer && !changed) changed = item;
	}
	finish(false);
	return moved.size ? rows.filter((row) => !('item' in row && moved.has(row.item))) : rows;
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
export function turnsEnded(items: ConversationItem[]): Map<string, { turn: TurnRecord; worked: boolean; begun: string }> {
	const ended = new Map<string, { turn: TurnRecord; worked: boolean; begun: string }>();
	let turn: TurnRecord | null = null;
	let begun = '';
	let answer: string | null = null;
	let worked = false;
	const close = () => {
		if (turn?.endedAt && answer) ended.set(answer, { turn, worked, begun });
	};
	for (const item of items) {
		if (begins(item)) {
			close();
			turn = item.turn ?? null;
			begun = item.id;
			answer = null;
			worked = false;
		} else if (item.kind === 'message') answer = item.id;
		else if (isWork(item)) worked = true;
	}
	close();
	return ended;
}

/**
 * The row an item is drawn in: its own, or the reply whose timeline it is on; `folded`, that reply is folded (the turn
 * that began it, to be opened first). -1: in none (said before turns were laid out so).
 */
export function rowOfItem(rows: Row[], id: string): { index: number; folded: string | null } {
	// A turn's 子 AI card (`team:<turn>`, `@…` after it asks to be gone to again).
	if (id.startsWith('team:')) {
		const turn = id.slice('team:'.length).split('@')[0];
		return { index: rows.findIndex((row) => 'team' in row && row.team.id === turn), folded: null };
	}
	const index = rows.findIndex((row) => ('item' in row ? row.item.id === id || row.changes?.id === id || Boolean(row.attachments?.some((file) => file.id === id)) : 'reply' in row && row.reply.items.some((item) => item.id === id)));
	const row = rows[index];
	const folded = row && 'reply' in row && row.reply.head && !row.reply.head.open ? row.reply.head.id : null;
	return { index, folded };
}
