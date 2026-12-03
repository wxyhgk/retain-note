import { t } from '@blog/i18n/index.mjs';
import type { Delegation } from '@blog/agent-protocol/conversation.ts';
import { troubleOf, type TroubleKind } from './troubles.ts';

/**
 * What the 子 AI card (TeamCard.tsx) and 并排比较 (TeamCompare.tsx) make of a turn's tasks: the latest try of each (one
 * tried again stands for the one before), how many are at work, waiting, done, failed, and what went wrong with one
 * that failed, said so that anyone knows what to do (troubles.ts, and two of the 子 AI's own: it did not start, its
 * model timed out). Pure.
 */

export const isActive = (record: Delegation): boolean => record.status === 'queued' || record.status === 'running' || record.status === 'blocked';
/** Waiting for the author: its leave asked (blocked), or a paid AI's yes. */
export const isWaiting = (record: Delegation): boolean => record.status === 'blocked' || (record.approval === 'waiting' && record.status === 'queued');
export const isFailed = (record: Delegation): boolean => record.status === 'failed' || record.status === 'interrupted';

/** The task `record` tries again (重试: the server's `retryOf`). */
export const retryOf = (record: Delegation): string | null => record.retryOf ?? null;
/** Queued while its agent is started (启动中). */
export const isStarting = (record: Delegation): boolean => record.status === 'queued' && record.phase === 'starting';

/** The latest try of each task, in order, with how many times it has been tried (2: tried again once). */
export function latestTries(records: Delegation[]): Array<{ record: Delegation; tries: number }> {
	const byId = new Map(records.map((record) => [record.id, record]));
	// Tried again: by what the new one says, or the old one (its new one maybe not here yet).
	const replaced = new Set(records.map(retryOf).filter((id): id is string => Boolean(id)));
	for (const record of records) if (record.retriedBy && byId.has(record.retriedBy)) replaced.add(record.id);
	const tries = (record: Delegation) => {
		let count = 1;
		const seen = new Set<string>();
		for (let before = retryOf(record); before && !seen.has(before); before = byId.has(before) ? retryOf(byId.get(before)!) : null) {
			seen.add(before);
			count += 1;
		}
		return count;
	};
	return records.filter((record) => !replaced.has(record.id)).map((record) => ({ record, tries: tries(record) }));
}

export type TeamCounts = { total: number; running: number; waiting: number; done: number; failed: number; stopped: number };

export function teamCounts(records: Delegation[]): TeamCounts {
	return {
		total: records.length,
		waiting: records.filter(isWaiting).length,
		running: records.filter((record) => isActive(record) && !isWaiting(record)).length,
		done: records.filter((record) => record.status === 'completed').length,
		failed: records.filter(isFailed).length,
		stopped: records.filter((record) => record.status === 'cancelled').length,
	};
}

/** How the tasks are, in words that do not read as still at work when they are over: 2 个完成 · 1 个失败. */
export function countsWords(counts: TeamCounts): string {
	if (counts.total > 0 && counts.done === counts.total) return t('都做完了');
	return [
		counts.running ? t('{count} 个在跑', { count: counts.running }) : '',
		counts.waiting ? t('{count} 个等你', { count: counts.waiting }) : '',
		counts.done ? t('{count} 个完成', { count: counts.done }) : '',
		counts.failed ? t('{count} 个失败', { count: counts.failed }) : '',
		counts.stopped ? t('{count} 个已停', { count: counts.stopped }) : '',
	]
		.filter(Boolean)
		.join(' · ');
}

/** What went wrong with a 子 AI: troubles.ts's, and the 子 AI's own. */
export type TeamTroubleKind = TroubleKind | 'no-start' | 'no-program' | 'no-login' | 'timeout' | 'interrupted' | 'too-much' | 'other';

export type TeamTrouble = {
	kind: TeamTroubleKind;
	/** What went wrong, in a few words. */
	title: string;
	/** What to do about it ('' when there is nothing to say). */
	hint: string;
	/** The colour of its icon: what passes by itself (a timeout, too many requests) amber, what the author puts right red. */
	tone: 'wait' | 'bad' | 'quiet';
	/** Put right in 设置 › AI (去设置 shown). */
	settings: boolean;
	/** In a word, where the row says how it is going. */
	word: string;
};

// The services' and the programs' words (English, Chinese), matched as they come: not the RetainNote's to translate.
const TIMEOUT = /timed? ?out|timeout|deadline exceeded|超时/iu; // i18n-ignore: a service's words
const NO_LOGIN = /not logged in|not signed in|please (run )?\/?log ?in|login required|sign in to|未登录|没有登录|还没有登录|没登录/iu; // i18n-ignore: a program's words
const NO_PROGRAM = /ENOENT|command not found|no such file|not installed|spawn \S+|还没有下载|未安装|找不到.{0,8}程序/iu; // i18n-ignore: a program's words
/** delegation-manager.mjs's own words for a task stopped for what it used. */
const TOO_MUCH = /超过一个子任务的上限/u; // i18n-ignore: matched, as delegation-manager.mjs says it
const PASSING: ReadonlySet<string> = new Set(['rate', 'busy', 'network', 'timeout', 'interrupted']);

/**
 * What went wrong with a task that failed (or was cut off), null for one that did not: whether it never started (no
 * conversation of its own: its program, its login, a start too slow) or failed in its conversation (its model timed
 * out, the service's troubles), said so; the service's own words are the record's `error`, shown apart.
 */
export function delegationTrouble(record: Delegation): TeamTrouble | null {
	if (!isFailed(record)) return null;
	const name = record.agentName || record.agentId;
	const error = record.error?.trim() ?? '';
	if (record.status === 'interrupted') return { kind: 'interrupted', title: t('被打断了'), hint: t('RetainNote 重启了，或者它的程序退出了，没做完。点「重试」再做一次。'), tone: 'wait', settings: false, word: t('中断') };
	const known = troubleOf(error);
	const timedOut = TIMEOUT.test(error);
	// Never started (as the server says, or its conversation not begun).
	if (record.errorKind === 'start' || (!record.errorKind && !record.childConversationId)) {
		if (known && (known.kind === 'no-key' || known.kind === 'bad-key' || known.kind === 'no-balance')) return { ...known, tone: 'bad', word: t('没启动') };
		if (NO_LOGIN.test(error)) return { kind: 'no-login', title: t('还没登录 {name}', { name }), hint: t('到「设置 › AI」登录它，再点「重试」。'), tone: 'bad', settings: true, word: t('没登录') };
		if (NO_PROGRAM.test(error)) return { kind: 'no-program', title: t('没找到 {name} 的程序', { name }), hint: t('它可能还没装好。到「设置 › AI」装上它，再点「重试」。'), tone: 'bad', settings: true, word: t('没启动') };
		return {
			kind: 'no-start',
			title: t('没能启动 {name}', { name }),
			hint: timedOut ? t('它一分钟内没起来，多半是第一次启动慢或网络慢。点「重试」再试一次；总起不来，到「设置 › AI」看看它装好、登录了没有。') : t('点「重试」再试一次；总起不来，到「设置 › AI」看看它装好、登录了没有。'),
			tone: timedOut ? 'wait' : 'bad',
			settings: true,
			word: t('没启动'),
		};
	}
	if (timedOut) return { kind: 'timeout', title: t('模型那边超时了'), hint: t('模型服务太久没回应，不是你的问题。过一会儿点「重试」，或者换个模型。'), tone: 'wait', settings: false, word: t('超时') };
	if (record.errorKind === 'limit' || TOO_MUCH.test(error)) return { kind: 'too-much', title: t('用得太多，自动停下了'), hint: t('它用的 tokens 超过了一个子任务的上限。把任务拆小一点再交给它。'), tone: 'quiet', settings: false, word: t('停下') };
	if (known) return { ...known, tone: PASSING.has(known.kind) ? 'wait' : 'bad', word: t('失败') };
	return { kind: 'other', title: t('{name} 没做完', { name }), hint: '', tone: 'bad', settings: false, word: t('失败') };
}

/* ---- Where each of a turn's 子 AI is shown ---- */

/**
 * The author's own (同时问几个 AI: their answers tabs beside the main AI's, AlsoTabs.tsx), and those an AI gave out
 * (delegate_to_agent: a step each of its turn's timeline, activity/delegate-rows.tsx): by who began them.
 */
export const byAuthor = (record: Delegation): boolean => record.origin === 'author';

/** The first try of the task `record` is a try of (its retries' chain followed back): the task's lasting key. */
export function firstTryOf(record: Delegation, records: readonly Delegation[]): string {
	const byId = new Map(records.map((each) => [each.id, each]));
	let first = record;
	const seen = new Set<string>([record.id]);
	for (let before = retryOf(first); before && byId.has(before) && !seen.has(before); before = retryOf(first)) {
		seen.add(before);
		first = byId.get(before)!;
	}
	return first.id;
}

/** How a task stands, as a step of the timeline says it (activity/model.ts's statuses). */
export function delegationStepStatus(record: Delegation): 'pending' | 'running' | 'awaiting' | 'succeeded' | 'failed' | 'cancelled' {
	if (isWaiting(record)) return 'awaiting';
	if (record.status === 'queued') return 'pending';
	if (record.status === 'running') return 'running';
	if (record.status === 'completed') return 'succeeded';
	if (isFailed(record)) return 'failed';
	return 'cancelled';
}

type ToolLike = { kind: string; id: string; title?: string; status?: string; rawInput?: unknown; rawOutput?: unknown; output?: string; content?: unknown };

/** A call of delegate_to_agent (Claude Code's `mcp__retainnote__delegate_to_agent`, pi's 「委派给 codex」): by its name, or its arguments. */
export function isDelegateCall(item: ToolLike): boolean {
	if (item.kind !== 'tool') return false;
	if (/delegate_to_agent/u.test(item.title ?? '')) return true;
	const input = item.rawInput && typeof item.rawInput === 'object' ? (item.rawInput as Record<string, unknown>) : null;
	return Boolean(input && typeof input.agentId === 'string' && typeof input.task === 'string' && typeof input.idempotencyKey === 'string');
}

/** The task id a delegate_to_agent call says it made (its answer: 「…task_id=abc…」, or its structured part). */
function saidTaskId(item: ToolLike): string | null {
	const raw = item.rawOutput && typeof item.rawOutput === 'object' ? (item.rawOutput as Record<string, unknown>) : null;
	const structured = raw?.structuredContent && typeof raw.structuredContent === 'object' ? (raw.structuredContent as Record<string, unknown>) : raw;
	if (typeof structured?.taskId === 'string') return structured.taskId;
	const words = [item.output ?? '', JSON.stringify(item.content ?? ''), typeof item.rawOutput === 'string' ? item.rawOutput : JSON.stringify(item.rawOutput ?? '')].join('\n');
	return /task_id=([A-Za-z0-9._-]+)/u.exec(words)?.[1] ?? null;
}

/**
 * Where the tasks an AI gave out are on its turns' timelines: each delegate_to_agent call with the task it made (its
 * first try's id: what it said it made, else the task given the same AI with the same words, else the next of its
 * turn's in order), and those no call is found for (said at the end of their turn's timeline). The author's own are
 * not here (their tabs). Pure.
 */
export function delegationPlaces(items: readonly ToolLike[], delegations: readonly Delegation[]): { byCall: Map<string, string>; leftover: Map<string, string[]> } {
	const byCall = new Map<string, string>();
	const leftover = new Map<string, string[]>();
	const agents = delegations.filter((record) => !byAuthor(record) && record.parentItemId);
	if (!agents.length) return { byCall, leftover };
	const firsts = agents.filter((record) => firstTryOf(record, agents) === record.id).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
	const byTurn = new Map<string, Delegation[]>();
	for (const record of firsts) byTurn.set(record.parentItemId!, [...(byTurn.get(record.parentItemId!) ?? []), record]);
	let turn: string | null = null;
	const calls = new Map<string, ToolLike[]>();
	for (const item of items) {
		if (item.kind === 'user' && !(item as { steer?: boolean }).steer) turn = item.id;
		else if (turn && byTurn.has(turn) && isDelegateCall(item) && item.status !== 'failed') calls.set(turn, [...(calls.get(turn) ?? []), item]);
	}
	for (const [at, records] of byTurn) {
		const left = [...records];
		const take = (record: Delegation | undefined) => (record ? left.splice(left.indexOf(record), 1)[0]!.id : null);
		const pending: ToolLike[] = [];
		// What it said it made first, then the same words to the same AI; the rest in order.
		for (const call of calls.get(at) ?? []) {
			const said = saidTaskId(call);
			const input = call.rawInput && typeof call.rawInput === 'object' ? (call.rawInput as Record<string, unknown>) : {};
			const found = take(left.find((record) => record.id === said) ?? left.find((record) => record.agentId === input.agentId && record.task.trim() === String(input.task ?? '').trim()));
			if (found) byCall.set(call.id, found);
			else pending.push(call);
		}
		for (const call of pending) {
			const found = take(left[0]);
			if (found) byCall.set(call.id, found);
		}
		if (left.length) leftover.set(at, left.map((record) => record.id));
	}
	return { byCall, leftover };
}

/**
 * A call that asks how the tasks given out are, or waits for them (get_delegation_status: Claude Code's
 * `mcp__retainnote__get_delegation_status`, Codex's `mcp.retainnote.get_delegation_status`, pi's 「等子 AI 的结果」): by
 * its name, or its arguments (the tasks' ids, how long to wait). Not a step of its own beside the tasks' (what they are
 * doing is said by theirs).
 */
export function isDelegationWait(item: ToolLike): boolean {
	if (item.kind !== 'tool') return false;
	if (/get_delegation_status/u.test(item.title ?? '')) return true;
	const input = item.rawInput && typeof item.rawInput === 'object' ? (item.rawInput as Record<string, unknown>) : null;
	return Boolean(input && Array.isArray(input.taskIds) && Object.keys(input).every((key) => key === 'taskIds' || key === 'waitMs'));
}

/** Whether a wait for the tasks waited (`waitMs`), or only asked how they are. */
export const waitsLong = (item: ToolLike): boolean => {
	const input = item.rawInput && typeof item.rawInput === 'object' ? (item.rawInput as Record<string, unknown>) : null;
	return Boolean(input && Number(input.waitMs) > 0);
};
