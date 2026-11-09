import { t } from '@blog/i18n/index.mjs';

/**
 * Notion's API as the connector uses it, with an internal integration's key: the pages and databases shared with it,
 * their blocks, pages made and changed, blocks added and taken away, files sent up. Requests go one after another, a
 * third of a second apart (Notion takes about three a second), and once more after a while when it says too many.
 */

export const NOTION_VERSION = '2022-06-28';
const SPACING = 340;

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
	if (status === 401 || code === 'unauthorized') return new NotionError(t('Notion 不认这个密钥：在设置 › Notion 里换一个'), 401, 'unauthorized');
	if (status === 404 || code === 'object_not_found') return new NotionError(t('Notion 里找不到它：要先在 Notion 里把这一页分享给集成（页面右上角 ⋯ › 连接）'), 404, 'not-found');
	if (code === 'restricted_resource') return new NotionError(t('集成没有这个权限：在 Notion 的集成设置里打开读取、更新、插入内容'), 403, code);
	return new NotionError(t('Notion：{message}', { message: body?.message ?? String(status) }), status >= 500 ? 502 : 400, code);
}

export class NotionApi {
	/**
	 * @param {{ token: string, base?: string, fetch?: typeof fetch, spacing?: number, wait?: (ms: number) => Promise<void> }} options
	 */
	constructor({ token, base = 'https://api.notion.com/v1', fetch: send = globalThis.fetch, spacing = SPACING, wait = (ms) => new Promise((done) => setTimeout(done, ms)) }) {
		if (!token) throw new NotionError(t('还没有 Notion 的密钥：在设置 › Notion 里填'), 400, 'no-token');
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

	/** A file sent up to Notion, to be shown by a block that names it (by its id) within the hour. */
	async upload(name, type, bytes) {
		const made = await this.request('POST', '/file_uploads', { filename: name, content_type: type });
		const form = new FormData();
		form.append('file', new Blob([bytes], { type }), name);
		await this.request('POST', `/file_uploads/${made.id}/send`, undefined, { form });
		return { id: made.id };
	}
}
