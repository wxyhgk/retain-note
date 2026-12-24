import { articlePath } from '@blog/markdown/articles/article-references.mjs';
import { PUBLISHED_FOLDERS } from '@blog/markdown/articles/rules.mjs';
import type { ArticleFileEntry, TrashEntry } from '../types.ts';
import { retainnoteFileUrl } from '@blog/document/file-url.mjs';
import { articleApi, articleWriteRequest, jsonOptions, request, sendArticleFile, type UploadOptions } from './http.ts';

/** An article's own files (server/routes/article-files.mjs): listed, sent, moved, trashed, their earlier versions; the trash. */

/** What is in the trash, the latest first. */
export async function listTrash(): Promise<TrashEntry[]> {
	return (await request<{ entries: TrashEntry[] }>('/api/retainnote/trash')).entries;
}

/** Deletes something in the trash for good. */
export function purgeTrash(trashed: string): Promise<{ trashed: string }> {
	return request('/api/retainnote/trash/purge', jsonOptions('POST', { trashed }));
}

/** Where the RetainNote serves an article's files from: `<base>/img/a.png`. */
export function articleFilesUrl(slug: string): string {
	return `/api/retainnote/articles/${encodeURIComponent(slug)}/files`;
}

/**
 * Where to load a file the article links to (`./img/a.png`), when it is one
 * of its own published files; anything else is left as written.
 */
export function articleFileUrl(slug: string, src: string): string {
	const path = articlePath(src);
	const [root, ...rest] = path?.split('/') ?? [];
	if (!path || !PUBLISHED_FOLDERS.includes(root) || !rest.length) return src;
	return retainnoteFileUrl(slug, path);
}

/** The start of a file of the article (its first `bytes`, as text): enough to tell what wrote it. */
export async function articleFileHead(slug: string, path: string, bytes = 8192): Promise<string | null> {
	const response = await fetch(retainnoteFileUrl(slug, path), { headers: { Range: `bytes=0-${bytes - 1}` } });
	return response.ok ? (await response.text()).slice(0, bytes) : null;
}

export async function listArticleFiles(slug: string): Promise<ArticleFileEntry[]> {
	return (await request<{ entries: ArticleFileEntry[] }>(articleApi(slug, 'tree'))).entries;
}

/**
 * Puts a file into `folder`; a taken name gets a number (`a-1.png`) unless
 * `replace` is set. Sent with XMLHttpRequest, because fetch cannot tell how
 * much of an upload has gone.
 */
export function uploadArticleFile(slug: string, folder: string, file: File, options: UploadOptions = {}): Promise<{ path: string; size: number }> {
	const query = new URLSearchParams({ folder, name: file.name });
	if (options.subfolder) query.set('subfolder', options.subfolder);
	if (options.replace) query.set('replace', '1');
	return sendArticleFile(`${articleApi(slug, 'files')}?${query}`, file, options);
}

export type FileSnapshot = { text: string | null; revision: string; size: number };

/** Version and UTF-8 text (including its BOM) from the same open file. */
export function articleFileSnapshot(slug: string, path: string, history = false): Promise<FileSnapshot> {
	return request(`${articleApi(slug, 'file-snapshot')}?path=${encodeURIComponent(path)}&history=${Number(history)}`, { cache: 'no-store' });
}

/** Always conditional. Keep ordinary uploads, including explicit replace, separate. */
export function saveArticleFile(slug: string, path: string, text: string, expectedRevision: string): Promise<{ revision: string }> {
	const slash = path.lastIndexOf('/');
	const query = new URLSearchParams({ folder: path.slice(0, slash), name: path.slice(slash + 1), replace: '1', expectedRevision });
	return articleWriteRequest(`${articleApi(slug, 'files')}?${query}`, {
		method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: new TextEncoder().encode(text),
	});
}

export function createArticleFolder(slug: string, path: string): Promise<{ path: string }> {
	return articleWriteRequest(articleApi(slug, 'folders'), jsonOptions('POST', { path }));
}

/**
 * Renames or moves a file or folder. When the article refers to it, the
 * server rewrites those references too, but only if `expectedRevision` is
 * the article as it is on disk.
 */
export function moveArticleFile(
	slug: string,
	from: string,
	to: string,
	expectedRevision: string,
): Promise<{ path: string; revision: string; references: number; views: number }> {
	return articleWriteRequest(articleApi(slug, 'move'), jsonOptions('POST', { from, to, expectedRevision }));
}

/** Puts back a file `trashArticleFile` removed (`trashed`, as it returned), where it was. */
export function restoreArticleFile(slug: string, trashed: string): Promise<{ path: string }> {
	return articleWriteRequest(articleApi(slug, 'restore'), jsonOptions('POST', { trashed }));
}

export function trashArticleFile(slug: string, path: string): Promise<{ path: string; trashedTo: string; trashed: string }> {
	return articleWriteRequest(articleApi(slug, 'trash'), jsonOptions('POST', { path }));
}

/** An earlier version of a file of the article, kept before it was written over (file-history.mjs). */
export type FileVersion = { id: string; time: number; reason: 'replaced' | 'before-restore'; size: number };

export function articleFileHistory(slug: string, path: string): Promise<{ versions: FileVersion[] }> {
	return request(`${articleApi(slug, 'file-history')}?path=${encodeURIComponent(path)}`);
}

/** One version's text (null when it is not text, or too large to show). */
export function articleFileVersion(slug: string, id: string, path: string): Promise<{ text: string | null; size: number }> {
	return request(`${articleApi(slug, 'file-history')}/${encodeURIComponent(id)}?path=${encodeURIComponent(path)}`);
}

/** A version brought back over the file (what is there kept first). */
export function restoreArticleFileVersion(slug: string, id: string, path: string, expectedRevision: string): Promise<{ path: string }> {
	return articleWriteRequest(`${articleApi(slug, 'file-history')}/restore`, jsonOptions('POST', { id, path, expectedRevision }));
}

export type ExternalEditor = { id: string; name: string };

export async function externalEditors(): Promise<ExternalEditor[]> {
	return (await request<{ editors: ExternalEditor[] }>('/api/retainnote/external-editors', { cache: 'no-store' })).editors;
}

/** Opens with the chosen editor or, when omitted, the system's default program. */
export function openArticleFileInApp(slug: string, path: string, editor?: string): Promise<{ path: string }> {
	return request(articleApi(slug, 'open'), jsonOptions('POST', { path, editor }));
}

/** Shows the file in Finder (or the system's file manager); `''` is the article folder. */
export function revealArticleFile(slug: string, path: string): Promise<{ path: string }> {
	return request(articleApi(slug, 'reveal'), jsonOptions('POST', { path }));
}

/** Files of page `from` copied into page `slug`, for blocks pasted there: where each one is now. */
export async function copyPageFiles(slug: string, from: string, paths: readonly string[]): Promise<Record<string, string>> {
	return (await articleWriteRequest<{ placed: Record<string, string> }>(articleApi(slug, 'copy-files'), jsonOptions('POST', { from, paths }))).placed;
}

/** A picture on this machine (by its path, absolute or from blog/) copied into the article's img/; its path there. */
export function importPicture(slug: string, path: string): Promise<{ path: string; size: number }> {
	return articleWriteRequest(articleApi(slug, 'import-picture'), jsonOptions('POST', { path }));
}

/** A picture the article links to on the web, downloaded into its img/; its path there. */
export function saveWebPicture(slug: string, url: string): Promise<{ path: string; size: number }> {
	return articleWriteRequest(articleApi(slug, 'web-picture'), jsonOptions('POST', { url }));
}

export function importDriveFile(slug: string, from: string, folder: string): Promise<{ path: string; size: number }> {
	return articleWriteRequest(articleApi(slug, 'import'), jsonOptions('POST', { from, folder }));
}
