import { jsonOptions, request } from './http.ts';

/** 按意思搜 (server/routes/semantic.mjs): its settings, how far indexing is, the index made again, a search. */

/** The vector model of 设置 › AI › 按意思搜: never the key itself, only whether one is saved. */
export type SemanticSettingsShown = { baseUrl: string; model: string; configured: boolean; keySaved: boolean };

/** How far indexing is: off (no model set), idle, indexing (`done` of `total` sources); the last pass's error. */
export type SemanticProgress = { state: 'off' | 'idle' | 'indexing'; done: number; total: number; error: string | null };

/** Whether a model is set and the index can be opened, how far indexing is, how much is indexed. */
export type SemanticStatus = SemanticProgress & { configured: boolean; available: boolean; model: string; sources: number; chunks: number; failed: number; firstError: string | null };

/** A passage found: a page (and its heading), a drive file, or a conversation; its words. */
export type SemanticHit = {
	kind: 'page' | 'drive' | 'chat';
	slug?: string;
	path?: string;
	chat?: string;
	title: string;
	heading: string;
	headingPath: string;
	passage: string;
	score: number;
};

export type SemanticFound = { configured: boolean; indexing: boolean; done: number; total: number; results: SemanticHit[] };

export function semanticSettings(): Promise<SemanticSettingsShown> {
	return request('/api/retainnote/semantic/settings');
}

/** Changes the settings; `apiKey: ''` forgets a saved key, and leaving it out keeps it. */
export function saveSemanticSettings(change: { baseUrl?: string; model?: string; apiKey?: string }): Promise<SemanticSettingsShown> {
	return request('/api/retainnote/semantic/settings', jsonOptions('PUT', change));
}

export function semanticStatus(): Promise<SemanticStatus> {
	return request('/api/retainnote/semantic/status');
}

/** Everything indexed again from the start. */
export function rebuildSemantic(): Promise<SemanticStatus> {
	return request('/api/retainnote/semantic/rebuild', jsonOptions('POST', {}));
}

export function searchMeaning(query: string, signal?: AbortSignal): Promise<SemanticFound> {
	return request(`/api/retainnote/semantic/search?${new URLSearchParams({ q: query })}`, { signal });
}
