import { jsonOptions, request } from './http.ts';

/** The project's plugins' API (plugins/*\/server.mjs), under /api/retainnote/plugins/: `ctx.retainnote.api` in their retainnote.ts. */
export const pluginApi = {
	get: <T>(path: string) => request<T>(`/api/retainnote/plugins${path}`),
	post: <T>(path: string, body: unknown = {}) => request<T>(`/api/retainnote/plugins${path}`, jsonOptions('POST', body)),
	put: <T>(path: string, body: unknown) => request<T>(`/api/retainnote/plugins${path}`, jsonOptions('PUT', body)),
};

/** One of the project's plugins (plugins/<id>/): the environments it is in, whether it is on in the RetainNote, how its server side is doing. */
export type PluginEntry = {
	id: string;
	entries: Array<'build.mjs' | 'page.ts' | 'retainnote.ts' | 'server.mjs'>;
	enabled: boolean;
	server: { state: 'off' | 'active' | 'waiting' | 'failed'; error?: string } | null;
};

export async function listPlugins(): Promise<PluginEntry[]> {
	return (await request<{ plugins: PluginEntry[] }>('/api/retainnote/plugins')).plugins;
}

/** Turns a plugin on or off in the RetainNote (and on its server); resolves with them all. */
export async function setPluginEnabled(id: string, enabled: boolean): Promise<PluginEntry[]> {
	return (await request<{ plugins: PluginEntry[] }>('/api/retainnote/plugins', jsonOptions('PUT', { id, enabled }))).plugins;
}

type CapabilityPackages = {
	packages: Array<{ id: string; version: number; enabled: boolean }>;
	canManage: boolean;
};

export function listCapabilityPackages(): Promise<CapabilityPackages> {
	return request<CapabilityPackages>('/api/retainnote/capability-packages');
}

export function setCapabilityPackageEnabled(id: string, enabled: boolean): Promise<CapabilityPackages> {
	return request<CapabilityPackages>('/api/retainnote/capability-packages', jsonOptions('PUT', { id, enabled }));
}
