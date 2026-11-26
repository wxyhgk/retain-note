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

/** 文件检查 (server/files/files-check.mjs): files of the pages' img/ and assets/ nothing points at, and what is pointed at but not there. */
export type UnusedFile = { slug: string; title: string; path: string; size: number; modified: number };
export type MissingFile = { slug: string; title: string; path: string; kind: string; count: number };
export type FilesCheck = { pages: number; files: number; unused: UnusedFile[]; missing: MissingFile[] };

export function checkFiles(): Promise<FilesCheck> {
	return request('/api/retainnote/upkeep/files');
}

/** 存储占用 (server/system/storage-use.mjs): the space taken, by kind, and the biggest files. */
export type StorageKind = 'pages' | 'attachments' | 'history' | 'chats' | 'apps' | 'repos' | 'trash' | 'notes-cache' | 'drive-text' | 'code-cache';
export type StorageUse = {
	total: number;
	files: number;
	kinds: Array<{ kind: StorageKind; size: number; files: number }>;
	biggest: Array<{ kind: StorageKind; path: string; size: number }>;
	cut: boolean;
};

export function storageUse(): Promise<StorageUse> {
	return request('/api/retainnote/upkeep/storage');
}
