import { t } from '@blog/i18n/index.mjs';
import { parseScienceResourceRef } from '../parsers/index.ts';
import { MAX_SCIENCE_FILE_BYTES, scienceFileText, scienceFileTooLarge } from '../parsers/resource-text.ts';

let resourceBaseUrl = '';
/** Where each picture's article has its files: another article may be the one shown by the time the picture is drawn. */
const baseUrlOf = new WeakMap<HTMLElement, string>();

export function setScienceResourceBaseUrl(baseUrl: string): void {
	resourceBaseUrl = baseUrl.replace(/\/+$/u, '');
}

/** Resolve a validated article-bundle path without ever accepting an absolute or parent path. */
export function resolveScienceResourceUrl(path: string, baseUrl = resourceBaseUrl): string {
	const resource = parseScienceResourceRef(`@file ${path}`);
	if (resource.kind !== 'file') throw new Error(t('科学资源路径无效'));
	if (!baseUrl) throw new Error(t('当前页面没有页面资源上下文'));
	const encodedPath = resource.path.slice(2).split('/').map(encodeURIComponent).join('/');
	return `${baseUrl}/${encodedPath}`;
}

/** `figure` is drawn from the files of the article shown now, whenever it comes to be drawn. */
export function keepScienceResourceBase(figure: HTMLElement): void {
	if (resourceBaseUrl) baseUrlOf.set(figure, resourceBaseUrl);
}

/**
 * The text of the article's file `figure` draws. Null once `figure` has left the page (its block changed, another
 * article shown): nothing is to be drawn. Throws, in the author's language, for a file that is missing, too large,
 * empty or not text.
 */
export async function fetchScienceResource(figure: HTMLElement, path: string): Promise<string | null> {
	const url = resolveScienceResourceUrl(path, baseUrlOf.get(figure));
	const abort = new AbortController();
	try {
		const response = await fetch(url, { credentials: 'same-origin', signal: abort.signal }).catch(() => {
			throw new Error(t('没能读取文件：连不上服务器'));
		});
		if (!figure.isConnected) return null;
		if (response.status === 404) throw new Error(t('找不到文件 {path}：它不在这个页面里', { path }));
		if (!response.ok) throw new Error(t('文件读取失败（HTTP {status}）', { status: response.status }));
		if (Number(response.headers.get('content-length')) > MAX_SCIENCE_FILE_BYTES) throw scienceFileTooLarge();
		// Counted as it comes: the length may not be said, or be that of the compressed file.
		const chunks: Uint8Array[] = [];
		let size = 0;
		const reader = response.body?.getReader();
		while (reader) {
			const { done, value } = await reader.read().catch(() => {
				throw new Error(t('文件没有读完：连接断了'));
			});
			if (!figure.isConnected) return null;
			if (done) break;
			size += value.length;
			if (size > MAX_SCIENCE_FILE_BYTES) throw scienceFileTooLarge();
			chunks.push(value);
		}
		const bytes = new Uint8Array(size);
		let at = 0;
		for (const chunk of chunks) {
			bytes.set(chunk, at);
			at += chunk.length;
		}
		return scienceFileText(bytes);
	} finally {
		abort.abort();
	}
}
