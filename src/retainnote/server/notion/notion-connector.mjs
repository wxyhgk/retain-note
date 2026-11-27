import { randomUUID } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { Readable } from 'node:stream';

import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';
import { setFrontmatterProps } from '@blog/document/frontmatter.ts';
import { parseRetainNoteDocument } from '@blog/document/parse.ts';
import { t } from '@blog/i18n/index.mjs';
import { articleBundlePaths, resolveInside } from '../../../articles/bundle-paths.mjs';
import { createArticleSource } from '../../../articles/schemas.mjs';
import { markdownToNotion } from './markdown-notion.mjs';
import { NotionApi, NotionError } from './notion-api.mjs';
import { notionToMarkdown, plainText } from './notion-markdown.mjs';

/**
 * 连接 Notion: with an internal integration's key (设置 › Notion, kept in .retainnote-settings.json, never sent to the page),
 * the pages and databases shared with it brought in as pages here (导入), and a page here sent there (发送到 Notion).
 * Which page here is which there is kept beside the key (`pages`: folder name → Notion's id, address, and when it was
 * last changed there by a send), so a page sent again changes the one it made, and a page brought in goes back where
 * it came from. A page there changed since it was sent is not written over unless the author says so.
 */

/** Notion's largest file sent in one go. */
const TYPES = {
	png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', heic: 'image/heic',
	pdf: 'application/pdf', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav',
	m4a: 'audio/mp4', flac: 'audio/flac', ogg: 'audio/ogg', mkv: 'video/x-matroska', avi: 'video/x-msvideo',
	txt: 'text/plain', csv: 'text/csv', json: 'application/json', md: 'text/markdown', zip: 'application/zip',
	'7z': 'application/x-7z-compressed', rar: 'application/vnd.rar', tar: 'application/x-tar', gz: 'application/gzip',
	doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
	ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
const EMOJI = /^\p{Extended_Pictographic}/u;

/** A page's or row's title, whichever of its properties is the title. */
export function titleOf(page) {
	if (page?.object === 'database') return plainText(page.title);
	const title = Object.values(page?.properties ?? {}).find((property) => property?.type === 'title');
	return plainText(title?.title);
}

const iconOf = (thing) => (thing?.icon?.type === 'emoji' ? thing.icon.emoji : '');

/** A column of a Notion database as one here: its kind, and its choices. */
export function columnOf(name, property) {
	const options = (list) => (list ?? []).map((option) => option.name).filter(Boolean);
	switch (property.type) {
		case 'number':
			return { name, type: 'number' };
		case 'select':
			return { name, type: 'select', options: options(property.select?.options) };
		case 'status':
			return { name, type: 'select', options: options(property.status?.options) };
		case 'multi_select':
			return { name, type: 'multi', options: options(property.multi_select?.options) };
		case 'date':
		case 'created_time':
		case 'last_edited_time':
			return { name, type: 'date' };
		case 'checkbox':
			return { name, type: 'checkbox' };
		case 'url':
			return { name, type: 'url' };
		default:
			return { name, type: 'text' };
	}
}

/** A row's value of a property, as a value here; undefined when it has none. */
export function valueOf(property) {
	const day = (value) => (typeof value === 'string' ? value.slice(0, 10) : undefined);
	switch (property?.type) {
		case 'rich_text':
			return plainText(property.rich_text) || undefined;
		case 'number':
			return property.number ?? undefined;
		case 'select':
			return property.select?.name;
		case 'status':
			return property.status?.name;
		case 'multi_select':
			return property.multi_select?.length ? property.multi_select.map((option) => option.name) : undefined;
		case 'date':
			return day(property.date?.start);
		case 'created_time':
			return day(property.created_time);
		case 'last_edited_time':
			return day(property.last_edited_time);
		case 'checkbox':
			return property.checkbox || undefined;
		case 'url':
			return property.url ?? undefined;
		case 'email':
			return property.email ?? undefined;
		case 'phone_number':
			return property.phone_number ?? undefined;
		case 'formula': {
			const formula = property.formula ?? {};
			const value = formula.type === 'date' ? day(formula.date?.start) : formula[formula.type];
			return value === null || value === '' ? undefined : String(value);
		}
		case 'people':
			return property.people?.map((person) => person.name).filter(Boolean).join('、') || undefined;
		case 'files':
			return property.files?.map((file) => file.name).filter(Boolean).join('、') || undefined;
		case 'unique_id':
			return property.unique_id?.number == null ? undefined : `${property.unique_id.prefix ? `${property.unique_id.prefix}-` : ''}${property.unique_id.number}`;
		default:
			return undefined;
	}
}

/** A file's name from where Notion keeps it (an address that works for an hour). */
function nameFromUrl(url, fallback) {
	try {
		const name = decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '');
		return name || fallback;
	} catch {
		return fallback;
	}
}

export class NotionConnector {
	/** Pages being sent in the background (startSending): id → how far it has come. */
	#sends = new Map();
	/**
	 * @param {{ settingsFile: string, blogRoot: string, articles: any, manager: any, databases: any, slugs: (taken: Set<string>) => string, fetch?: typeof fetch, spacing?: number }} options
	 */
	constructor({ settingsFile, blogRoot, articles, manager, databases, slugs, fetch: send = globalThis.fetch, spacing }) {
		this.settingsFile = settingsFile;
		this.blogRoot = blogRoot;
		this.articles = articles;
		this.manager = manager;
		this.databases = databases;
		this.slugs = slugs;
		this.send = send;
		this.spacing = spacing;
	}

	async #settings() {
		const notion = (await readSettings(this.settingsFile)).notion;
		return notion && typeof notion === 'object' ? notion : {};
	}

	async #api() {
		const { token, api } = await this.#settings();
		return new NotionApi({ token, base: typeof api === 'string' && api ? api : undefined, fetch: this.send, spacing: this.spacing });
	}

	/** Which page here is which there: kept (`change`, the pages as they are in, as they are to be out). */
	async #changePages(change) {
		await updateSettings(this.settingsFile, (settings) => {
			const notion = settings.notion && typeof settings.notion === 'object' ? settings.notion : {};
			return { ...settings, notion: { ...notion, pages: change({ ...(notion.pages ?? {}) }) } };
		});
	}

	/** What the page is told: whether there is a key (never the key). */
	async shown() {
		const { token } = await this.#settings();
		return { tokenSaved: Boolean(token) };
	}

	/** The key kept (a new one; empty or blank: none), and whom it lets in. */
	async setToken(token) {
		const key = String(token ?? '').trim();
		await updateSettings(this.settingsFile, (settings) => {
			const notion = settings.notion && typeof settings.notion === 'object' ? settings.notion : {};
			const { token: _, ...rest } = notion;
			return { ...settings, notion: key ? { ...rest, token: key } : rest };
		});
		return key ? this.check() : { tokenSaved: false };
	}

	/** Whom the key lets in: the integration's name and its workspace's. */
	async check() {
		const me = await (await this.#api()).me();
		return { tokenSaved: true, name: me?.name ?? '', workspace: me?.bot?.workspace_name ?? '' };
	}

	/** The pages and databases shared with the integration whose titles have `query`; which of them are here already. */
	async search(query) {
		const [found, { pages = {} }] = await Promise.all([(await this.#api()).search(String(query ?? '')), this.#settings()]);
		const here = new Map(Object.entries(pages).map(([slug, link]) => [link.id, slug]));
		return found
			.filter((thing) => !thing.archived && !thing.in_trash)
			.map((thing) => ({
				id: thing.id,
				kind: thing.object === 'database' ? 'database' : 'page',
				title: titleOf(thing),
				icon: iconOf(thing),
				url: thing.url ?? '',
				row: thing.parent?.type === 'database_id',
				here: here.get(thing.id) ?? null,
			}));
	}

	/** The page here that is the Notion page `slug` was sent to or brought in from, if any. */
	async link(slug) {
		const link = (await this.#settings()).pages?.[slug];
		return link ? { id: link.id, url: link.url } : null;
	}

	/**
	 * The Notion page or database `id` brought in as pages under `parent` ('' for none): its sub-pages and databases
	 * (their rows) under it, its pictures and files in their folders. The first page made, and how many there were.
	 */
	async import(id, { parent = '', kind = 'page' } = {}) {
		const api = await this.#api();
		const all = await this.articles.list();
		const run = { api, taken: new Set(all.map((article) => article.slug)), made: new Map(), titles: new Map(), files: 0, missing: [], pages: 0 };
		const { pages = {} } = await this.#settings();
		// Pages brought in or sent before: links to them lead here.
		for (const [slug, link] of Object.entries(pages)) if (all.some((article) => article.slug === slug)) run.made.set(link.id, slug);
		let top;
		try {
			top = kind === 'database' ? await this.#database(await api.database(id), parent, run) : await this.#page(await api.page(id), parent, run, {});
		} finally {
			await this.#changePages((kept) => {
				for (const [notionId, info] of run.fresh ?? []) kept[info.slug] = { id: notionId, url: info.url, edited: info.edited };
				return kept;
			});
		}
		return { ...top, pages: run.pages, files: run.files, missing: run.missing };
	}

	/** A page there and the one made of it here; when it was last changed there, so that sending it back finds out whether it changed since. */
	#remember(run, notionId, slug, url, edited) {
		run.made.set(notionId, slug);
		(run.fresh ??= new Map()).set(notionId, { slug, url, edited });
	}

	/** One Notion page made a page here under `parent`, with `props` (a row's values). */
	async #page(page, parent, run, props) {
		const title = titleOf(page);
		const slug = this.slugs(run.taken);
		run.taken.add(slug);
		run.titles.set(slug, title);
		this.#remember(run, page.id, slug, page.url ?? '', page.last_edited_time);
		await this.articles.create({ slug, title, parent });
		run.pages += 1;
		const reading = {
			file: (url, name, kind) => this.#download(slug, url, name, kind, run),
			childPage: async (block) => this.#page(await run.api.page(block.id), slug, run, {}),
			childDatabase: async (block) => this.#database(await run.api.database(block.id), slug, run),
			// `known`: only a page here (a link to a page there stays as it is).
			page: async (id, { known = false } = {}) => {
				const here = run.made.get(id);
				if (here) return { href: `/blog/${here}/`, title: run.titles.get(here) ?? '' };
				if (known) return null;
				try {
					const there = await run.api.page(id);
					return { href: there.url, title: titleOf(there) };
				} catch {
					return null;
				}
			},
		};
		const body = await notionToMarkdown(await run.api.blockTree(page.id), reading);
		let source = createArticleSource({ title, parent, body });
		const icon = iconOf(page);
		if (icon) source = source.replace(/\n---\n/u, `\nicon: ${JSON.stringify(icon)}\n---\n`);
		if (Object.keys(props).length) source = setFrontmatterProps(source, props);
		const { revision } = await this.articles.read(slug);
		await this.articles.save(slug, { source, expectedRevision: revision });
		return { slug, title };
	}

	/** A Notion database made a database here under `parent`: its columns, its rows (each a page, with its values). */
	async #database(database, parent, run) {
		const title = titleOf(database);
		const named = Object.entries(database.properties ?? {}).filter(([, property]) => property.type !== 'title');
		const columns = named.map(([name, property]) => columnOf(name, property));
		const { slug } = await this.databases.create({ title, parent, config: { columns } });
		run.taken.add(slug);
		run.titles.set(slug, title);
		this.#remember(run, database.id, slug, database.url ?? '', database.last_edited_time);
		run.pages += 1;
		for (const row of await run.api.queryDatabase(database.id)) {
			const props = {};
			for (const [name] of named) {
				const value = valueOf(row.properties?.[name]);
				if (value !== undefined) props[name] = value;
			}
			await this.#page(row, slug, run, props);
		}
		return { slug, title };
	}

	/** A file Notion keeps, kept in the page's own folder; where it is there (`./img/…`), or null. */
	async #download(slug, url, name, kind, run) {
		try {
			const response = await this.send(url);
			if (!response.ok || !response.body) throw new Error(String(response.status));
			let file = nameFromUrl(url, name || 'file');
			if (!extname(file)) {
				const type = response.headers.get('content-type') ?? '';
				const known = Object.entries(TYPES).find(([, each]) => type.startsWith(each))?.[0];
				if (known) file = `${file}.${known}`;
			}
			const { path } = await this.manager.upload(slug, kind === 'image' ? 'img' : 'assets', file, Readable.fromWeb(response.body));
			run.files += 1;
			return `./${path}`;
		} catch {
			run.missing.push(name || url);
			return null;
		}
	}

	/**
	 * `sendPage` in the background (a large file takes minutes to go up): once what it asks is right (the page, where it
	 * goes, not changed there since), an id to ask how far it has come (`sending`); refused as `sendPage` refuses before that.
	 */
	startSending(slug, options = {}) {
		return new Promise((ready, refuse) => {
			const id = randomUUID();
			const state = { id, slug, done: false, file: '', sent: 0, size: 0, files: 0, result: null, error: null, at: Date.now() };
			let going = false;
			this.#sends.set(id, state);
			for (const [other, each] of this.#sends) if (each.done && Date.now() - each.at > 30 * 60_000) this.#sends.delete(other);
			this.sendPage(slug, {
				...options,
				started: () => {
					going = true;
					ready({ id });
				},
				progress: ({ files = 0, ...now }) => Object.assign(state, now, { files: state.files + files, at: Date.now() }),
			}).then(
				(result) => Object.assign(state, { done: true, result, at: Date.now() }),
				(error) => {
					if (!going) {
						this.#sends.delete(id);
						refuse(error);
						return;
					}
					Object.assign(state, { done: true, error: { message: error instanceof Error ? error.message : String(error), code: error?.code ?? '' }, at: Date.now() });
				},
			);
		});
	}

	/** How far a sending (`startSending`) has come: the file going up and how much of it, the files sent; at the end what came of it. */
	sending(id) {
		const state = this.#sends.get(id);
		if (!state) throw new NotionError(t('没有这次发送（RetainNote 重新打开过？）'), 404, 'no-sending');
		const { at, ...shown } = state;
		void at;
		return shown;
	}

	/**
	 * The page `slug` sent to Notion: the page it was sent to before changed (unless it was changed there since, which
	 * `force` writes over), else a new page under the Notion page `parent`. Its sub-pages there are left as they are.
	 */
	async sendPage(slug, { parent = '', force = false, started = () => {}, progress = () => {} } = {}) {
		const api = await this.#api();
		const page = await this.articles.read(slug);
		if (page.properties.type === 'database') throw new NotionError(t('数据库还不能发送到 Notion，先发送一篇页面'), 400, 'database');
		const { pages = {} } = await this.#settings();
		let link = pages[slug] ?? null;
		let there = null;
		if (link) {
			there = await api.page(link.id).catch((error) => (error instanceof NotionError && error.statusCode === 404 ? null : Promise.reject(error)));
			if (!there || there.archived || there.in_trash) link = null;
		}
		if (link && link.edited && there.last_edited_time !== link.edited && !force) {
			throw new NotionError(t('Notion 里的这一页在上次发送后改过；再发送会盖掉那边的改动'), 409, 'changed');
		}
		if (!link && !parent) throw new NotionError(t('第一次发送，要选放到 Notion 的哪一页下面'), 400, 'parent');
		started();

		const skipped = [];
		const directory = articleBundlePaths(this.blogRoot, slug).directory;
		let largest;
		const writing = {
			page: (other) => (pages[other] ? { id: pages[other].id, url: pages[other].url } : null),
			file: async (path) => {
				try {
					const file = resolveInside(directory, path);
					const info = await stat(file);
					if (!info.isFile()) throw new Error(t('不是文件'));
					largest ??= await api.largestFile().catch(() => null);
					if (largest && info.size > largest) throw new Error(t('{size} MB，超过 Notion 这个工作区一个文件 {limit} MB 的上限', { size: Math.ceil(info.size / 1024 / 1024), limit: Math.floor(largest / 1024 / 1024) }));
					const name = path.split('/').pop();
					progress({ file: name, sent: 0, size: info.size });
					const up = await api.upload({ name, type: TYPES[extname(name).slice(1).toLowerCase()] ?? 'application/octet-stream', path: file, size: info.size }, (sent) => progress({ file: name, sent, size: info.size }));
					progress({ file: '', sent: 0, size: 0, files: 1 });
					return up;
				} catch (error) {
					skipped.push(t('{path}（{why}）', { path, why: error instanceof Error ? error.message : String(error) }));
					return null;
				}
			},
		};
		const document = parseRetainNoteDocument(page.source);
		const blocks = await markdownToNotion(document.body.raw, writing);
		const title = page.properties.title || t('无标题');
		const icon = EMOJI.test(page.properties.icon ?? '') ? { type: 'emoji', emoji: page.properties.icon } : null;
		const properties = { title: { title: [{ type: 'text', text: { content: title.slice(0, 2000) } }] } };

		let id;
		let url;
		if (link) {
			id = link.id;
			url = there.url;
			await api.updatePage(id, { properties, ...(icon ? { icon } : {}) });
			// What it showed goes; its sub-pages and databases there stay (they are pages of their own).
			for (const block of await api.children(id)) if (block.type !== 'child_page' && block.type !== 'child_database') await api.removeBlock(block.id);
		} else {
			const made = await api.createPage({ parent: { page_id: parent }, properties, ...(icon ? { icon } : {}) });
			id = made.id;
			url = made.url;
		}
		await appendBlocks(api, id, blocks);
		const after = await api.page(id);
		await this.#changePages((kept) => ({ ...kept, [slug]: { id, url: after.url ?? url, edited: after.last_edited_time } }));
		return { url: after.url ?? url, created: !link, skipped };
	}
}

/** A block as one request sends it: what is in it left for after, except a table's rows and columns' first blocks. */
function shallow(block) {
	const { children, type, ...rest } = block;
	if (type === 'table') return { type, table: { ...rest.table, children: (children ?? []).slice(0, 100).map(shallow) } };
	if (type === 'column_list') return { type, column_list: { children: (children ?? []).map((column) => ({ type: 'column', column: { children: (column.children ?? []).slice(0, 100).map(shallow) } })) } };
	return { type, [type]: rest[type] };
}

/** Blocks added to `parent` (a hundred at a time, as Notion takes them), then what is in each of them. */
export async function appendBlocks(api, parent, blocks) {
	for (let at = 0; at < blocks.length; at += 100) {
		const part = blocks.slice(at, at + 100);
		const answer = await api.append(parent, part.map(shallow));
		const made = answer?.results ?? [];
		for (const [index, block] of part.entries()) {
			const id = made[index]?.id;
			if (!id || !block.children?.length) continue;
			if (block.type === 'table') {
				if (block.children.length > 100) await appendBlocks(api, id, block.children.slice(100));
			} else if (block.type === 'column_list') {
				const deeper = block.children.some((column) => column.children?.length > 100 || column.children?.some((inner) => inner.children?.length));
				if (!deeper) continue;
				const columns = await api.children(id);
				for (const [number, column] of block.children.entries()) {
					const columnId = columns[number]?.id;
					if (!columnId) continue;
					const inside = await api.children(columnId);
					for (const [place, inner] of column.children.slice(0, 100).entries()) if (inner.children?.length && inside[place]) await appendBlocks(api, inside[place].id, inner.children);
					if (column.children.length > 100) await appendBlocks(api, columnId, column.children.slice(100));
				}
			} else await appendBlocks(api, id, block.children);
		}
	}
}
