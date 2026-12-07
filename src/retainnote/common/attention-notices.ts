// From Kettu: src/renderer/src/app/attention-notices.ts (adapted; `clipMergedTitle`, the merging and the merged
// toast's words). An AI conversation whose turn ends, or that comes to wait for the author, while it is not on screen
// is said in a toast; those that come while it shows join it, so several finishing together make one toast naming
// them (each a button to go to it), not one over another. Pure: wiring/ai-chat.ts shows it and goes to them.
import { t } from '@blog/i18n/index.mjs';
import type { Conversation } from '@blog/agent-protocol/conversation.ts';

/** What the conversation wants: the author's leave or answer, a look at what it did, a look at why it failed. */
export type AttentionKind = 'asking' | 'done' | 'failed';

/** A conversation that wants the author: which, why, what to say of it alone (`detail`), its name among others. */
export type AttentionNotice = { id: string; kind: AttentionKind; detail: string; name: string };

/** How many conversations a merged toast names; the rest are counted. */
export const MAX_MERGED_TITLES = 3;

/**
 * How wide a name is kept in a merged toast (a narrow character 1, a CJK, full-width or emoji one 2), so that one long
 * name does not push the others off.
 */
export const MAX_MERGED_TITLE_WIDTH = 32;

function charWidth(codePoint: number): number {
	return (codePoint >= 0x1100 && codePoint <= 0x115f) ||
		(codePoint >= 0x2e80 && codePoint <= 0xa4cf) ||
		(codePoint >= 0xac00 && codePoint <= 0xd7a3) ||
		(codePoint >= 0xf900 && codePoint <= 0xfaff) ||
		(codePoint >= 0xfe10 && codePoint <= 0xfe6f) ||
		(codePoint >= 0xff00 && codePoint <= 0xff60) ||
		(codePoint >= 0xffe0 && codePoint <= 0xffe6) ||
		(codePoint >= 0x1f300 && codePoint <= 0x1faff) ||
		(codePoint >= 0x20000 && codePoint <= 0x3ffff)
		? 2
		: 1;
}

/** A name on one line (spaces and line breaks made one space), cut to `maxWidth` with … after it. */
export function clipMergedTitle(raw: string, maxWidth = MAX_MERGED_TITLE_WIDTH): string {
	const normalized = raw.replace(/\s+/gu, ' ').trim();
	if (!normalized) return '';
	let total = 0;
	for (const ch of normalized) total += charWidth(ch.codePointAt(0)!);
	if (total <= maxWidth) return normalized;
	const budget = Math.max(1, maxWidth - 1);
	let used = 0;
	let out = '';
	for (const ch of normalized) {
		const width = charWidth(ch.codePointAt(0)!);
		if (used + width > budget) break;
		out += ch;
		used += width;
	}
	return `${out.trimEnd()}…`;
}

/** The notices a toast shows, `notice` added: a conversation's newer one in place of its older, last as the latest. */
export function withNotice(notices: readonly AttentionNotice[], notice: AttentionNotice): AttentionNotice[] {
	return [...notices.filter((each) => each.id !== notice.id), notice];
}

/**
 * What the toast says of `notices` (in the order they came): one alone as it always was said (why, and what of);
 * several, how many and why, the latest first named (MAX_MERGED_TITLES of them, clipped), how many more. Red when one
 * failed.
 */
export function attentionContent(notices: readonly AttentionNotice[]): { message: string; error: boolean; named: AttentionNotice[]; more: number } {
	const error = notices.some((each) => each.kind === 'failed');
	if (notices.length === 1) {
		const [only] = notices as [AttentionNotice];
		const message = only.kind === 'asking' ? t('AI 在等你：{title}', { title: only.detail }) : only.kind === 'failed' ? t('AI 出错了：{title}', { title: only.detail }) : t('AI 做完了：{title}', { title: only.detail });
		return { message, error, named: [], more: 0 };
	}
	const count = notices.length;
	const message = notices.every((each) => each.kind !== 'asking')
		? t('{count} 个 AI 对话做完了：', { count })
		: notices.every((each) => each.kind === 'asking')
			? t('{count} 个 AI 对话在等你：', { count })
			: t('{count} 个 AI 对话要你看看：', { count });
	const ordered = [...notices].reverse();
	const named = ordered.slice(0, MAX_MERGED_TITLES).map((each) => ({ ...each, name: clipMergedTitle(each.name) || t('新对话') }));
	return { message, error, named, more: count - named.length };
}

/** The first line of what is said of one, kept short (a question's words can be long). */
export const noticeDetail = (text: string): string => text.split('\n')[0]!.slice(0, 60);

/**
 * Whether a turn that ended is not the page's to call the author for: one whose answer was of nothing worth telling
 * ([quiet]), and one a scheduled task (or an AI's own timer) began, which the task tells of itself, as 消息, when it
 * found something or failed (server/notify/automation-notices.mjs), so that it is not said twice.
 */
export const toldElsewhere = (turn: Conversation['lastTurn']): boolean => Boolean(turn?.quiet || turn?.automated);

/**
 * The conversations of the list that came to want the author between two readings of it (`before`, `after`: the
 * server's word on each, chat-list.ts): one that began to wait for leave or an answer (a scheduled task's run too:
 * only the author can answer), one whose last turn ended done or failed (stopped by the author: they know; one told of
 * elsewhere, or of nothing: `toldElsewhere`). Those not in the reading before (just listed) are not news.
 */
export function attentionChanges(before: readonly Conversation[], after: readonly Conversation[]): AttentionNotice[] {
	const was = new Map(before.map((chat) => [chat.id, chat]));
	const found: AttentionNotice[] = [];
	for (const chat of after) {
		const prior = was.get(chat.id);
		if (!prior) continue;
		const name = chat.title || t('新对话');
		const notice = (kind: AttentionKind, detail = name): AttentionNotice => ({ id: chat.id, kind, detail: noticeDetail(detail), name });
		if (chat.state === 'running' && chat.waiting && chat.waiting !== prior.waiting) found.push(notice('asking'));
		const ended = chat.lastTurn;
		if (ended?.endedAt && ended.endedAt !== prior.lastTurn?.endedAt && (ended.ended === 'done' || ended.ended === 'failed') && chat.state !== 'running' && !toldElsewhere(ended)) found.push(notice(ended.ended));
	}
	return found;
}
