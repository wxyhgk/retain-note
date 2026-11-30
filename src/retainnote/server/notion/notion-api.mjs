import { open } from 'node:fs/promises';
import { t } from '@blog/i18n/index.mjs';

/**
 * Notion's API as the connector uses it, with an internal integration's key: the pages and databases shared with it,
 * their blocks, pages made and changed, blocks added and taken away, files sent up. Requests go one after another, a
 * third of a second apart (Notion takes about three a second), and once more after a while when it says too many.
 */

export const NOTION_VERSION = '2022-06-28';
const SPACING = 340;
/** Larger files go up in parts (Notion takes 20 MB at once), of 10 MB each as Notion suggests (5–20 MB, the last smaller). */
const SINGLE_PART = 20 * 1024 * 1024;
const PART = 10 * 1024 * 1024;

export class NotionError extends Error {
	constructor(message, statusCode = 502, code = '') {
		super(message);
		this.statusCode = statusCode;
		this.code = code;
	}
}

/** What Notion said went wrong, as the author is told it. */
function said(status, body) {
	const code = body?.code ?? '';
	if (status === 401 || code === 'unauthorized') return new NotionError(t('Notion 不认这个密钥：在 设置 › 连接 › Notion 里换一个'), 401, 'unauthorized');
	if (status === 404 || code === 'object_not_found') return new NotionError(t('Notion 里找不到它：要先在 Notion 里把这一页分享给集成（页面右上角 ⋯ › 连接）'), 404, 'not-found');
	if (code === 'restricted_resource') return new NotionError(t('集成没有这个权限：在 Notion 的集成设置里打开读取、更新、插入内容'), 403, code);
	return new NotionError(t('Notion：{message}', { message: body?.message ?? String(status) }), status >= 500 ? 502 : 400, code);
}

export class NotionApi {
	/**
	 * @param {{ token: string, base?: string, fetch?: typeof fetch, spacing?: number, wait?: (ms: number) => Promise<void> }} options
	 */
	constructor({ token, base = 'https://api.notion.com/v1', fetch: send = globalThis.fetch, spacing = SPACING, wait = (ms) => new Promise((done) => setTimeout(done, ms)) }) {
		if (!token) throw new NotionError(t('还没有 Notion 的密钥：在 设置 › 连接 › Notion 里填'), 400, 'no-token');
		this.token = token;
		this.base = base.replace(/\/+$/u, '');
		this.send = send;
		this.spacing = spacing;
		this.wait = wait;
		this.queue = Promise.resolve();
		this.last = 0;
	}

	/** One request, after those before it. */
	request(method, path, body, { form = null } = {}) {
		const run = this.queue.then(() => this.#request(method, path, body, form));
		this.queue = run.catch(() => {});
		return run;
	}

	async #request(method, path, body, form) {
		for (let attempt = 0; ; attempt += 1) {
			const gap = this.last + this.spacing - Date.now();
			if (gap > 0) await this.wait(gap);
			this.last = Date.now();
			let response;
			try {
				response = await this.send(`${this.base}${path}`, {
					method,
					headers: { Authorization: `Bearer ${this.token}`, 'Notion-Version': NOTION_VERSION, ...(form ? {} : { 'Content-Type': 'application/json' }) },
					body: form ?? (body === undefined ? undefined : JSON.stringify(body)),
				});
			} catch (error) {
				if (attempt < 2) continue;
				throw new NotionError(t('连不上 Notion：{error}', { error: error instanceof Error ? error.message : String(error) }));
			}
			if ((response.status === 429 || response.status >= 500) && attempt < 4) {
				const after = Number(response.headers.get('retry-after'));
				await this.wait(Number.isFinite(after) && after > 0 ? after * 1000 : 1000 * 2 ** attempt);
				continue;
			}
			const answer = await response.json().catch(() => null);
			if (!response.ok) throw said(response.status, answer);
			return answer;
		}
	}

	/** Every result of a listing Notion gives a part at a time. */
	async all(method, path, body = {}) {
		const results = [];
		let cursor;
		do {
			const page = method === 'GET'
				? await this.request('GET', `${path}${path.includes('?') ? '&' : '?'}page_size=100${cursor ? `&start_cursor=${encodeURIComponent(cursor)}` : ''}`)
				: await this.request(method, path, { ...body, page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
			results.push(...(page?.results ?? []));
			cursor = page?.has_more ? page.next_cursor : undefined;
		} while (cursor);
		return results;
	}

	me() {
		return this.request('GET', '/users/me');
	}

	/** Pages and databases shared with the integration whose titles have `query` (all, with none). */
	async search(query) {
		const page = await this.request('POST', '/search', { query, page_size: 50, sort: { direction: 'descending', timestamp: 'last_edited_time' } });
		return page?.results ?? [];
	}

	page(id) {
		return this.request('GET', `/pages/${id}`);
	}

	database(id) {
		return this.request('GET', `/databases/${id}`);
	}

	queryDatabase(id) {
		return this.all('POST', `/databases/${id}/query`);
	}

	children(id) {
		return this.all('GET', `/blocks/${id}/children`);
	}

	/** A page's blocks, each with what is in it (`children`): not into its sub-pages and databases, which are pages of their own. */
	async blockTree(id) {
		const blocks = await this.children(id);
		for (const block of blocks) {
			if (block.has_children && block.type !== 'child_page' && block.type !== 'child_database') block.children = await this.blockTree(block.id);
		}
		return blocks;
	}

	createPage(body) {
		return this.request('POST', '/pages', body);
	}

	updatePage(id, body) {
		return this.request('PATCH', `/pages/${id}`, body);
	}

	append(id, children) {
		return this.request('PATCH', `/blocks/${id}/children`, { children });
	}

	removeBlock(id) {
		return this.request('DELETE', `/blocks/${id}`);
	}

	/** How large a file Notion takes from this workspace (5 MB on a free plan, 5 GB on a paid one); null when it does not say. */
	async largestFile() {
		const me = await this.me();
		return me?.bot?.workspace_limits?.max_file_upload_size_in_bytes ?? null;
	}

	/**
	 * A file of this machine sent up to Notion, to be shown by a block that names it (by its id) within the hour: whole
	 * when small, else in parts read one at a time (never held whole).
	 * @param {{ name: string, type: string, path: string, size: number }} file
	 * @param {(sent: number) => void} [sentSoFar] told after each part how much has gone up
	 */
	async upload({ name, type, path, size }, sentSoFar = () => {}) {
		const parts = size > SINGLE_PART ? Math.ceil(size / PART) : 1;
		const made = await this.request('POST', '/file_uploads', parts > 1 ? { mode: 'multi_part', number_of_parts: parts, filename: name, content_type: type } : { filename: name, content_type: type });
		const handle = await open(path, 'r');
		try {
			for (let part = 1; part <= parts; part += 1) {
				const length = parts > 1 ? Math.min(PART, size - (part - 1) * PART) : size;
				const bytes = Buffer.alloc(length);
				const { bytesRead } = await handle.read(bytes, 0, length, (part - 1) * PART);
				const form = new FormData();
				form.append('file', new Blob([bytes.subarray(0, bytesRead)], { type }), name);
				if (parts > 1) form.append('part_number', String(part));
				await this.request('POST', `/file_uploads/${made.id}/send`, undefined, { form });
				sentSoFar(Math.min(size, part * PART));
			}
		} finally {
			await handle.close();
		}
		if (parts > 1) await this.request('POST', `/file_uploads/${made.id}/complete`);
		return { id: made.id };
	}
}
