import { t } from '@blog/i18n/index.mjs';
import type { Delegation } from '@blog/agent-protocol/conversation.ts';
import { troubleOf, type TroubleKind } from './troubles.ts';

/**
 * What the 子 AI card (TeamCard.tsx) and 并排比较 (TeamCompare.tsx) make of a turn's tasks: the latest try of each (one
 * tried again stands for the one before), how many are at work, waiting, done, failed, and what went wrong with one
 * that failed, said so that anyone knows what to do (troubles.ts, and two of the 子 AI's own: it did not start, its
 * model timed out). Pure.
 */

/**
 * A task as the server may say it now (delegation-manager.mjs): `retryOf` / `retriedBy`, the task it tries again and
 * the one that tried it again (重试); `errorKind`, why it failed (`start`: it never started; `model`: its model's
 * service went wrong; `limit`: past its tokens); `phase` `starting`, queued while its agent is started.
 */
export type TeamRecord = Delegation & { retryOf?: string | null; retriedBy?: string | null; errorKind?: 'start' | 'model' | 'cancelled' | 'limit' | 'other' | null; phase?: 'starting' | null; parentAgentId?: string };

export const isActive = (record: Delegation): boolean => record.status === 'queued' || record.status === 'running' || record.status === 'blocked';
/** Waiting for the author: its leave asked (blocked), or a paid AI's yes. */
export const isWaiting = (record: Delegation): boolean => record.status === 'blocked' || (record.approval === 'waiting' && record.status === 'queued');
export const isFailed = (record: Delegation): boolean => record.status === 'failed' || record.status === 'interrupted';

/** The task `record` tries again, as the server says or as the panel knows (`retriedFrom`: delegated anew by it). */
export const retryOf = (record: TeamRecord, retriedFrom: Record<string, string> = {}): string | null => record.retryOf ?? retriedFrom[record.id] ?? null;
/** Queued while its agent is started (启动中). */
export const isStarting = (record: TeamRecord): boolean => record.status === 'queued' && record.phase === 'starting';

/** The latest try of each task, in order, with how many times it has been tried (2: tried again once). */
export function latestTries(records: Delegation[], retriedFrom: Record<string, string> = {}): Array<{ record: Delegation; tries: number }> {
	const byId = new Map(records.map((record) => [record.id, record]));
	// Tried again: by what the new one says, or the old one (its new one maybe not here yet).
	const replaced = new Set(records.map((record) => retryOf(record, retriedFrom)).filter((id): id is string => Boolean(id)));
	for (const record of records as TeamRecord[]) if (record.retriedBy && byId.has(record.retriedBy)) replaced.add(record.id);
	const tries = (record: Delegation) => {
		let count = 1;
		const seen = new Set<string>();
		for (let before = retryOf(record, retriedFrom); before && !seen.has(before); before = byId.has(before) ? retryOf(byId.get(before)!, retriedFrom) : null) {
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
export function delegationTrouble(record: TeamRecord): TeamTrouble | null {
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
