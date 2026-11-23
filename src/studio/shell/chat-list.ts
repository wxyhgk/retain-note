import { t } from '@blog/i18n/index.mjs';
import type { Conversation } from '@blog/agent-protocol/conversation.ts';
import { deleteConversation, listConversations, renameConversation } from '../api/conversations';
import { addChatFolder, changeChatFolder, placeChats, readChatLibrary, removeChatFolder, undoAiPlace, type ChatFolder, type PlaceChange } from '../api/library';
import { spokenAt } from './chat-shelf';
import { shell } from './shell-state';

/** What the left column's 对话 needs of the Studio around it. */
export type ChatListHost = {
	/** The conversation `id` is gone (deleted): when it is the one shown, another is. */
	removed(id: string): void;
	/** The conversation `id` named anew: the panel showing it says so. */
	renamed?(id: string, title: string): void;
	toast(message: string): void;
};

/**
 * The left column's 对话 (AI 问答): the conversations kept in chats/ (spoken to, or begun here), and their folders
 * (对话的整理, chats/library.json), read for the shell to list (shell/ChatList.tsx); a conversation renamed or deleted,
 * folders made, changed and taken out, conversations put in them, pinned, archived. Each read anew after.
 */
export function createChatList(host: ChatListHost) {
	const said = (error: unknown, fallback: string) => host.toast(error instanceof Error ? error.message : fallback);

	async function remove(entry: Conversation): Promise<void> {
		if (!window.confirm(t('删除对话「{title}」？\n它在 chats/ 里的记录会删掉，不能恢复。', { title: entry.title || t('新对话') }))) return;
		try {
			await deleteConversation(entry.id);
			host.removed(entry.id);
			await refresh();
		} catch (error) {
			said(error, t('没能删除'));
		}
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
			shell.set({ chats: listed.conversations.filter((entry) => entry.onPage), chatLibrary: library });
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

	return {
		refresh,
		refreshLibrary,
		/** The conversation spoken in last (read anew); null when there is none. */
		async latest(): Promise<string | null> {
			await refresh();
			const chats = shell.get().chats ?? [];
			return chats.reduce<Conversation | null>((last, entry) => (!last || spokenAt(entry) > spokenAt(last) ? entry : last), null)?.id ?? null;
		},
		/** The conversation shown (null: none), marked. */
		select(id: string | null): void {
			shell.set({ chat: id });
		},
		rename: (entry: Conversation, title: string) => void rename(entry, title),
		remove: (entry: Conversation) => void remove(entry),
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
		/** A folder taken out, asked first: what is in it goes up to where it was, nothing deleted. */
		async removeFolder(folder: ChatFolder): Promise<void> {
			if (!window.confirm(t('删除文件夹「{name}」？\n里面的对话和文件夹会移到上一层，不会删掉任何对话。', { name: folder.name }))) return;
			await changing(() => removeChatFolder(folder.id), t('没能删除文件夹'));
		},
		async place(ids: string[], change: PlaceChange): Promise<void> {
			await changing(() => placeChats(ids, change), t('没能移动对话'));
		},
		async undoAi(id: string): Promise<void> {
			await changing(() => undoAiPlace(id), t('没能撤销'));
		},
	};
}
