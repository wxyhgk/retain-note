import { jsonOptions, request } from './http.ts';

/**
 * 对话的整理 (server/routes/library.mjs, ai/chat-library.mjs): the folders of the AI panel's conversations, and how each
 * conversation is placed (its folder, pinned, archived, and who put it there: the author, or the AI that files them).
 */

/** A folder of conversations; `parent`, the folder it is in (null at the top). */
export type ChatFolder = { id: string; name: string; parent: string | null; pinned?: boolean; archived?: boolean; created: number; order?: number };

/** Where a conversation is: `by`, who put it in its folder (or archived it); `was`, where it was before the AI moved it. */
export type ChatPlaced = {
	folder?: string | null;
	pinned?: boolean;
	archived?: boolean;
	by?: 'you' | 'ai';
	was?: { folder: string | null; archived: boolean } | null;
	at?: number;
	/** 先问我 (设置 › AI › 对话整理): where the AI would put it, waiting for 放进 or 不用 (server/ai/chat-filing.mjs). */
	suggest?: { folder?: string; newFolder?: { name: string; parent: string | null }; why: string; at: number };
	/** The 助手's conversation (server/notify/assistant.mjs; `qq` before 2026-12-04): listed apart, not in AI 问答's list. */
	channel?: 'assistant' | 'qq';
};

export type ChatLibraryShown = { folders: ChatFolder[]; chats: Record<string, ChatPlaced> };

/** What a conversation (or several) is given: a folder (null: out of any), pinned, archived. */
export type PlaceChange = { folder?: string | null; pinned?: boolean; archived?: boolean };

export function readChatLibrary(): Promise<ChatLibraryShown> {
	return request('/api/retainnote/library');
}

/** A folder made under `parent` (null: at the top). */
export function addChatFolder(name: string, parent: string | null = null): Promise<ChatFolder> {
	return request('/api/retainnote/library/folders', jsonOptions('POST', { name, parent }));
}

/** A folder renamed, moved under another (`parent`, null: to the top), pinned or archived. */
export function changeChatFolder(id: string, change: { name?: string; parent?: string | null; pinned?: boolean; archived?: boolean }): Promise<ChatFolder> {
	return request(`/api/retainnote/library/folders/${encodeURIComponent(id)}`, jsonOptions('PUT', change));
}

/** A folder taken out: what was in it goes up to where it was; no conversation is deleted. */
export async function removeChatFolder(id: string): Promise<void> {
	await request(`/api/retainnote/library/folders/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** Conversations placed (by the author). */
export async function placeChats(ids: string[], change: PlaceChange): Promise<void> {
	await request('/api/retainnote/library/place', jsonOptions('POST', { ids, ...change }));
}

/** What the AI did to a conversation's place undone: back where it was. */
export async function undoAiPlace(id: string): Promise<void> {
	await request(`/api/retainnote/library/chats/${encodeURIComponent(id)}/undo`, jsonOptions('POST', {}));
}
