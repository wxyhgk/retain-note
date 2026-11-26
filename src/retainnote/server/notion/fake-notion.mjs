import { randomUUID } from 'node:crypto';

/**
 * A stand-in for Notion's API, for the tests (and the browser tests' RetainNote, `notion.api` in its settings): pages,
 * databases and their rows, blocks in them, files sent up and files to download, as a workspace holds them. Answers a
 * `fetch` the way the API does (fetch), or over HTTP (handle).
 */

const rich = (content) => [{ type: 'text', text: { content, link: null }, annotations: { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: 'default' }, plain_text: content, href: null }];

export class FakeNotion {
	constructor({ token = 'secret_test', base = 'https://notion.test/v1' } = {}) {
		this.token = token;
		this.base = base;
		/** id → page or database (Notion's objects). */
		this.objects = new Map();
		/** id → block. */
		this.blocks = new Map();
		/** parent id → its blocks' ids, in order. */
		this.childrenOf = new Map();
		/** Files that can be downloaded: address → bytes and type. */
		this.downloads = new Map();
		/** Files sent up: id → { name, type, bytes }. */
		this.uploads = new Map();
		this.requests = [];
		this.clock = Date.parse('2026-11-01T00:00:00Z');
		/** How large a file the workspace takes (a paid one's 5 GB). */
		this.largestFile = 5 * 1024 * 1024 * 1024;
	}

	#now() {
		this.clock += 60_000;
		return new Date(this.clock).toISOString();
	}

	/**
	 * A page in the workspace (under `parent`: a page's id, or a database's for a row).
	 * @param {{ title: string, parent?: string | null, database?: string | null, icon?: string, properties?: Record<string, any>, blocks?: any[] }} page
	 * @returns {any}
	 */
	addPage({ title, parent = null, database = null, icon = '', properties = {}, blocks = [] }) {
		const id = randomUUID();
		const page = {
			object: 'page',
			id,
			url: `https://www.notion.so/${id.replaceAll('-', '')}`,
			icon: icon ? { type: 'emoji', emoji: icon } : null,
			archived: false,
			in_trash: false,
			last_edited_time: this.#now(),
			parent: database ? { type: 'database_id', database_id: database } : parent ? { type: 'page_id', page_id: parent } : { type: 'workspace', workspace: true },
			properties: { [database ? '名称' : 'title']: { id: 'title', type: 'title', title: rich(title) }, ...properties }, // i18n-ignore: what a Chinese workspace names its title column
		};
		this.objects.set(id, page);
		if (parent) this.#addChild(parent, { id, type: 'child_page', has_children: true, child_page: { title } });
		this.addBlocks(id, blocks);
		return page;
	}

	/**
	 * @param {{ title: string, parent: string, properties: Record<string, any> }} database
	 * @returns {any}
	 */
	addDatabase({ title, parent, properties }) {
		const id = randomUUID();
		const database = { object: 'database', id, url: `https://www.notion.so/${id.replaceAll('-', '')}`, title: rich(title), icon: null, archived: false, last_edited_time: this.#now(), parent: { type: 'page_id', page_id: parent }, properties: { 名称: { id: 'title', type: 'title', title: {} }, ...properties } }; // i18n-ignore: what a Chinese workspace names its title column
		this.objects.set(id, database);
		this.#addChild(parent, { id, type: 'child_database', has_children: false, child_database: { title } });
		return database;
	}

	#addChild(parent, block) {
		this.blocks.set(block.id, { object: 'block', archived: false, ...block });
		if (!this.childrenOf.has(parent)) this.childrenOf.set(parent, []);
		this.childrenOf.get(parent).push(block.id);
	}

	/**
	 * Blocks put in `parent`, as the API takes them (what is in each in its own `children`).
	 * @param {string} parent
	 * @param {any[]} blocks
	 * @param {string | null} [after]
	 * @returns {any[]}
	 */
	addBlocks(parent, blocks, after = null) {
		const ids = [];
		for (const given of blocks) {
			const { type } = given;
			const { children = [], ...value } = given[type] ?? {};
			const id = randomUUID();
			const block = { object: 'block', id, type, has_children: children.length > 0, archived: false, [type]: value };
			this.blocks.set(id, block);
			if (!this.childrenOf.has(parent)) this.childrenOf.set(parent, []);
			const list = this.childrenOf.get(parent);
			const at = after ? list.indexOf(after) + 1 + ids.length : list.length;
			list.splice(at, 0, id);
			ids.push(id);
			if (children.length) this.addBlocks(id, children);
		}
		if (this.objects.has(parent)) this.objects.get(parent).last_edited_time = this.#now();
		return ids.map((id) => this.blocks.get(id));
	}

	/**
	 * The blocks in `parent`, as the API gives them, each with what is in it (`children`), not into sub-pages.
	 * @param {string} parent
	 * @returns {any[]}
	 */
	tree(parent) {
		return (this.childrenOf.get(parent) ?? []).map((id) => this.blocks.get(id)).filter((block) => !block.archived).map((block) => {
			const inner = block.type === 'child_page' || block.type === 'child_database' ? [] : this.tree(block.id);
			return inner.length ? { ...block, children: inner } : block;
		});
	}

	/** Someone changed the page in Notion. */
	touch(id) {
		this.objects.get(id).last_edited_time = this.#now();
	}

	/** Answers as `fetch` does. */
	fetch = async (url, init = {}) => {
		const address = String(url);
		const download = this.downloads.get(address);
		if (download) return new Response(download.bytes, { headers: { 'content-type': download.type } });
		if (!address.startsWith(this.base)) return new Response('not here', { status: 404 });
		const { status, body } = await this.answer(init.method ?? 'GET', address.slice(this.base.length), init.headers ?? {}, init.body);
		return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
	};

	async answer(method, path, headers, sent) {
		this.requests.push(`${method} ${path.split('?')[0]}`);
		const auth = headers.Authorization ?? headers.authorization;
		if (auth !== `Bearer ${this.token}`) return { status: 401, body: { object: 'error', code: 'unauthorized', message: 'API token is invalid.' } };
		const json = typeof sent === 'string' ? JSON.parse(sent) : null;
		const [route] = path.split('?');
		const query = new URLSearchParams(path.split('?')[1] ?? '');
		const parts = route.split('/').filter(Boolean);
		const missing = { status: 404, body: { object: 'error', code: 'object_not_found', message: 'Could not find it.' } };
		const list = (results) => ({ status: 200, body: { object: 'list', results, has_more: false, next_cursor: null } });
		if (route === '/users/me') return { status: 200, body: { object: 'user', name: 'RetainNote', bot: { workspace_name: '我的工作区', workspace_limits: { max_file_upload_size_in_bytes: this.largestFile } } } }; // i18n-ignore: the stand-in workspace's name
		if (route === '/search') {
			const words = String(json?.query ?? '');
			return list([...this.objects.values()].filter((thing) => !thing.archived && (thing.object === 'database' ? thing.title : Object.values(thing.properties).find((p) => p.type === 'title').title).map((part) => part.plain_text).join('').includes(words)));
		}
		if (parts[0] === 'pages' && parts.length === 1 && method === 'POST') {
			const title = json.properties.title.title.map((part) => part.text.content).join('');
			const page = this.addPage({ title, parent: json.parent.page_id, icon: json.icon?.emoji ?? '' });
			return { status: 200, body: page };
		}
		if (parts[0] === 'pages') {
			const page = this.objects.get(parts[1]);
			if (!page || page.object !== 'page') return missing;
			if (method === 'PATCH') {
				if (json.properties?.title) page.properties[Object.keys(page.properties).find((key) => page.properties[key].type === 'title')].title = rich(json.properties.title.title.map((part) => part.text.content).join(''));
				if (json.icon) page.icon = json.icon;
				page.last_edited_time = this.#now();
			}
			return { status: 200, body: page };
		}
		if (parts[0] === 'databases') {
			const database = this.objects.get(parts[1]);
			if (!database || database.object !== 'database') return database ? { status: 400, body: { object: 'error', code: 'validation_error', message: 'It is a page, not a database.' } } : missing;
			if (parts[2] === 'query') return list([...this.objects.values()].filter((thing) => thing.parent?.database_id === database.id));
			return { status: 200, body: database };
		}
		if (parts[0] === 'blocks' && parts[2] === 'children') {
			if (!this.objects.has(parts[1]) && !this.blocks.has(parts[1])) return missing;
			if (method === 'PATCH') {
				if (json.children.length > 100) return { status: 400, body: { object: 'error', code: 'validation_error', message: 'body.children.length should be ≤ 100' } };
				return list(this.addBlocks(parts[1], json.children, json.after ?? null));
			}
			void query;
			return list((this.childrenOf.get(parts[1]) ?? []).map((id) => this.blocks.get(id)).filter((block) => !block.archived));
		}
		if (parts[0] === 'blocks' && method === 'DELETE') {
			const block = this.blocks.get(parts[1]);
			if (!block) return missing;
			block.archived = true;
			if (block.type === 'child_page') this.objects.get(block.id).archived = true;
			return { status: 200, body: block };
		}
		if (parts[0] === 'file_uploads' && parts.length === 1) {
			const id = randomUUID();
			const multi = json.mode === 'multi_part';
			if (multi && !(json.number_of_parts >= 1)) return { status: 400, body: { object: 'error', code: 'validation_error', message: 'number_of_parts is required.' } };
			this.uploads.set(id, { name: json.filename, type: json.content_type, bytes: null, parts: multi ? json.number_of_parts : 0, sent: new Map(), status: 'pending' });
			return { status: 200, body: { object: 'file_upload', id, status: 'pending' } };
		}
		if (parts[0] === 'file_uploads' && parts[2] === 'send') {
			const upload = this.uploads.get(parts[1]);
			if (!upload || !(sent instanceof FormData)) return missing;
			const bytes = Buffer.from(await sent.get('file').arrayBuffer());
			const tooBig = { status: 400, body: { object: 'error', code: 'validation_error', message: 'Part is too large.' } };
			if (bytes.length > 20 * 1024 * 1024) return tooBig;
			if (!upload.parts) {
				upload.bytes = bytes;
				upload.status = 'uploaded';
			} else {
				const number = Number(sent.get('part_number'));
				if (!(number >= 1 && number <= upload.parts)) return { status: 400, body: { object: 'error', code: 'validation_error', message: 'part_number is wrong.' } };
				if (number < upload.parts && bytes.length < 5 * 1024 * 1024) return { status: 400, body: { object: 'error', code: 'validation_error', message: 'Part is too small.' } };
				upload.sent.set(number, bytes);
			}
			return { status: 200, body: { object: 'file_upload', id: parts[1], status: upload.status } };
		}
		if (parts[0] === 'file_uploads' && parts[2] === 'complete') {
			const upload = this.uploads.get(parts[1]);
			if (!upload) return missing;
			if (!upload.parts || upload.sent.size !== upload.parts) return { status: 400, body: { object: 'error', code: 'validation_error', message: 'Not every part was sent.' } };
			upload.bytes = Buffer.concat([...upload.sent.keys()].sort((a, b) => a - b).map((number) => upload.sent.get(number)));
			upload.status = 'uploaded';
			return { status: 200, body: { object: 'file_upload', id: parts[1], status: 'uploaded' } };
		}
		return missing;
	}
}

export { rich };
