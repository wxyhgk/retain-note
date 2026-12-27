// @ts-check
import { progressOf } from './progress.mjs';
import { titleFrom, trimmedDiff } from './item-text.mjs';

/**
 * A conversation as kept in chats/ (chat-store.mjs) and read back: what is still going cut off, how the list says it
 * when it is not read back, who titled it, its goal.
 */

/** Whether the author has sent a prompt. A conversation can also have a goal before its first prompt.
 * @param {{ items: import('@blog/agent-protocol/conversation.ts').ConversationItem[] }} session
 */
export const spokenTo = (session) => session.items.some((item) => item.kind === 'user');

/** Whether there is anything in a conversation to list it for: something said, or a goal.
 * @param {{ items: import('@blog/agent-protocol/conversation.ts').ConversationItem[], goal?: unknown }} session
 */
export const hasContent = (session) => Boolean(session.goal) || spokenTo(session);

/** What has been said in a conversation, in short: its items (the last one's length grows as it is written) and asides.
 * @param {{ items: import('@blog/agent-protocol/conversation.ts').ConversationItem[], asides?: import('@blog/agent-protocol/conversation.ts').AsideRecord[] }} session
 */
export function saidKey(session) {
	const last = session.items.at(-1);
	return `${session.items.length}|${last?.id ?? ''}|${last ? JSON.stringify(last).length : 0}|${session.asides?.length ?? 0}`;
}

/** Who titled a conversation (a session, or its record), as the list says it: the author, the host's AI, or neither.
 * @param {{ named?: boolean, aiTitled?: boolean }} from
 * @returns {Pick<import('@blog/agent-protocol/conversation.ts').Conversation, 'titledBy'>}
 */
export const titledBy = (from) => (from.named ? { titledBy: 'you' } : from.aiTitled ? { titledBy: 'ai' } : {});

/**
 * @param {Pick<import('@blog/agent-protocol/conversation.ts').ConversationRecordRead, 'forkOrigin'>} record
 * @returns {import('@blog/agent-protocol/conversation.ts').ForkOrigin | undefined}
 */
export function forkOriginOf(record) {
	const origin = record.forkOrigin;
	if (typeof origin?.conversationId === 'string' && typeof origin.itemId === 'string') return origin;
}

/**
 * @param {Pick<import('@blog/agent-protocol/conversation.ts').ConversationRecordRead, 'delegatedFrom'>} record
 * @returns {import('@blog/agent-protocol/conversation.ts').DelegatedFrom | undefined}
 */
export function delegatedFromOf(record) {
	const from = record.delegatedFrom;
	if (typeof from?.conversationId === 'string' && typeof from.delegationId === 'string') return { conversationId: from.conversationId, delegationId: from.delegationId, ...(typeof from.title === 'string' ? { title: from.title } : {}) };
}

/** The goal kept with a conversation of chats/ (one kept wrong: none).
 * @param {Pick<import('@blog/agent-protocol/conversation.ts').ConversationRecordRead, 'goal'> | null | undefined} record
 * @returns {import('@blog/agent-protocol/conversation.ts').ConversationGoal | null}
 */
export function goalOf(record) {
	const goal = record?.goal;
	return goal && typeof goal.objective === 'string' && goal.objective.trim() && (goal.status === 'active' || goal.status === 'paused') ? { objective: goal.objective, status: goal.status, updated: String(goal.updated ?? '') } : null;
}

/** pi's notice that the model is tried again (pi-agent.mjs auto_retry_start), as it was worded. */
export const TRIED_AGAIN = /^模型没回应，\d+ 秒后再试/u; // i18n-ignore: matches words kept in conversations

/**
 * An item still going when its turn is over (stopped, failed, the RetainNote gone): cut off (`interrupted`; a subagent
 * still going too), not left turning; null for one that is not.
 * @param {import('@blog/agent-protocol/conversation.ts').ConversationItem} item
 * @returns {import('@blog/agent-protocol/conversation.ts').ConversationItem | null}
 */
export function cutOff(item) {
	if (item.kind === 'tool' && (item.status === 'pending' || item.status === 'in_progress')) {
		const subagents = item.subagents?.map((agent) => (agent.status === 'running' || agent.status === 'waiting' ? { ...agent, status: /** @type {'interrupted'} */ ('interrupted'), doing: '' } : agent));
		return { ...item, status: 'interrupted', ...(subagents ? { subagents } : {}) };
	}
	if (item.kind === 'compaction' && item.status === 'in_progress') return { ...item, status: 'cancelled' };
	return null;
}

/** Its items as read back: what was going when it was left (RetainNote closed or gone mid-turn) not going now.
 * @param {import('@blog/agent-protocol/conversation.ts').ConversationItem[] | null | undefined} items
 * @returns {import('@blog/agent-protocol/conversation.ts').ConversationItem[]}
 */
export function keptItems(items) {
	return (items ?? []).map((item) => {
		const kept = cutOff(item) ?? item;
		// pi's tries again, kept before they came as passing (the flag lost on the way): passing now.
		if (kept.kind === 'notice' && !kept.passing && TRIED_AGAIN.test(kept.title)) return { ...kept, passing: true };
		// A thought left being written (RetainNote closed mid-thought): how long it thought not known.
		if (kept.kind === 'thought' && kept.startedAt && !kept.endedAt) {
			const { startedAt: _, ...rest } = kept;
			return rest;
		}
		// Kept before diffs were cut to the change: cut now (written so when it is saved next).
		return kept.kind === 'tool' && Array.isArray(kept.content) ? { ...kept, content: kept.content.map(trimmedDiff) } : kept;
	});
}

/** What the list says of a conversation of chats/ not read back.
 * @param {import('@blog/agent-protocol/conversation.ts').ConversationRecordRead} record
 * @returns {import('@blog/agent-protocol/conversation.ts').Conversation}
 */
export function summaryOf(record) {
	const forkOrigin = forkOriginOf(record);
	const delegatedFrom = delegatedFromOf(record);
	const goal = goalOf(record);
	const title = record.named ? (record.title ?? '') : titleFrom(record.title || goal?.objective || '');
	return { id: record.id, agent: record.agent, slug: record.slug ?? null, cwd: record.cwd, title, ...titledBy(record), state: 'saved', error: '', created: record.created, updated: record.updated ?? record.created, configOptions: record.configOptions ?? [], modes: null, commands: [], usage: null, service: record.service ?? null, ...(record.serviceId ? { serviceId: record.serviceId } : {}), shellSandbox: record.shellSandbox ?? false, pageThrough: record.pageThrough === undefined ? record.items?.at(-1)?.id ?? null : record.pageThrough, onPage: true, goal, ...(forkOrigin ? { forkOrigin } : {}), ...(delegatedFrom ? { delegatedFrom } : {}), ...progressOf(record.items ?? []) };
}
