import { jsonOptions, request } from './http.ts';

/**
 * 记忆 (server/routes/memory.mjs): the folder the AIs remember in across conversations (server/ai/agent-memory.mjs),
 * and 整理记忆, the changes proposed to it each night (server/ai/memory-dream.mjs).
 */

export type MemoryFile = { path: string; size: number; updated: string };

export function listMemoryFiles(): Promise<{ files: MemoryFile[] }> {
	return request('/api/studio/memory/files');
}

/** A file's text (null: there is none). */
export function readMemoryFile(path: string): Promise<{ path: string; text: string | null }> {
	return request(`/api/studio/memory/file?path=${encodeURIComponent(path)}`);
}

/** A file written; `base`, the text it was read as (null: a new file): changed meanwhile, refused (409). */
export function writeMemoryFile(path: string, text: string, base: string | null): Promise<{ path: string; text: string }> {
	return request('/api/studio/memory/file', jsonOptions('PUT', { path, text, base }));
}

export function removeMemoryFile(path: string): Promise<{ path: string }> {
	return request(`/api/studio/memory/file?path=${encodeURIComponent(path)}`, { method: 'DELETE' });
}

export type DreamProposal = {
	id: string;
	file: string;
	action: 'replace' | 'add' | 'delete';
	/** The lines it replaces or deletes, as they are in the file. */
	old: string;
	new: string;
	why: string;
	/** The conversation its evidence is from (`memory`: the memory itself, for a tidy-up). */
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
	proposed: number;
	error: string;
};

export type DreamShown = { on: boolean; model: { service: string; model: string } | null; running: boolean; lastRun: DreamRun | null; proposals: DreamProposal[] };

export function memoryDream(): Promise<DreamShown> {
	return request('/api/studio/memory/dream');
}

export function saveMemoryDream(on: boolean): Promise<DreamShown> {
	return request('/api/studio/memory/dream', jsonOptions('PUT', { on }));
}

/** 现在整理: begun, not waited for (`running` till it is over). */
export function runMemoryDream(): Promise<DreamShown> {
	return request('/api/studio/memory/dream/run', jsonOptions('POST', {}));
}

/** A proposal 同意 (applied to its file) or 不要; one whose lines are gone meanwhile is dropped, refused (409). */
export function answerProposal(id: string, accept: boolean): Promise<{ id: string; accepted: boolean; file?: string }> {
	return request(`/api/studio/memory/dream/proposals/${encodeURIComponent(id)}`, jsonOptions('POST', { accept }));
}
