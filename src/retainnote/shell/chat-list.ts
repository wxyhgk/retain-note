import { t } from '@blog/i18n/index.mjs';
import type { Conversation } from '@blog/agent-protocol/conversation.ts';
import { deleteConversation, listConversations, liveConversations, renameConversation } from '../api/conversations';
import { addChatFolder, changeChatFolder, placeChats, readChatLibrary, removeChatFolder, undoAiPlace, type ChatFolder, type PlaceChange } from '../api/library';
import { spokenAt } from './chat-shelf';
import { markSeen } from './chat-seen';
import { mergeLive } from './chat-status';
import { shell } from './shell-state';

/** What the left column's 对话 needs of the RetainNote around it. */
export type ChatListHost = {
	/** The conversation `id` is gone (deleted): when it is the one shown, another is. */
	removed(id: string): void;
	/** The conversation `id` named anew: the panel showing it says so. */
	renamed?(id: string, title: string): void;
	toast(message: string): void;
};

/** How long what was done can be undone (删除, 归档), said at the foot of the list. */
export const UNDO_MS = 6000;
/** How often those in memory are asked for how they are: one at work or waiting, often; else now and then. */
const LIVE_BUSY_MS = 2500;
const LIVE_IDLE_MS = 12_000;

/**
 * The left column's 对话 (AI 问答): the conversations kept in chats/ (spoken to, or begun here), and their folders
 * (对话的整理, chats/library.json), read for the shell to list (shell/ChatList.tsx); a conversation renamed or deleted,
 * folders made, changed and taken out, conversations put in them, pinned, archived. Each read anew after.
 */
export function createChatList(host: ChatListHost) {
	const said = (error: unknown, fallback: string) => host.toast(error instanceof Error ? error.message : fallback);

	/**
	 * Deleted, as t3code's sidebar does it (apps/web/src/components/sidebar/SidebarThreadUndoNotice.tsx, MIT): gone from
	 * the list at once, 撤销 at its foot for UNDO_MS; only then deleted on the server. Left (the page reloaded, closed)
	 * before then, it is not deleted: never lost without the chance to undo it.
	 */
	const deleting = new Map<string, Conversation>();
	/** Those deleted together, the timer that deletes them on the server. */
	let pendingDelete: { ids: string[]; timer: ReturnType<typeof setTimeout> } | null = null;
	const listedNow = (chats: Conversation[]) => chats.filter((chat) => !deleting.has(chat.id));
	/** Those waiting to be deleted, deleted now on the server (one after another), the list read once after. */
	async function deleteNow(): Promise<void> {
		const pending = pendingDelete;
		if (!pending) return;
		pendingDelete = null;
		clearTimeout(pending.timer);
		if (shell.get().chatUndo?.key === `delete:${pending.ids.join(',')}`) shell.set({ chatUndo: null });
		for (const id of pending.ids) {
			if (!deleting.has(id)) continue;
			try {
				await deleteConversation(id);
			} catch (error) {
				said(error, t('没能删除'));
			}
			deleting.delete(id);
		}
		await refresh();
	}
	function remove(entries: Conversation | Conversation[]): void {
		const gone = (Array.isArray(entries) ? entries : [entries]).filter((entry) => !deleting.has(entry.id));
		if (!gone.length) return;
		// Those deleted before, still undoable: deleted now (what was done last can be undone).
		void deleteNow();
		const ids = gone.map((entry) => entry.id);
		for (const entry of gone) deleting.set(entry.id, entry);
		pendingDelete = { ids, timer: setTimeout(() => void deleteNow(), UNDO_MS) };
		shell.set({ chats: listedNow(shell.get().chats ?? []) });
		const shown = shell.get().chat;
		if (shown && ids.includes(shown)) host.removed(shown);
		const text = gone.length > 1 ? t('删除了 {count} 个对话', { count: gone.length }) : t('删除了「{title}」', { title: gone[0]!.title || t('新对话') });
		offerUndo(`delete:${ids.join(',')}`, text, () => {
			if (pendingDelete?.ids === ids) {
				clearTimeout(pendingDelete.timer);
				pendingDelete = null;
			}
			for (const id of ids) deleting.delete(id);
			void refresh();
		});
	}

	/** Something done that can be undone, said at the list's foot for UNDO_MS (the latest only). */
	let undoTimer: ReturnType<typeof setTimeout> | null = null;
	function offerUndo(key: string, text: string, undo: () => void): void {
		if (undoTimer) clearTimeout(undoTimer);
		shell.set({
			chatUndo: {
				key,
				text,
				undo: () => {
					if (undoTimer) clearTimeout(undoTimer);
					undoTimer = null;
					shell.set({ chatUndo: null });
					undo();
				},
			},
		});
		undoTimer = setTimeout(() => {
			undoTimer = null;
			if (shell.get().chatUndo?.key === key) shell.set({ chatUndo: null });
		}, UNDO_MS);
	}

	/** 重命名 (typed in place in the list): the author's name for it, kept (the AI's own title no longer put over it). */
	async function rename(entry: Conversation, typed: string): Promise<void> {
		const title = typed.trim();
		if (!title || title === entry.title) return;
		try {
			await renameConversation(entry.id, title);
			host.renamed?.(entry.id, title);
			await refresh();
		} catch (error) {
			said(error, t('没能改名'));
		}
	}

	async function refresh(): Promise<void> {
		try {
			const [listed, library] = await Promise.all([listConversations(), readChatLibrary().catch(() => shell.get().chatLibrary)]);
			shell.set({ chats: listedNow(listed.conversations.filter((entry) => entry.onPage)), chatLibrary: library });
		} catch {
			// Shown as it was.
		}
	}

	/** The folders read again (changed here, or told by the server): one read at a time, one more after if asked meanwhile. */
	let reading: Promise<void> | null = null;
	let again = false;
	/** Conversations placed and not listed, the list read anew for once each (one deleted, or never spoken in, stays so). */
	const lookedFor = new Set<string>();
	function refreshLibrary(): Promise<void> {
		if (reading) {
			again = true;
			return reading;
		}
		reading = (async () => {
			do {
				again = false;
				try {
					const library = await readChatLibrary();
					shell.set({ chatLibrary: library });
					// A conversation placed that the list has not got (QQ's, made from the phone): the list read anew, once for it.
					const known = new Set((shell.get().chats ?? []).map((entry) => entry.id));
					const unknown = Object.keys(library.chats).filter((id) => !known.has(id) && !lookedFor.has(id));
					if (unknown.length) {
						for (const id of unknown) lookedFor.add(id);
						await refresh();
					}
				} catch {
					// Shown as it was.
				}
			} while (again);
			reading = null;
		})();
		return reading;
	}

	/** `change` asked of the server, then the folders read again; refused: said. Whether it was done. */
	async function changing(change: () => Promise<unknown>, fallback: string): Promise<boolean> {
		try {
			await change();
			return true;
		} catch (error) {
			said(error, fallback);
			return false;
		} finally {
			await refreshLibrary();
		}
	}

	/**
	 * Those in memory asked for how they are now (at work, waiting for the author, how their last turn ended), again and
	 * again: the list's lines say it of conversations not open too. Often while one is at work, now and then otherwise;
	 * not while the page is out of sight. The one shown, its turn over, seen.
	 */
	let liveTimer: ReturnType<typeof setTimeout> | null = null;
	async function pollLive(): Promise<void> {
		liveTimer = null;
		let busy = false;
		if (typeof document === 'undefined' || document.visibilityState === 'visible') {
			try {
				const { conversations } = await liveConversations();
				const listed = shell.get().chats;
				if (listed) {
					const merged = mergeLive(listed, listedNow(conversations));
					if (merged.changed) shell.set({ chats: merged.chats });
					if (merged.unknown) await refresh();
				}
				busy = conversations.some((chat) => chat.state === 'running' || chat.state === 'starting');
				const shown = shell.get().chat;
				if (shown && document.hasFocus()) markSeen(shown);
			} catch {
				// The server away: asked again later.
			}
		}
		if (!stopped) liveTimer = setTimeout(() => void pollLive(), busy ? LIVE_BUSY_MS : LIVE_IDLE_MS);
	}
	let stopped = false;
	if (typeof document !== 'undefined') {
		liveTimer = setTimeout(() => void pollLive(), LIVE_BUSY_MS);
		document.addEventListener('visibilitychange', () => {
			if (document.visibilityState !== 'visible' || !liveTimer) return;
			clearTimeout(liveTimer);
			void pollLive();
		});
	}

	return {
		/** Asked no more for how they are (a test's list). */
		stop(): void {
			stopped = true;
			if (liveTimer) clearTimeout(liveTimer);
		},
		refresh,
		refreshLibrary,
		/** The conversation spoken in last (read anew); null when there is none. */
		async latest(): Promise<string | null> {
			await refresh();
			const chats = shell.get().chats ?? [];
			return chats.reduce<Conversation | null>((last, entry) => (!last || spokenAt(entry) > spokenAt(last) ? entry : last), null)?.id ?? null;
		},
		/** The conversation `id` as listed (null: not listed, or the list not read yet). */
		entry(id: string): Conversation | null {
			return shell.get().chats?.find((chat) => chat.id === id) ?? null;
		},
		/** The conversation shown (null: none), marked; what it did so far seen (no longer 做完了没看). */
		select(id: string | null): void {
			// The one left was being looked at till now: what it did meanwhile seen too.
			const was = shell.get().chat;
			if (was && was !== id) markSeen(was);
			shell.set({ chat: id });
			if (id) markSeen(id);
		},
		rename: (entry: Conversation, title: string) => void rename(entry, title),
		remove: (entries: Conversation | Conversation[]) => remove(entries),
		async addFolder(name: string, parent: string | null): Promise<ChatFolder | null> {
			let made: ChatFolder | null = null;
			await changing(async () => {
				made = await addChatFolder(name, parent);
			}, t('没能新建文件夹'));
			return made;
		},
		async changeFolder(id: string, change: Parameters<typeof changeChatFolder>[1]): Promise<void> {
			await changing(() => changeChatFolder(id, change), t('没能改文件夹'));
		},
		/** Folders taken out, asked first: what is in each goes up to where it was, nothing deleted. */
		async removeFolder(folders: ChatFolder | ChatFolder[]): Promise<void> {
			const all = Array.isArray(folders) ? folders : [folders];
			if (!all.length) return;
			const asked = all.length > 1 ? t('删除 {count} 个文件夹？\n里面的对话和文件夹会移到上一层，不会删掉任何对话。', { count: all.length }) : t('删除文件夹「{name}」？\n里面的对话和文件夹会移到上一层，不会删掉任何对话。', { name: all[0]!.name });
			if (!window.confirm(asked)) return;
			await changing(async () => {
				for (const folder of all) await removeChatFolder(folder.id);
			}, t('没能删除文件夹'));
		},
		async place(ids: string[], change: PlaceChange): Promise<void> {
			const done = await changing(() => placeChats(ids, change), t('没能移动对话'));
			// Archived: 撤销 at the list's foot a while (out of sight in 已归档 otherwise).
			if (done && change.archived === true) offerUndo(`archive:${ids.join(',')}`, ids.length > 1 ? t('归档了 {count} 个对话', { count: ids.length }) : t('归档了这个对话'), () => void changing(() => placeChats(ids, { archived: false }), t('没能撤销')));
		},
		async undoAi(id: string): Promise<void> {
			await changing(() => undoAiPlace(id), t('没能撤销'));
		},
	};
}
