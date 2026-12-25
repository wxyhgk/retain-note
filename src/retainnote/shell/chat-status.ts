import type { Conversation } from '@blog/agent-protocol/conversation.ts';

/**
 * Where each conversation of the left column's 对话 is, for its line (and its folder's dot): waiting for the author to
 * allow something or answer, at work, failed, or done while the author was not looking. After t3code's sidebar
 * (apps/web/src/components/Sidebar.logic.ts: resolveSidebarThreadStatus, hasUnseenCompletion, resolveSidebarFolderDot;
 * MIT, THIRD_PARTY_NOTICES.md), on what the server says of each conversation (@blog/agents/progress.mjs). Pure: when
 * each was last looked at is given (chat-seen.ts keeps it).
 */

export type ChatStatus = 'approval' | 'input' | 'working' | 'failed' | 'unseen' | null;
export type FolderDot = 'attention' | 'failed' | 'unseen' | 'working' | null;

/** Include delegated conversations as separate requests. The server supplies last
 * activity, not an approval timestamp or risk score. Never infer either. */
export function pendingRequests(chats: readonly Conversation[]) {
	return chats.filter(chat => chat.state === 'running' && (chat.waiting === 'permission' || chat.waiting === 'question'))
		.sort((a, b) => Number(b.waiting === 'permission') - Number(a.waiting === 'permission')
			|| a.updated.localeCompare(b.updated) || a.id.localeCompare(b.id));
}

/** When its last turn ended (ms), when it is known. */
const endedAt = (chat: Conversation): number | null => chat.lastTurn?.endedAt ?? null;

/** Whether its last turn ended after it was last looked at (`seenAt`, ms; null: never looked at since this was kept). */
function endedUnseen(chat: Conversation, seenAt: number | null): boolean {
	const ended = endedAt(chat);
	return ended !== null && seenAt !== null && ended > seenAt;
}

/**
 * Its line's status. What it waits for comes first (a question before a permission is never both: one at a time); at
 * work; a turn that failed while it was not looked at (one looked at since settles, as t3code's); done unseen. One
 * stopped by the author is never unseen, nor one whose answer was of nothing worth telling (`lastTurn.quiet`: a
 * scheduled task's run that found nothing, @blog/agents/progress.mjs); a run that found something is, till it is
 * looked at. `seenAt` null: nothing to date it by, so nothing unseen.
 */
export function chatStatus(chat: Conversation, seenAt: number | null): ChatStatus {
	if (chat.state === 'running' && chat.waiting === 'permission') return 'approval';
	if (chat.state === 'running' && chat.waiting === 'question') return 'input';
	if (chat.state === 'running' || chat.state === 'starting') return 'working';
	const ended = chat.lastTurn?.ended ?? null;
	if (chat.state === 'failed') return 'failed';
	if (ended === 'failed') return endedUnseen(chat, seenAt) ? 'failed' : null;
	if (ended === 'done' && !chat.lastTurn?.quiet && endedUnseen(chat, seenAt)) return 'unseen';
	return null;
}

/**
 * A folder's dot, of the conversations in it (all the way down): the most urgent of them. Waiting for the author first,
 * then a failure, then something done unseen, then at work.
 */
export function folderDot(statuses: readonly ChatStatus[]): FolderDot {
	const all = new Set(statuses);
	if (all.has('approval') || all.has('input')) return 'attention';
	if (all.has('failed')) return 'failed';
	if (all.has('unseen')) return 'unseen';
	if (all.has('working')) return 'working';
	return null;
}

/**
 * What a group of conversations shows while it is folded away (a zone of the left column folded, a folder shut, a
 * 「显示更多」 of those not shown): the most urgent of theirs, as OpenChamber's collapsed indicator orders it
 * (components/session/sidebar/sessions/collapsedActivityState.ts, MIT): waiting for a permission, then for an answer, at
 * work, failed, done unseen.
 */
export function activityOf(statuses: readonly ChatStatus[]): ChatStatus {
	for (const status of ['approval', 'input', 'working', 'failed', 'unseen'] as const) if (statuses.includes(status)) return status;
	return null;
}

/** Live summaries (in memory: their state now) put over those listed, by id; those not listed yet, said so. */
export function mergeLive(listed: readonly Conversation[], live: readonly Conversation[]): { chats: Conversation[]; unknown: boolean; changed: boolean } {
	const byId = new Map(live.map((chat) => [chat.id, chat]));
	let changed = false;
	const chats = listed.map((chat) => {
		const now = byId.get(chat.id);
		if (!now) return chat;
		byId.delete(chat.id);
		if (now.state === chat.state && now.waiting === chat.waiting && now.lastTurn?.endedAt === chat.lastTurn?.endedAt && now.lastTurn?.ended === chat.lastTurn?.ended && now.lastTurn?.quiet === chat.lastTurn?.quiet && now.title === chat.title && now.updated === chat.updated) return chat;
		changed = true;
		return { ...chat, ...now };
	});
	// Begun elsewhere and spoken in (QQ, another window): not listed yet.
	const unknown = [...byId.values()].some((chat) => chat.onPage);
	return { chats, unknown, changed };
}
