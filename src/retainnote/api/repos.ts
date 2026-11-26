import { jsonOptions, request } from './http.ts';

/** 代码仓库 (retainnote.repos.*): what the 小程序 asks, as the server answers it (src/retainnote/server/routes/repos.mjs). */
export const repos = {
	list: async (): Promise<unknown[]> => (await request<{ repositories: unknown[] }>('/api/retainnote/repos', { cache: 'no-store' })).repositories,
	found: async (): Promise<unknown[]> => (await request<{ found: unknown[] }>('/api/retainnote/repos/found', { cache: 'no-store' })).found,
	add: (path: string): Promise<unknown> => request('/api/retainnote/repos', jsonOptions('POST', { path })),
	create: (name: string, description: string): Promise<unknown> => request('/api/retainnote/repos', jsonOptions('POST', { name, description })),
	remove: async (id: string): Promise<boolean> => (await request<{ removed: boolean }>(`/api/retainnote/repos/${encodeURIComponent(id)}`, { method: 'DELETE' })).removed,
	tree: (id: string, dir: string): Promise<unknown> => request(`/api/retainnote/repos/${encodeURIComponent(id)}/tree?dir=${encodeURIComponent(dir)}`, { cache: 'no-store' }),
	file: (id: string, path: string): Promise<unknown> => request(`/api/retainnote/repos/${encodeURIComponent(id)}/file?path=${encodeURIComponent(path)}`, { cache: 'no-store' }),
};
