import { jsonOptions, request } from './http.ts';

/** 设置 › 维护 (server/routes/upkeep.mjs): 出错记录, 文件检查, 存储占用. */

/** One error a page told (server/system/page-errors.mjs), the same ones counted. */
export type PageError = {
	key: string;
	message: string;
	stack: string;
	kind: 'error' | 'rejection' | 'react' | 'start';
	where: string;
	page: string;
	agent: string;
	first: string;
	last: string;
	count: number;
};

export async function pageErrors(): Promise<PageError[]> {
	return (await request<{ errors: PageError[] }>('/api/retainnote/page-errors')).errors;
}

export function clearPageErrors(): Promise<unknown> {
	return request('/api/retainnote/page-errors', { method: 'DELETE' });
}
