import { jsonOptions, request } from './http.ts';

/**
 * 记忆 (server/routes/memory.mjs): the folder the AIs remember in across conversations (server/ai/agent-memory.mjs),
 * and 整理记忆, the changes proposed to it each night (server/ai/memory-dream.mjs).
 */

export type MemoryFile = { path: string; size: number; updated: string };

export function listMemoryFiles(): Promise<{ files: MemoryFile[] }> {
	return request('/api/retainnote/memory/files');
}

/** A file's text (null: there is none). */
export function readMemoryFile(path: string): Promise<{ path: string; text: string | null }> {
	return request(`/api/retainnote/memory/file?path=${encodeURIComponent(path)}`);
}

/** A file written; `base`, the text it was read as (null: a new file): changed meanwhile, refused (409). */
export function writeMemoryFile(path: string, text: string, base: string | null): Promise<{ path: string; text: string }> {
	return request('/api/retainnote/memory/file', jsonOptions('PUT', { path, text, base }));
}

export function removeMemoryFile(path: string): Promise<{ path: string }> {
	return request(`/api/retainnote/memory/file?path=${encodeURIComponent(path)}`, { method: 'DELETE' });
}

export type DreamProposal = {
	id: string;
	file: string;
	action: 'replace' | 'add' | 'delete';
	/** The lines it replaces or deletes, as they are in the file. */
	old: string;
	new: string;
	why: string;
	/** The conversation (`chat-…`) or the note (`note:<slug>`) its evidence is from (`memory`: the memory itself, for a tidy-up). */
	source: string;
	evidence: string;
	created: number;
};

export type DreamRun = {
	started: number;
	ended: number | null;
	trigger: 'schedule' | 'manual';
	status: 'running' | 'proposed' | 'nothing-new' | 'nothing-found' | 'failed';
	/** The conversations read. */
	read: number;
	/** The notes read (changed since the run before; runs before notes were read have none). */
	notes?: number;
	proposed: number;
	error: string;
};

export type DreamShown = { on: boolean; model: { service: string; model: string } | null; running: boolean; lastRun: DreamRun | null; proposals: DreamProposal[] };

export function memoryDream(): Promise<DreamShown> {
	return request('/api/retainnote/memory/dream');
}

export function saveMemoryDream(on: boolean): Promise<DreamShown> {
	return request('/api/retainnote/memory/dream', jsonOptions('PUT', { on }));
}

/** 现在整理: begun, not waited for (`running` till it is over). */
export function runMemoryDream(): Promise<DreamShown> {
	return request('/api/retainnote/memory/dream/run', jsonOptions('POST', {}));
}

/** A proposal 同意 (applied to its file) or 不要; one whose lines are gone meanwhile is dropped, refused (409). */
export function answerProposal(id: string, accept: boolean): Promise<{ id: string; accepted: boolean; file?: string }> {
	return request(`/api/retainnote/memory/dream/proposals/${encodeURIComponent(id)}`, jsonOptions('POST', { accept }));
}

/** Whether the AIs are told of the memory and what they write into it is listed (设置 › AI › 记忆). */
export function memoryState(): Promise<{ on: boolean }> {
	return request('/api/retainnote/memory/state');
}

export function saveMemoryState(on: boolean): Promise<{ on: boolean }> {
	return request('/api/retainnote/memory/state', jsonOptions('PUT', { on }));
}

/** One entry (its line as it is now) changed into `to`, or taken out (null); changed meanwhile, refused (409). */
export function changeMemoryEntry(path: string, line: string, to: string | null): Promise<{ path: string; text: string }> {
	return request('/api/retainnote/memory/entry', jsonOptions('POST', { path, line, to }));
}

/** An entry set aside (归档): out of its file, not told the AIs, kept to be put back. */
export function archiveMemoryEntry(path: string, line: string): Promise<{ path: string; line: string }> {
	return request('/api/retainnote/memory/entry/archive', jsonOptions('POST', { path, line }));
}

export type ArchivedEntry = { raw: string; line: string; from: string; day: string };

export function archivedMemory(): Promise<{ entries: ArchivedEntry[] }> {
	return request('/api/retainnote/memory/archived');
}

/** An entry set aside, put back at the end of the file it was in. */
export function restoreMemoryEntry(raw: string): Promise<{ path: string; line: string }> {
	return request('/api/retainnote/memory/archived/restore', jsonOptions('POST', { raw }));
}

/** Who made a change: the AI in a conversation, 整理, 记住这条？, the author, 撤销 of another. */
export type MemoryChangeBy = 'ai' | 'tidy' | 'remember' | 'you' | 'undo';

export type MemoryChange = { id: string; at: number; by: MemoryChangeBy; conversation: string | null; path: string; added: string[]; removed: string[]; undone: boolean; undoes?: string; canUndo: boolean };

/** 改动记录, the latest first. */
export function memoryHistory(): Promise<{ changes: MemoryChange[] }> {
	return request('/api/retainnote/memory/history');
}

/** A change undone; its file changed since: refused (409), unless `force`. */
export function undoMemoryChange(id: string, force = false): Promise<{ id: string; path: string }> {
	return request(`/api/retainnote/memory/history/${encodeURIComponent(id)}/undo`, jsonOptions('POST', { force }));
}
