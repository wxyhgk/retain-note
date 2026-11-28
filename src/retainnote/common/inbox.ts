import { t } from '@blog/i18n/index.mjs';
import { listNotices, readNotices, undoNoticeSetting, type InboxEvent, type InboxItem } from '../api/notices.ts';
import { RetainNoteApiError } from '../api/http.ts';
import { createStore } from './store.ts';
import { watchNotices } from './disk-events.ts';
import { systemNotice } from './system-notice.ts';
import { showToast } from './toast.ts';

/**
 * 消息: the notices the RetainNote told the author of (server/notify/notice-inbox.mjs), followed as they come
 * (`event: notice`), for the left column's 消息 (shell/Inbox.tsx): the latest first, how many are not read, whether it
 * is open. A new one of a kind the page does not say by itself (a scheduled task's result, 简报, 推荐, an AI's message)
 * is said as it comes: a message at the bottom, and the Mac's notification with the window behind another; a
 * calculation, the AI done or waiting are said already by the page (job-watch.ts, wiring/ai-chat.ts), once.
 */

export type InboxState = { items: InboxItem[]; unread: number; canUndoSettings: boolean; canMarkRead: boolean; loaded: boolean; open: boolean };

export const inbox = createStore<InboxState>({ items: [], unread: 0, canUndoSettings: false, canMarkRead: false, loaded: false, open: false });

/** Kinds the page says by itself as they happen: kept in the inbox quietly. */
const SAID_BY_THE_PAGE = new Set(['job', 'ai-done', 'ai-waiting']);
const KEPT = 200;

/** Each kind's name, as the inbox and a conversation's notice name it. */
export function noticeKindName(kind: string): string {
	const names: Record<string, () => string> = {
		job: () => t('计算'),
		'ai-done': () => t('AI 做完'),
		'ai-waiting': () => t('AI 在等你'),
		automation: () => t('定时任务'),
		brief: () => t('简报'),
		found: () => t('推荐'),
		'ai-message': () => t('AI 的消息'),
		'settings-change': () => t('设置'),
		test: () => t('测试'),
	};
	return names[kind]?.() ?? kind;
}

/** How the page opens what a notice is about: the RetainNote's (main.ts). */
type InboxHost = { openChat(id: string): void; openPage(slug: string): void };
let host: InboxHost | null = null;

/** A notice gone to: read, and what it is about opened (its conversation, its page); about nothing, the inbox opened at it. */
export function goTo(item: InboxItem): void {
	markRead([item.id]);
	if (item.conversation && host) {
		inbox.set({ open: false });
		host.openChat(item.conversation);
	} else if (item.page && host) {
		inbox.set({ open: false });
		host.openPage(item.page);
	} else inbox.set({ open: true });
}

/** Read (these; none: all), here at once and on the server. */
export async function markRead(ids?: string[]): Promise<void> {
	const { items } = inbox.get();
	const wanted = ids ? new Set(ids) : null;
	const next = items.map((item) => (!item.read && (!wanted || wanted.has(item.id)) ? { ...item, read: true } : item));
	if (!inbox.get().canMarkRead) {
		showToast(t('只能在 RetainNote 桌面端标记消息已读'), true);
		return;
	}
	try {
		await readNotices(ids);
		inbox.set({ items: next, unread: next.filter((item) => !item.read).length });
	} catch (error) {
		showToast(error instanceof Error ? error.message : t('没能标记消息已读'), true);
		await load();
	}
}

export async function undoSettingNotice(id: string): Promise<void> {
	try {
		const { item, unread } = await undoNoticeSetting(id);
		if (item) heard({ type: 'updated', item, unread });
	} catch (error) {
		if (error instanceof RetainNoteApiError && [404, 409].includes(error.status)) void load();
		showToast(error instanceof Error ? error.message : t('没能撤销这条设置修改'), true);
	}
}

/** A new one, said if the page does not say it itself. */
function announce(item: InboxItem): void {
	if (SAID_BY_THE_PAGE.has(item.kind)) return;
	if (item.kind === 'settings-change' && inbox.get().canUndoSettings && item.key) {
		showToast(item.body || item.title, { action: { label: t('撤销'), run: () => void undoSettingNotice(item.id) } });
		return;
	}
	showToast(t('{kind}：{title}', { kind: noticeKindName(item.kind), title: item.title }), { action: { label: t('看看'), run: () => goTo(item) } });
	// The window behind another app's: the Mac's own notification too (RetainNote.app).
	if (!document.hasFocus()) systemNotice(item.title, item.body.split('\n').find((line) => line.trim())?.replace(/^[-*]\s+/u, '') ?? '');
}

function heard(event: InboxEvent): void {
	const { items } = inbox.get();
	if (event.type === 'added') {
		if (items.some((item) => item.id === event.item.id)) return;
		inbox.set({ items: [event.item, ...items].slice(0, KEPT), unread: event.unread });
		announce(event.item);
		return;
	}
	if (event.type === 'updated') {
		inbox.set({ items: items.map((item) => (item.id === event.item.id ? event.item : item)), unread: event.unread });
		return;
	}
	const read = new Set(event.ids);
	inbox.set({ items: items.map((item) => (read.has(item.id) ? { ...item, read: true } : item)), unread: event.unread });
}

/** Read as it is now (first, and when the window comes back: a server restarted meanwhile told nothing). */
async function load(): Promise<void> {
	const shown = await listNotices().catch(() => null);
	if (shown) inbox.set({ ...shown, loaded: true });
}

/** The inbox followed, what notices are about opened by `given`. */
export function watchInbox(given: InboxHost): void {
	host = given;
	watchNotices(heard);
	void load();
	let last = Date.now();
	window.addEventListener('focus', () => {
		if (Date.now() - last < 60_000) return;
		last = Date.now();
		void load();
	});
}
