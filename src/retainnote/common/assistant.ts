import { t } from '@blog/i18n/index.mjs';
import { openAssistantConversation, readAssistant, type AssistantChannel } from '../api/assistant.ts';
import { shell } from '../shell/shell-state.ts';
import { inbox, markRead } from './inbox.ts';
import { createStore } from './store.ts';
import { showToast } from './toast.ts';

/**
 * 助手 (server/notify/assistant.mjs): one long conversation, the author's page in the left column (shell/AssistantRow.tsx):
 * what they said (from the phone, or typed here), the AI's answers, and every notice of 消息 as it came. Its
 * conversation (null: none yet) and channels (QQ…, whether each can be sent to), followed; opened in AI 问答 (made
 * there if there is none). While it is shown, 消息 is read (common/inbox.ts: what comes meanwhile too).
 */

export type AssistantState = { conversation: string | null; channels: AssistantChannel[]; loaded: boolean };

export const assistant = createStore<AssistantState>({ conversation: null, channels: [], loaded: false });

/** How the page opens a conversation in AI 问答 (main.ts). */
type AssistantHost = { openChat(id: string): void };
let host: AssistantHost | null = null;

/** Read as it is now. */
export async function loadAssistant(): Promise<void> {
	const shown = await readAssistant().catch(() => null);
	if (shown) assistant.set({ conversation: shown.conversation, channels: shown.channels, loaded: true });
}

/**
 * Whether `id` is the assistant's conversation: by its id, or as the chat library marks it (`assistant`; `qq`, as
 * it was before 2026-12-04, till the server marks it anew).
 */
export function isAssistantChat(id: string, placed?: { channel?: string } | null): boolean {
	return id === assistant.get().conversation || placed?.channel === 'assistant' || placed?.channel === 'qq';
}

/** Whether the middle shows the assistant's page (its conversation, in AI 问答). */
export function assistantShown(): boolean {
	const { view, chat } = shell.get();
	const { conversation } = assistant.get();
	return view === 'chat' && conversation !== null && chat === conversation;
}

let opening: Promise<void> | null = null;

/** The assistant's page: its conversation (made if there is none) opened in AI 问答. */
export function openAssistant(): Promise<void> {
	opening ??= (async () => {
		try {
			const { conversation } = await openAssistantConversation();
			assistant.set({ conversation });
			host?.openChat(conversation);
			void loadAssistant();
		} catch (error) {
			showToast(error instanceof Error ? error.message : t('没能打开助手'), true);
		} finally {
			opening = null;
		}
	})();
	return opening;
}

/** Those asked to be read already (asked once: a refusal not asked again and again). */
const asked = new Set<string>();
let askedAll = false;

/** The page shown (and the window): 消息 read, what comes meanwhile too. Only where it can be (this Mac's). */
function readWhileShown(): void {
	if (!assistantShown() || document.visibilityState !== 'visible') return;
	const { items, unread, canMarkRead } = inbox.get();
	if (!canMarkRead || !unread) return;
	const listed = items.filter((item) => !item.read);
	const ids = listed.filter((item) => !asked.has(item.id)).map((item) => item.id);
	for (const id of ids) asked.add(id);
	// Unread beyond those the page keeps (the latest 200): all of them, once.
	if (unread > listed.length && !askedAll) {
		askedAll = true;
		void markRead();
	} else if (ids.length) void markRead(ids);
}

/** The assistant followed (its conversation, its channels), its page opened by `given`. */
export function watchAssistant(given: AssistantHost): void {
	host = given;
	void loadAssistant();
	// A new conversation of it (新对话 from the phone, made elsewhere): the conversations listed anew, read anew.
	let chats = shell.get().chats;
	shell.subscribe(() => {
		const now = shell.get().chats;
		if (now !== chats) {
			chats = now;
			void loadAssistant();
		}
		readWhileShown();
	});
	inbox.subscribe(readWhileShown);
	assistant.subscribe(readWhileShown);
	document.addEventListener('visibilitychange', readWhileShown);
	// Whether QQ is connected, kept fresh while the page is shown; and when the window comes back.
	window.setInterval(() => {
		if (assistantShown() && document.visibilityState === 'visible') void loadAssistant();
	}, 30_000);
	window.addEventListener('focus', () => void loadAssistant());
}
