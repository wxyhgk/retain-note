import type { PreviewChoice, PreviewEncoding } from '@blog/office/preview-text.mjs';
import { jsonOptions, request } from './http.ts';

/**
 * The files a conversation of the AI panel names, looked at in the panel (server/routes/chat-files.mjs; what may be read:
 * server/ai/chat-file-view.mjs): where the notes are, a file's text or a folder's entries, a picture, a PDF, a Word or
 * Excel file, Finder, its own app.
 */

/** Where the notes are on this machine (paths said from them), and the home folder (`~/…`). */
export type ChatFileRoots = { notes: string; blog: string; chats: string; home: string };

/** What the server read of a file: its text (`truncated`: only its start), a folder's entries, or what it is. */
type ChatFileBase = {
	path: string;
	shown: string;
	where: 'notes' | 'outside';
	size: number;
	modified: number;
	/** The page of the notes it is of (`path` 'index.md': the page itself). */
	page: { slug: string; path: string } | null;
	/** It can be opened with its own app (asked from this machine: not from another device, where it would open on the Mac). */
	opens: boolean;
};
export type ChatFile =
	| (ChatFileBase & { kind: 'text'; text: string; truncated: boolean; bytesRead: number; encoding: PreviewEncoding; marked: boolean })
	| (ChatFileBase & { kind: 'folder'; entries: Array<{ name: string; folder: boolean; size: number | null }>; more: number })
	| (ChatFileBase & { kind: 'image' })
	| (ChatFileBase & { kind: 'pdf' })
	/** A Word document or a workbook, drawn in the panel from its bytes (`chatFileRawUrl`). */
	| (ChatFileBase & { kind: 'office'; office: 'document' | 'sheet' })
	| (ChatFileBase & { kind: 'binary' });

const fileApi = (id: string, action: string, path: string) => `/api/retainnote/conversations/${encodeURIComponent(id)}/${action}?path=${encodeURIComponent(path)}`;

export function chatFileRoots(): Promise<ChatFileRoots> {
	return request('/api/retainnote/chat-files/roots');
}

/** `path` as the conversation `id` names it (absolute, from where it works, ~/…), read. */
export function readChatFile(id: string, path: string, encoding?: PreviewChoice): Promise<ChatFile> {
	return request(fileApi(id, 'file', path) + (encoding ? '&encoding=' + encodeURIComponent(encoding) : ''));
}

/** A picture, a PDF, a Word or Excel file, a CSV the conversation names, as itself. */
export function chatFileRawUrl(id: string, path: string): string {
	return fileApi(id, 'file/raw', path);
}

export function revealChatFile(id: string, path: string): Promise<{ path: string }> {
	return request(`/api/retainnote/conversations/${encodeURIComponent(id)}/file/reveal`, jsonOptions('POST', { path }));
}

/** Opened with the app the system opens it with (a PowerPoint in Keynote, say); only from this machine. */
export function openChatFile(id: string, path: string): Promise<{ path: string }> {
	return request(`/api/retainnote/conversations/${encodeURIComponent(id)}/file/open`, jsonOptions('POST', { path }));
}
