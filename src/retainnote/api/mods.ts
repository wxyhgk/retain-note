import { jsonOptions, request } from './http.ts';

/** A file of a mod changed: added, changed, taken away. */
export type ModChangedFile = { path: string; status: 'added' | 'changed' | 'deleted' };
export type ModCompileError = { text: string; file: string | null; line: number | null; column: number | null };

/** A mod (改装) as the server has it (server/mods/mods.mjs `list`). */
export type ModEntry = {
	name: string;
	description: string | null;
	enabled: boolean;
	/** Its latest version (null: changed by hand, not kept yet). */
	version: number | null;
	/** Its files' fingerprint: the module the page imports. */
	hash: string;
	files: string[];
	compile: { ok: boolean; errors: ModCompileError[] } | null;
	page: { state: string; error: string | null } | null;
	errors: Array<{ at: string; error: string | null; where: string | null }>;
};

export type ModChange = { name: string; version: number | null; before: number | null; changed: ModChangedFile[]; compile: { ok: boolean; errors: ModCompileError[] } | null };

export async function listMods(): Promise<ModEntry[]> {
	return (await request<{ mods: ModEntry[] }>('/api/retainnote/mods')).mods;
}

/** Writes files of a mod (null: one taken away); `replace`, the others taken away. */
export function writeMod(name: string, files: Record<string, string | null>, options: { replace?: boolean; note?: string } = {}): Promise<ModChange> {
	return request<ModChange>(`/api/retainnote/mods/${encodeURIComponent(name)}`, jsonOptions('PUT', { files, ...options }));
}

/** Undoes a mod's latest change, or puts back version `version` (0: as before it was made). */
export function undoMod(name: string, version?: number): Promise<ModChange> {
	return request<ModChange>(`/api/retainnote/mods/${encodeURIComponent(name)}/undo`, jsonOptions('POST', version === undefined ? {} : { version }));
}

export function setModEnabled(name: string, enabled: boolean): Promise<{ name: string; enabled: boolean }> {
	return request(`/api/retainnote/mods/${encodeURIComponent(name)}/enabled`, jsonOptions('PUT', { enabled }));
}

/** A conversation's card of a mod changed (`mod-change`), undone: the mod as it was before that change. */
export function undoModChange(conversation: string, item: string): Promise<ModChange> {
	return request<ModChange>('/api/retainnote/mods/changes/undo', jsonOptions('POST', { conversation, item }));
}

/** Where the page imports a mod from: its files' fingerprint in the address, a new one each change. */
export const modModuleUrl = (name: string, hash: string): string => `/api/retainnote/mods/${encodeURIComponent(name)}/module/${encodeURIComponent(hash)}`;

/** How the page loaded a mod, or what went wrong as one drew or ran (`state: 'error'`). */
export function reportMod(report: { name: string; hash: string; state: string; error?: string | null; where?: string | null }): Promise<unknown> {
	return request('/api/retainnote/mods/report', jsonOptions('POST', report)).catch(() => null);
}

/** What the page shows now, by its slots (the UI map an AI reads). */
export function reportUiMap(map: { slots: unknown[]; page?: string; lookedAt?: number }): Promise<unknown> {
	return request('/api/retainnote/mods/ui-map', jsonOptions('PUT', map)).catch(() => null);
}
