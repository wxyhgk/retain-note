import { t } from '@blog/i18n/index.mjs';
import { trackWrite } from '../state/writes.ts';
import { WRITE_ORIGIN_HEADER } from '../disk-change.mjs';

// A different ID for each page, including detached windows. getRandomValues also works over local HTTP.
let writer: string | undefined;
function writeOrigin(): string {
	return writer ??= Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function isOwnWriter(origin: string | undefined): boolean {
	return writer !== undefined && writer === origin;
}

/**
 * How the RetainNote's page speaks to its server (`/api/retainnote/*`, src/retainnote/server/routes/): a request, its JSON answer,
 * the error it is refused with, a file sent. The other files of api/ are the requests, one per domain.
 */
/**
 * The AI's part of the server away for a moment (server/agent-process/launcher.mjs, its `code`): not started yet
 * (`ai-starting`, the server waited for it already), or being replaced: not reached (`ai-not-reached`: nothing of the
 * request got there) or no answer (`ai-no-answer`: it may have been taken); or another RetainNote's, open on the same
 * notes (`ai-taken`: this one has it once that is closed). Said gently (not the conversation's error).
 */
const AI_AWAY = new Set(['ai-starting', 'ai-taken', 'ai-not-reached', 'ai-no-answer']);
const awayWords = (code: string) =>
	code === 'ai-taken' ? t('AI 正被另一个打开的 RetainNote 使用（同一份笔记）。关掉那一个，这里几秒后会自动接上')
		: code === 'ai-starting' ? t('RetainNote 的 AI 部分还在启动，过一会儿再试')
			: t('RetainNote 的 AI 部分正在重启，过一会儿再试');

/** Whether `error` is the AI's part being away for a moment (AI_AWAY): tried again later, nothing taken away meanwhile. */
export const aiAway = (error: unknown): boolean => error instanceof RetainNoteApiError && AI_AWAY.has(error.code);

/** Waits before asking again while the AI's process is replaced (a few seconds, all told). */
export const AI_AGAIN_AFTER = [300, 700, 1500, 3000];

/** Asked again as it was, the AI's process being replaced: one never reached, or a read (a write may have been taken). */
function askAgain(code: string, options: RequestInit | undefined): boolean {
	if (options?.body instanceof ReadableStream) return false;
	const method = (options?.method ?? 'GET').toUpperCase();
	return code === 'ai-not-reached' || (code === 'ai-no-answer' && (method === 'GET' || method === 'HEAD'));
}

const pause = (ms: number, signal: AbortSignal | null | undefined) =>
	new Promise<void>((done, fail) => {
		if (signal?.aborted) return fail(signal.reason);
		const timer = setTimeout(done, ms);
		signal?.addEventListener('abort', () => (clearTimeout(timer), fail(signal.reason)), { once: true });
	});

/** A request to the RetainNote's server, its JSON answer; refused (or not reached): a RetainNoteApiError saying why. */
export async function request<T>(url: string, options?: RequestInit, readStream?: (response: Response) => Promise<T>): Promise<T> {
	for (let tries = 0; ; tries += 1) {
		try {
			return await requestOnce<T>(url, options, readStream);
		} catch (error) {
			if (!(error instanceof RetainNoteApiError) || tries >= AI_AGAIN_AFTER.length || !askAgain(error.code, options)) throw error;
			await pause(AI_AGAIN_AFTER[tries]!, options?.signal);
		}
	}
}

async function requestOnce<T>(url: string, options?: RequestInit, readStream?: (response: Response) => Promise<T>): Promise<T> {
	let response: Response;
	try {
		response = await fetch(url, options);
	} catch (error) {
		// Given up by the page itself (a search typed on): as it is.
		if (error instanceof DOMException && error.name === 'AbortError') throw error;
		// The connection itself gone ("Load failed", "Failed to fetch"): the server, not what was asked.
		throw new RetainNoteApiError(t('连不上 RetainNote 的服务器：它可能正在重启，过一会儿再试'), 0);
	}
	// A caller opting into a streamed answer still gets normal error decoding and safe retries.
	if (response.ok && readStream && response.headers.get('content-type')?.startsWith('application/x-ndjson')) return readStream(response);
	let data: T & { error?: string };
	try {
		data = await response.json();
	} catch {
		throw new RetainNoteApiError(response.ok ? t('服务器的回答读不懂') : t('服务器出错了（{status}）', { status: response.status }), response.status);
	}
	if (!response.ok) {
		const code = (data as { code?: string }).code ?? '';
		throw new RetainNoteApiError(AI_AWAY.has(code) ? awayWords(code) : data.error || t('请求失败'), response.status, code);
	}
	return data;
}

/** A request that changes pages or files watched under the articles folder. */
export function articleWriteRequest<T>(url: string, options: RequestInit): Promise<T> {
	const headers = new Headers(options.headers);
	headers.set(WRITE_ORIGIN_HEADER, writeOrigin());
	return trackWrite(() => request<T>(url, { ...options, headers }));
}

export class RetainNoteApiError extends Error {
	readonly status: number;
	/** Which refusal it is, when the server says (`changed`, `parent`). */
	readonly code: string;

	constructor(message: string, status: number, code = '') {
		super(message);
		this.name = 'RetainNoteApiError';
		this.status = status;
		this.code = code;
	}
}

/** A request sending `body` as JSON. */
export function jsonOptions(method: string, body: unknown): RequestInit {
	return {
		method,
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body),
	};
}

/** An action on an article: `/api/retainnote/articles/<slug>/<action>`. */
export const articleApi = (slug: string, action: string): string => `/api/retainnote/articles/${encodeURIComponent(slug)}/${action}`;

export type UploadOptions = {
	/** Folders a dropped folder brought along, made inside `folder` (`My Data/run 1`). */
	subfolder?: string;
	/** Overwrite a file of the same name instead of numbering the new one. */
	replace?: boolean;
	/** Bytes sent so far, for a progress display. */
	onProgress?: (loaded: number, total: number) => void;
};

/** A file sent to `url` (XMLHttpRequest: fetch cannot tell how much of an upload has gone). */
export function sendFile(url: string, file: File, options: UploadOptions, origin?: string): Promise<{ path: string; size: number }> {
	return new Promise((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		xhr.open('POST', url);
		xhr.setRequestHeader('Content-Type', 'application/octet-stream');
		if (origin) xhr.setRequestHeader(WRITE_ORIGIN_HEADER, origin);
		xhr.responseType = 'json';
		if (options.onProgress) xhr.upload.addEventListener('progress', (event) => options.onProgress!(event.loaded, event.total || file.size));
		xhr.addEventListener('load', () => {
			const data = (xhr.response ?? {}) as { path?: string; size?: number; error?: string };
			if (xhr.status >= 200 && xhr.status < 300) resolve(data as { path: string; size: number });
			else reject(new RetainNoteApiError(data.error || t('上传 {name} 失败', { name: file.name }), xhr.status));
		});
		xhr.addEventListener('error', () => reject(new RetainNoteApiError(t('上传 {name} 失败：连不上本地 RetainNote', { name: file.name }), 0)));
		xhr.send(file);
	});
}

/** An uploaded file saved under an article, and therefore observed by the article watcher. */
export function sendArticleFile(url: string, file: File, options: UploadOptions): Promise<{ path: string; size: number }> {
	return trackWrite(() => sendFile(url, file, options, writeOrigin()));
}
