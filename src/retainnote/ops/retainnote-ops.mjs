// What can be done to the blog's pages from outside the RetainNote: by a program, and above all by an AI
// (bin/retainnote.mjs on the command line, bin/retainnote-mcp.mjs as an MCP server). The same modules the
// RetainNote's server uses, on the same files, so the RetainNote, open or not, sees each change as any other
// made on disk (an article open in it shows the change to accept or reject).
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, relative, resolve } from 'node:path';
import { Readable } from 'node:stream';

import { articleAddress } from '@blog/markdown/articles/rules.mjs';
import { articleProperties, parseArticleSource } from '../../articles/schemas.mjs';
import { parseRetainNoteDocument } from '@blog/document/parse.ts';
import { replaceRetainNoteDocumentBody } from '@blog/document/serialize.ts';
import { setFrontmatterField, setFrontmatterProps, updateRetainNoteFrontmatter } from '@blog/document/frontmatter.ts';
import { databaseBlocks, referenceText } from '@blog/database/blocks.mjs';
import { editBlocks, setTableCell, viewBlock } from '@blog/document/block-edits.ts';
import { findSection, indexBlocks } from '@blog/document/block-ids.ts';
import { hasPageLink, pageLinkLine, sectionTakenOut, withBlockAtEnd, withLinkAt } from '@blog/document/page-links.ts';
import { LIST_PAGE_FIELDS, PAGE_TREE_SORTS } from './operations.mjs';
import { describePageTree } from './page-tree.mjs';
import { MAX_PAGE_EDITS } from './operations.mjs';
import { checkArticle } from '../server/articles/article-check.mjs';
import { previewArticle } from '../server/articles/article-preview.mjs';
import { checkWidgets } from '../server/articles/widget-check.mjs';
import { ArticleConflictError } from '../server/articles/article-conflict.mjs';
import { ArticleGit } from '../server/articles/article-git.mjs';
import { ArticleHistory } from '../server/articles/article-history.mjs';
import { ArticleRepository } from '../server/articles/article-repository.mjs';
import { ArticleTemplates } from '../server/articles/templates.mjs';
import { textIndexFile } from '../server/articles/text-index.mjs';
import { searchPassages } from '../server/articles/passage-search.mjs';
import { ReadingBookmarks } from '../server/articles/reading-bookmarks.mjs';
import { ToReview } from '../server/articles/to-review.mjs';
import { Databases } from '../server/articles/databases.mjs';
import { CHANGED_MAX, checkedValues, described, pickedRows, plannedEdits } from '../server/articles/database-tools.mjs';
import { writeConfig } from '@blog/database/config.ts';
import { MiniApps } from '../server/apps/mini-apps.mjs';
import { Repositories } from '../server/repos/repositories.mjs';
import { articleBundlePaths, chatsRootOf, reposRootOf } from '../../articles/bundle-paths.mjs';
import { Drive } from '../server/drive/drive.mjs';
import { ChatStore } from '@blog/agents/chat-store.mjs';
import { DriveText } from '../server/drive/drive-text.mjs';
import { EmbeddingSettings } from '../server/semantic/embedding-settings.mjs';
import { SemanticIndex, semanticIndexFile } from '../server/semantic/semantic-index.mjs';
import { ArticleFileManager, TRASH_FOLDER, trashedSlug } from '../server/files/file-manager.mjs';
import { FileRepository } from '../server/files/file-repository.mjs';
import { ArticleFilesText, articleFilesTextFolder } from '../server/articles/article-files-text.mjs';
import { attachedPaths } from '../server/articles/attached-names.mjs';
import { PageFiles } from '../server/articles/page-files.mjs';
import { retainnoteBlogRoot } from '../server/articles/page-version.mjs';
import { webPictureName } from '../server/files/web-picture.mjs';
import { notesRoot } from '../server/notes-root.mjs';
import { autoSlug, freeSlug, isAutoSlug, readableSlug } from '@blog/document/page-names.ts';
import { diffLines } from '@blog/document/text-diff.ts';
import { filesNamed } from '@blog/document/files-named.ts';
import { markdownOutline, markdownSection } from './markdown-section.mjs';
import { t } from '@blog/i18n/index.mjs';
import { codeCache, ownEnv, settingsFile } from '../server/own-names.mjs';

/** A mistake in what was asked: said back as it is, not as a failure of the program. */
/** How much of a page is given at once (a tool's result is kept to 60 000 characters by pi): a longer one in parts. */
const PAGE_PART = 40_000;
/** How many of a page's attached files read_page names. */
const READ_PAGE_FILES = 10;
const NOTE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

function encodeNoteCursor(query, offset) {
	return Buffer.from(JSON.stringify({ version: 1, query: createHash('sha256').update(query).digest('hex'), offset })).toString('base64url');
}

function decodeNoteCursor(cursor, query) {
	try {
		const value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
		const queryHash = createHash('sha256').update(query).digest('hex');
		if (value.version !== 1 || value.query !== queryHash || !Number.isInteger(value.offset) || value.offset < 0 || value.offset >= 10_000) throw new Error();
		return value.offset;
	} catch {
		throw Object.assign(new RetainNoteOpsError(t('搜索游标无效或不属于当前 query')), { statusCode: 400, code: 'INVALID_CURSOR' });
	}
}

/** Reading the web (server/web/), loaded when first asked for: the command line and the MCP server start without it. */
const web = () => Promise.all([import('../server/web/web-article.mjs'), import('../server/web/web-clip.mjs'), import('../server/web/web-search.mjs')]).then(([article, clip, search]) => ({ ...article, ...clip, ...search }));

/** The most add_file takes from an address. */
const ADD_FILE_BYTES = 50 * 1024 * 1024;
const PICTURE_FILE = /\.(?:png|jpe?g|gif|webp|svg|avif|bmp|tiff?)$/iu;

/** The last part of an address's path, as a file's name; '' for none. */
function lastPart(address) {
	const part = new URL(address).pathname.split('/').at(-1);
	try {
		return decodeURIComponent(part);
	} catch {
		return part;
	}
}

/** A time asked for, in ms: a day alone is its midnight here, not in UTC. */
function timeOf(asked, field) {
	const time = typeof asked === 'string' ? new Date(/^\d{4}-\d{2}-\d{2}$/u.test(asked) ? `${asked}T00:00` : asked).getTime() : NaN;
	if (Number.isNaN(time)) throw Object.assign(new RetainNoteOpsError(t('{field} 要写成 YYYY-MM-DD 或 ISO 时间', { field })), { statusCode: 400, code: 'INVALID_ARGUMENTS' });
	return time;
}

export class RetainNoteOpsError extends Error {
	constructor(message) {
		super(message);
		this.name = 'RetainNoteOpsError';
	}
}

/** One refused for a reason a program can tell (`code`), with what to do about it (`hint`) and what it is about (`candidates`). */
function refusedAs(code, message, hint, candidates) {
	return Object.assign(new RetainNoteOpsError(message), { code, hint, ...(candidates ? { candidates } : {}) });
}

/** @typedef {{ old: string, new: string, all?: boolean }} PageReplacement */

/** Words with what an AI writes otherwise than the page has it made one: quotes, spaces, full-width punctuation; `at`: where each letter is. */
function loosened(text) {
	let plain = '';
	const at = [];
	for (let index = 0; index < text.length; index += 1) {
		const letter = text[index];
		if (/\s/u.test(letter)) continue;
		const one = /["“”„‟「」『』＂]/u.test(letter) ? '"' : /['‘’‚‛＇]/u.test(letter) ? "'" : /[-‐‑‒–—−]/u.test(letter) ? '-' : letter.normalize('NFKC');
		for (const each of one) {
			plain += each;
			at.push(index);
		}
	}
	return { plain, at };
}

/** The only place of `body` that says `old` but for its quotes, spaces or punctuation, as the page has it; none, or several: null. */
function asWritten(body, old) {
	const [page, asked] = [loosened(body), loosened(old)];
	if (asked.plain.length < 4) return null;
	const first = page.plain.indexOf(asked.plain);
	if (first < 0 || page.plain.indexOf(asked.plain, first + 1) >= 0) return null;
	return body.slice(page.at[first], page.at[first + asked.plain.length - 1] + 1);
}

/** Match every edit before changing the text, so a later edit cannot match text added by an earlier one. */
function planPageEdits(source, edits, slug) {
	const document = parseRetainNoteDocument(source);
	const { raw: body, start: bodyStart } = document.body;
	const spans = [];
	const changes = edits.map(({ old, new: replacement, all }, index) => {
		const first = body.indexOf(old);
		let count = 0;
		for (let start = first; start !== -1; start = body.indexOf(old, start + old.length)) {
			spans.push({ start, end: start + old.length, replacement, edit: index + 1 });
			count += 1;
		}
		if (!count && body.trim()) {
			const near = asWritten(body, old);
			throw refusedAs('TEXT_NOT_FOUND', t('正文里没有这段（要和正文一字不差，属性里的不算）：{old}', { old: old.slice(0, 120) }),
				near ? t('正文里是这样写的（引号、空格或标点不同），照 candidates 里的原文写') : t('先用 read_page 读出这一段，照抄原文'), near ? [{ text: near }] : undefined);
		}
		if (!count) throw new RetainNoteOpsError(t('这篇正文是空的（只有属性），没有可匹配的原文：用 update_page 的 body 整篇替换（命令行 retainnote update-page --slug {slug} --body "@文件"），不要用 edit_page', { slug }));
		if (count > 1 && !all) throw new RetainNoteOpsError(t('正文里有 {count} 处这段：多带几句前后文让它只有一处，或者给 all 全部改', { count }));
		const line = source.slice(0, bodyStart + first).split(/\r\n|\n|\r/u).length;
		const excerpt = (text) => text.length > 120 ? text.slice(0, 120) + '…' : text;
		return { edit: index + 1, line, count, before: excerpt(old), after: excerpt(replacement) };
	});

	spans.sort((left, right) => left.start - right.start);
	const parts = [];
	let end = 0;
	for (const [index, span] of spans.entries()) {
		if (span.start < end) {
			throw new RetainNoteOpsError(t('第 {first} 条和第 {second} 条修改的范围重叠', { first: spans[index - 1].edit, second: span.edit }));
		}
		parts.push(body.slice(end, span.start), span.replacement);
		end = span.end;
	}
	parts.push(body.slice(end));
	return { changes, source: replaceRetainNoteDocumentBody(document, parts.join('')) };
}

/**
 * The operations, on the project at `root` (its `blog/`, or `RETAINNOTE_BLOG_DIR`
 * as the RetainNote's server takes it). `site`: the blog's address, so links to
 * its pages written in full count as theirs.
 */
/**
 * The page above (`page`, as read) with a link to the page `slug` (titled `title`) where it belongs (`after`: words of a
 * line or a heading of it; none: its end); null when it links to it already.
 */
function linkedFrom(page, slug, title, after) {
	const document = parseRetainNoteDocument(page.source);
	const line = pageLinkLine(slug, title || '无标题'); // i18n-ignore: the words of the link to it
	if (hasPageLink(document.body.raw, slug)) return null;
	try {
		return replaceRetainNoteDocumentBody(document, withLinkAt(document.body.raw, line, after));
	} catch (error) {
		throw new RetainNoteOpsError(error instanceof Error ? error.message : String(error));
	}
}

/** A database row's values, `given` put over `kept` (null, '' or nothing takes one away); a value not a record given is an error. */
async function rowValues(databases, parent, kept, given) {
	if (!given || typeof given !== 'object' || Array.isArray(given)) throw new RetainNoteOpsError(t('props 要写成 {"列名": 值}'));
	const config = parent && await databases.config(parent);
	if (!config) throw new RetainNoteOpsError(t('只有数据库的行有 props：parent 要给数据库页面（type: database）'));
	const columns = new Set(config.columns.map(({ name }) => name));
	for (const name of Object.keys(given)) {
		if (!columns.has(name)) throw new RetainNoteOpsError(t('数据库没有列「{name}」', { name }));
	}
	const values = { ...kept };
	for (const [column, value] of Object.entries(given)) {
		if (value === null || value === undefined || value === '') delete values[column];
		else Object.defineProperty(values, column, { value, enumerable: true, writable: true, configurable: true });
	}
	return values;
}

/** The pages move_page takes together (`slugs`), each once; with `slug` too, which goes first is not said: refused. */
function movedTogether(slug, slugs) {
	const asked = Array.isArray(slugs) ? [...new Set(slugs)] : [];
	if (slug !== undefined || !asked.length || asked.some((each) => typeof each !== 'string' || !each)) throw new RetainNoteOpsError(t('slug（一页）和 slugs（几页的列表）给一个'));
	if (asked.length > CHANGED_MAX) throw new RetainNoteOpsError(t('一次最多移 {count} 页', { count: CHANGED_MAX }));
	return asked;
}

/**
 * @param {{ root?: string, site?: string, conversation?: string | null, url?: string | null }} [options] `conversation`:
 * the AI panel's conversation of the AI using them (tell_author's default; none: RETAINNOTE_CONVERSATION); `url`: the
 * running RetainNote's address (none: RETAINNOTE_URL, else its server.json)
 */
export function createRetainNoteOps({ root, site, conversation: ownConversation = null, url: ownUrl = null } = {}) {
	const projectRoot = resolve(root ?? process.cwd());
	// The author's notes (blog/, apps/, settings…), where the code is not (notes-root.mjs).
	const notes = notesRoot(projectRoot);
	const testBlog = ownEnv('BLOG_DIR') ? resolve(ownEnv('BLOG_DIR')) : null;
	const blogRoot = testBlog ?? retainnoteBlogRoot(projectRoot);
	const history = new ArticleHistory(blogRoot);
	const templates = ArticleTemplates.forNotes(notes, testBlog);
	// One command and done: links follow a new title at once.
	const settingsPath = settingsFile(testBlog ?? notes);
	// An article renamed: its 书签 in the margin follow it (reading-bookmarks.mjs).
	const readingBookmarks = new ReadingBookmarks(settingsPath);
	// Search reads only the pages changed since the words were kept (text-index.mjs), and keeps them before answering.
	const articles = new ArticleRepository(blogRoot, { keep: (slug, source) => history.keep(slug, source, 'before-change'), searchCache: textIndexFile(testBlog ?? notes), searchSaveAfter: 0, renamed: (from, to) => readingBookmarks.renamed(from, to) });
	const manager = new ArticleFileManager(blogRoot, { trashRoot: testBlog ? resolve(testBlog, TRASH_FOLDER) : resolve(notes, TRASH_FOLDER) });
	const attached = new FileRepository(blogRoot);
	const pageFiles = new PageFiles({ files: attached, manager, articles });
	// The index ⌘K has (server/modules/search.mjs): what one of them read, the other need not.
	const filesText = new ArticleFilesText(blogRoot, articleFilesTextFolder(testBlog ?? notes));
	const git = new ArticleGit(blogRoot);
	// 代码仓库: as the RetainNote has them (its own beside blog/; those added, in its settings); the tests' with no home of the author's looked through.
	const repositories = new Repositories({ ownRoot: reposRootOf(blogRoot), settingsFile: settingsPath, home: testBlog ? `${blogRoot}-home` : undefined });
	const drive = new Drive({ settingsFile: settingsPath, fixedRoot: ownEnv('DRIVE_DIR') ? resolve(ownEnv('DRIVE_DIR')) : null, forbidden: [projectRoot, notes, blogRoot] });

	/**
	 * Where the RetainNote running says it is: its own server's file in .retainnote-cache/, or Astro's development server.
	 */
	const retainnoteUrl = async () => {
		const said = (file) => readFile(resolve(projectRoot, file), 'utf8').then((text) => JSON.parse(text).url, () => null);
		return ownUrl || ownEnv('URL') || (await said(codeCache(projectRoot, 'server.json'))) || (await said('.astro/dev.json'));
	};

	const databases = new Databases({ articles, history, site });
	const pages = () => articles.list();
	const find = async (slug) => {
		const page = (await pages()).find((entry) => entry.slug === slug);
		if (!page) throw new RetainNoteOpsError(t('没有文件夹名为 {slug} 的页面', { slug }));
		return page;
	};
	/**
	 * The database named `asked`: its page (type: database), or a page showing just one (its ```database block naming
	 * it); its folder name and settings. Not one: said which there are in that page.
	 */
	const databaseNamed = async (asked) => {
		const slug = typeof asked === 'string' ? asked.trim() : '';
		if (!slug) throw new RetainNoteOpsError(t('要给数据库页面的文件夹名（database）'));
		await find(slug);
		const info = await databases.info(slug);
		if (info) return { slug, info };
		const shown = [...new Set(databaseBlocks((await articles.read(slug)).source).map((block) => block.source).filter(Boolean))];
		if (shown.length === 1) {
			const found = await databases.info(shown[0]);
			if (found) return { slug: shown[0], info: found };
		}
		throw new RetainNoteOpsError(shown.length ? t('{slug} 不是数据库页面；它显示了几个数据库：{shown}，给其中一个', { slug, shown: shown.join(t('、')) }) : t('{slug} 不是数据库页面（type: database）', { slug }));
	};
	const noteIdOf = (source) => {
		const id = parseArticleSource(source).frontmatter?.retainnoteId;
		return typeof id === 'string' && NOTE_ID.test(id) ? id : null;
	};
	const noteUriOf = (slug, source) => `note://${noteIdOf(source) ?? slug}`;
	const slugOfNoteUri = async (uri) => {
		if (typeof uri !== 'string' || !uri.startsWith('note://') || uri.length > 200) throw new RetainNoteOpsError(t('笔记 URI 无效'));
		const id = uri.slice('note://'.length);
		if (!id || id.includes('/') || id.includes('?') || id.includes('#')) throw new RetainNoteOpsError(t('笔记 URI 无效'));
		const all = await pages();
		const bySlug = all.find((page) => page.slug === id);
		if (bySlug) return id;
		for (const page of all) {
			const { source } = await articles.read(page.slug);
			if (noteIdOf(source) === id) return page.slug;
		}
		throw Object.assign(new RetainNoteOpsError(t('找不到这篇笔记')), { statusCode: 404, code: 'NOT_FOUND' });
	};
	const noteRecord = async (slug) => {
		const page = await articles.read(slug);
		const id = noteIdOf(page.source);
		const document = parseRetainNoteDocument(page.source);
		return {
			uri: noteUriOf(slug, page.source),
			id: id ?? slug,
			slug,
			title: page.properties.title,
			body: document.body.raw,
			properties: page.properties,
			problems: page.problems,
		};
	};
	const address = (page) => articleAddress(page.kind, page.slug);
	const keepBeforeChange = (slug) => ({ before: (source) => history.keep(slug, source, 'before-change') });
	/**
	 * A change written by these operations: what was there kept in the page's history first, as the RetainNote keeps it.
	 * `next`: worked out from the text as it is then (a function of it), or a text worked out from `original`, the page
	 * as read before; the page changed since that read, it is refused, never written over.
	 * @param {string} slug
	 * @param {string | ((source: string) => string)} next
	 * @param {{ revision: string }} [original]
	 */
	const write = async (slug, next, original) => {
		if (typeof next !== 'function' && !original?.revision) throw new TypeError('write: a text needs the page it was worked out from'); // i18n-ignore: a mistake in this code
		await articles.save(slug, typeof next === 'function' ? next : { source: next, expectedRevision: original.revision }, keepBeforeChange(slug));
	};
	/** Which of `slugs` are under the page `slug`: a link to one, on a line of its own, is that page's block; to any other, a link. */
	const pagesUnder = async (slug) => new Map((await pages()).filter((page) => page.parent === slug).map((page) => [page.slug, page.title]));
	/** The page's text as its blocks, a part of up to PAGE_PART characters at a time (`offset`: from which block). */
	const readBlocks = async (slug, page, { heading, offset, limit }) => {
		const { body } = parseRetainNoteDocument(page.source);
		const index = indexBlocks(body.raw);
		const under = await pagesUnder(slug);
		const told = (view) => ({
			...view,
			...(view.type === 'page_link' && under.has(view.page) ? { type: 'child_page' } : {}),
			...(view.blocks ? { blocks: view.blocks.map(told) } : {}),
		});
		const section = typeof heading === 'string' && heading.trim() ? findSection(index, heading) : null;
		const all = index.root.children.slice(section?.from ?? 0, section?.to);
		const from = Math.max(0, Math.min(Number.isInteger(offset) ? offset : 0, all.length));
		const most = Math.max(1, Math.min(Number.isInteger(limit) ? limit : PAGE_PART, PAGE_PART));
		const views = [];
		let length = 0;
		for (const node of all.slice(from)) {
			const view = told(viewBlock(index, node));
			length += JSON.stringify(view).length;
			if (views.length && length > most) break;
			views.push(view);
		}
		const next = from + views.length;
		return { slug, blocks: views, ...(next < all.length || from ? { total: all.length, next: next < all.length ? next : null } : {}), properties: page.properties, problems: page.problems, revision: page.revision };
	};
	/** A page's text changed by its blocks (`change`: of the text without the properties), the one before kept in its history; what `change` says, with the page's line numbers. */
	const saveBody = async (slug, change) => {
		let done;
		let above = 0;
		try {
			const saved = await articles.save(slug, (source) => {
				const document = parseRetainNoteDocument(source);
				done = change(document.body.raw);
				above = source.slice(0, document.body.start).split(/\r\n|\r|\n/u).length - 1;
				return replaceRetainNoteDocumentBody(document, done.body);
			}, keepBeforeChange(slug));
			return { done, above, problems: saved.problems, revision: saved.revision };
		} catch (error) {
			if (error?.name === 'ArticleNotFoundError') throw refusedAs('PAGE_NOT_FOUND', t('没有文件夹名为 {slug} 的页面', { slug }), t('用 search_pages 或 list_pages 找到它的 slug'));
			throw error;
		}
	};
	const noPage = (slug) => refusedAs('PAGE_NOT_FOUND', t('没有文件夹名为 {slug} 的页面', { slug }), t('用 search_pages 或 list_pages 找到它的 slug'));
	/** The page `slug` is there, before its files are looked at. */
	const attachedPage = async (slug) => {
		if (!(await pages()).some((page) => page.slug === slug)) throw noPage(slug);
	};
	/** The page `made` just now put in its parent's text (`change`, as `write` takes it); that refused, `made` goes to the trash. */
	const writeParentOf = async (made, parent, change) => {
		try {
			await write(parent, change);
		} catch (error) {
			await articles.exclusive(made, () => manager.trashArticle(made)).catch((failed) => {
				console.warn(`[retainnote] 没能收走刚建的 ${made}：${failed instanceof Error ? failed.message : failed}`); // i18n-ignore: developer log
			});
			throw error;
		}
	};

	/** Pages found for `query`, only those the filters keep (search_pages'): looked for among all, then the first `limit`. */
	const searchKept = async (query, limit, { under, tag, draft, title_only: titleOnly, modified_after: after, modified_before: before }) => {
		if ([under, tag, draft, titleOnly, after, before].every((filter) => filter === undefined)) return articles.search(query, { limit });
		const from = after === undefined ? -Infinity : timeOf(after, 'modified_after');
		const to = before === undefined ? Infinity : timeOf(before, 'modified_before');
		const all = new Map((await pages()).map((page) => [page.slug, page]));
		if (under !== undefined && !all.has(under)) throw noPage(under);
		const isUnder = (slug) => {
			const seen = new Set();
			for (let at = slug; at && !seen.has(at); at = all.get(at)?.parent) {
				if (at === under) return true;
				seen.add(at);
			}
			return false;
		};
		const words = String(query ?? '').trim().toLowerCase().split(/\s+/u);
		const found = (await articles.search(query, { limit: 10_000 })).filter(({ slug }) => {
			const page = all.get(slug);
			return page && (under === undefined || isUnder(slug)) && (tag === undefined || page.tags?.includes(tag)) && (draft === undefined || Boolean(page.draft) === draft)
				&& (!titleOnly || words.every((word) => page.title.toLowerCase().includes(word))) && page.modified >= from && page.modified < to;
		});
		return found.slice(0, Math.max(1, Number.isInteger(limit) ? limit : 30));
	};

	const operations = {
		async controlTree(method, input) {
			const address = await retainnoteUrl();
			if (!address) throw new RetainNoteOpsError(t('请先启动 RetainNote'));
			const url = new URL('/api/retainnote/control-tree/' + method, address);
			if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.protocol !== 'http:') throw new RetainNoteOpsError(t('控制树接口仅供本机客户端使用'));
			const response = await fetch(url, {
				method: 'POST', headers: { 'content-type': 'application/json' },
				body: JSON.stringify(input), redirect: 'error', signal: AbortSignal.timeout(60_000),
			}).catch(() => null);
			if (!response) throw new RetainNoteOpsError(t('连不上 RetainNote（{url}）', { url: address }));
			const result = await response.json();
			if (!response.ok) throw Object.assign(new RetainNoteOpsError(result.error), { statusCode: response.status, code: result.code });
			return result;
		},
		blogRoot,
		cacheRoot: testBlog ?? notes,

		/**
		 * Every page (or those under `parent`, `''` for those at the top; of a `kind`; drafts or not): folder name,
		 * title, the page it is under, its order there, draft or not, kind, tags, address.
		 * @param {{ parent?: string, kind?: string, draft?: boolean, limit?: number, fields?: string[] }} [only]
		 */
		async listPages({ parent, kind, draft, limit, fields } = {}) {
			if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1)) {
				throw Object.assign(new RetainNoteOpsError(t('limit 必须是正整数')), { code: 'INVALID_ARGUMENTS', statusCode: 400 });
			}
			if (fields !== undefined && (!Array.isArray(fields) || !fields.length || fields.some((field) => !LIST_PAGE_FIELDS.includes(field)))) {
				throw Object.assign(new RetainNoteOpsError(t('fields 包含无效的页面字段')), { code: 'INVALID_ARGUMENTS', statusCode: 400 });
			}
			const matching = (await pages()).filter((page) => (parent === undefined || (page.parent || '') === parent) && (kind === undefined || page.kind === kind) && (draft === undefined || Boolean(page.draft) === draft));
			return matching.slice(0, limit).map((page) => {
				const entry = { ...page, address: address(page) };
				return fields ? Object.fromEntries(fields.filter((field) => Object.hasOwn(entry, field)).map((field) => [field, entry[field]])) : entry;
			});
		},

		/** @param {{ sort?: string, references?: boolean, depth?: number, compact?: boolean }} [options] */
		async pageTree({ sort = 'sidebar', references = false, depth, compact = false } = {}) {
			if (!PAGE_TREE_SORTS.includes(sort)) {
				throw Object.assign(new RetainNoteOpsError(t('sort 要用 sidebar、modified 或 references')), { code: 'INVALID_ARGUMENTS', statusCode: 400 });
			}
			if (depth !== undefined && (!Number.isSafeInteger(depth) || depth < 1)) {
				throw Object.assign(new RetainNoteOpsError(t('depth 必须是正整数')), { code: 'INVALID_ARGUMENTS', statusCode: 400 });
			}
			if (typeof references !== 'boolean' || typeof compact !== 'boolean') {
				throw Object.assign(new RetainNoteOpsError(t('references 和 compact 必须是布尔值')), { code: 'INVALID_ARGUMENTS', statusCode: 400 });
			}
			const [all, referenceCounts] = await Promise.all([
				pages(),
				references || sort === 'references' ? articles.referenceCounts({ site }) : undefined,
			]);
			return describePageTree(all, { sort, depth: depth ?? Infinity, compact, referenceCounts });
		},

		/**
		 * A page: its Markdown, its properties, what is wrong with them, how long it is. A long one in parts (up to
		 * PAGE_PART characters, cut at a line's end), each saying where the next begins and the heading after it;
		 * `outline`: its headings only; `heading`: the section that heading begins; `offset`, `limit`: a part of it;
		 * `blocks`: its text as blocks, each with what editBlocks calls it.
		 * @param {{ slug: string, outline?: boolean, blocks?: boolean, heading?: string, offset?: number, limit?: number }} args
		 */
		async readPage({ slug, outline = false, blocks = false, lines = false, heading, offset, limit }) {
			const page = await articles.read(slug);
			const files = await attachedPaths(attached, slug).catch(() => []);
			// Which files it has, for one not to be looked for on the disk; a page with none says nothing of them.
			const withFiles = files.length ? { files: { total: files.length, paths: files.slice(0, READ_PAGE_FILES) } } : {};
			if (blocks) return { ...(await readBlocks(slug, page, { heading, offset, limit })), ...withFiles };
			const { source } = page;
			// Its headings in the text after its properties (`---` … `---`), where they are in the whole of it.
			const start = /^---\r?\n[\s\S]*?\r?\n---\r?\n/u.exec(source)?.[0].length ?? 0;
			const skipped = source.slice(0, start).split('\n').length - 1;
			const headings = markdownOutline(source.slice(start)).map((entry) => ({ ...entry, line: entry.line + skipped, offset: entry.offset + start }));
			// After what is read (a reader that keeps only the start of a result keeps that).
			const about = { properties: page.properties, problems: page.problems, length: source.length, lines: source.split('\n').length, ...withFiles };
			// A part of it, and which line of index.md it begins on; `lines`: each line with its number, in place of the part.
			const part = (from, to) => {
				const text = source.slice(from, to);
				const firstLine = source.slice(0, from).split('\n').length;
				if (!lines) return { firstLine, source: text };
				const each = text.split(/\r?\n/u);
				if (each.length > 1 && each.at(-1) === '') each.pop();
				return { firstLine, numbered: each.map((line, index) => `${firstLine + index}\t${line}`).join('\n') };
			};
			const headingAfter = (at) => headings.find((entry) => entry.offset >= at)?.title ?? null;
			if (outline) return { slug, outline: headings.map(({ depth, title, line }) => ({ depth, title, line })), ...about };
			if (typeof heading === 'string' && heading.trim()) {
				const section = markdownSection(source, heading);
				if (!section) throw refusedAs('INVALID_ARGUMENTS', t('这一页没有标题「{heading}」：先用 outline 看有哪些标题', { heading: heading.trim() }), undefined, markdownOutline(source).slice(0, 40).map(({ title, line }) => ({ heading: title, line })));
				const same = markdownOutline(source).filter(({ title, offset: at }) => title === section.title && at !== section.from).map(({ line }) => line);
				return { slug, heading: section.title, ...part(section.from, section.to), ...(same.length ? { sameHeading: same } : {}), nextHeading: headingAfter(section.to), ...about };
			}
			const from = Math.max(0, Math.min(Number.isInteger(offset) ? offset : 0, source.length));
			let to = Math.min(source.length, from + Math.max(1, Math.min(Number.isInteger(limit) ? limit : PAGE_PART, PAGE_PART)));
			// At a line's end, where there is one in the part.
			if (to < source.length) {
				const end = source.lastIndexOf('\n', to);
				if (end > from) to = end + 1;
			}
			if (from === 0 && to === source.length) return { slug, ...part(from, to), ...about };
			return {
				slug,
				note: `只给了这一部分（第 ${from}–${to} 个字符，共 ${source.length}）：用 offset 读后面的，或用 outline 看目录、用 heading 读一节`, // i18n-ignore: for the AI
				from,
				to,
				next: to < source.length ? to : null,
				nextHeading: to < source.length ? headingAfter(to) : null,
				...part(from, to),
				...about,
			};
		},

		/** The pages whose title or text holds every word of `query`, with the lines they are on. */
		/** @param {{ query: string, limit?: number, under?: string, tag?: string, draft?: boolean, title_only?: boolean, modified_after?: string, modified_before?: string }} args */
		async searchPages({ query, limit, ...filters }) {
			const pages = await searchKept(query, limit, filters);
			const words = typeof query === 'string' ? query.trim().toLowerCase().split(/\s+/u) : [];
			return pages.map((page) => {
				// matches keeps its existing meaning: only real lines in the Markdown body.
				const matchedIn = [];
				const title = page.title.toLowerCase();
				if (words.some((word) => title.includes(word))) matchedIn.push('title');
				if (words.some((word) => page.slug.includes(word))) matchedIn.push('slug');
				if (page.matches.length) matchedIn.push('body');
				return { ...page, matchedIn };
			});
		},

		/**
		 * Search results with stable URIs for pages made through the notes MCP API.
		 * @param {{ query: string, limit?: number, cursor?: string }} args
		 */
		async searchNotes({ query, limit = 30, cursor }) {
			if (typeof query !== 'string' || !query.trim() || query.length > 2000) {
				throw Object.assign(new RetainNoteOpsError(t('搜索 query 必须是 1 到 2000 个字符')), { statusCode: 400, code: 'INVALID_QUERY' });
			}
			const offset = cursor ? decodeNoteCursor(cursor, query) : 0;
			const pageSize = Math.max(1, Math.min(Number.isInteger(limit) ? limit : 30, 100));
			const found = await articles.search(query, { limit: Math.min(offset + pageSize + 1, 10_000) });
			const selected = found.slice(offset, offset + pageSize);
			const results = await Promise.all(selected.map(async (entry) => ({
				uri: noteUriOf(entry.slug, (await articles.read(entry.slug)).source),
				...entry,
			})));
			return {
				results,
				nextCursor: found.length > offset + pageSize && offset + pageSize < 10_000 ? encodeNoteCursor(query, offset + pageSize) : null,
			};
		},

		async getNote({ uri }) {
			return noteRecord(await slugOfNoteUri(uri));
		},

		async listNotes() {
			return Promise.all((await pages()).map(async (page) => {
				const { source } = await articles.read(page.slug);
				return { uri: noteUriOf(page.slug, source), slug: page.slug, title: page.title, description: page.description };
			}));
		},

		/** @param {{ title: string, body?: string, parent?: string, description?: string, tags?: string[], id?: string, requestDigest?: string }} args */
		async createNote({ title, body = '', parent, description, tags, id, requestDigest }) {
			const stableId = id ?? randomUUID();
			if (typeof stableId !== 'string' || !NOTE_ID.test(stableId)) throw new RetainNoteOpsError(t('笔记 ID 无效'));
			const parentSlug = parent ? await slugOfNoteUri(parent) : '';
			for (const page of await pages()) {
				const source = (await articles.read(page.slug)).source;
				if (noteIdOf(source) !== stableId) continue;
				const savedDigest = parseArticleSource(source).frontmatter?.retainnoteCreateDigest;
				if (requestDigest && savedDigest !== requestDigest) {
					throw Object.assign(new RetainNoteOpsError(t('幂等键已用于创建另一篇笔记')), { statusCode: 409, code: 'IDEMPOTENCY_KEY_REUSED' });
				}
				return noteRecord(page.slug);
			}
			const made = await this.createPage({ title, body, parent: parentSlug, description, tags, slug: `note-${stableId}` });
			const original = await articles.read(made.slug);
			let source = setFrontmatterField(original.source, 'retainnoteId', stableId);
			if (requestDigest) source = setFrontmatterField(source, 'retainnoteCreateDigest', requestDigest);
			await write(made.slug, source, original);
			return noteRecord(made.slug);
		},

		async updateNote({ uri, ...change }) {
			const slug = await slugOfNoteUri(uri);
			const updated = await this.updatePage({ slug, ...change });
			return { ...(await noteRecord(slug)), problems: updated.problems };
		},

		/**
		 * The passages (blocks under their headings) of the pages that best answer `query` by its words, rare ones and
		 * those together worth more (BM25, Chinese in pairs of characters; passage-search.mjs); under `scope` (a page and
		 * those under it) when given.
		 */
		/** @param {{ query: string, limit?: number, scope?: string }} args */
		async searchPassages({ query, limit = 10, scope = '' }) {
			if (!String(query ?? '').trim()) throw new RetainNoteOpsError(t('要给出要找的内容（query）'));
			let pages = await articles.textIndex.pages();
			if (scope) {
				const parents = new Map((await articles.list()).map((article) => [article.slug, article.parent]));
				if (!parents.has(scope)) throw new RetainNoteOpsError(t('没有文件夹名为 {slug} 的页面', { slug: scope }));
				const within = (slug) => {
					for (let at = slug, steps = 0; at && steps <= parents.size; at = parents.get(at), steps += 1) if (at === scope) return true;
					return false;
				};
				pages = pages.filter((page) => within(page.slug));
			}
			const passages = searchPassages(pages, String(query), { limit: Math.min(Math.max(1, Number(limit) || 10), 50) });
			return { passages, ...(passages.length ? {} : { note: t('没有找到相关的段落：换几个词，或者用 search_pages 找原样的字') }) };
		},

		/**
		 * The passages nearest in meaning to `query` (a question, a description) in the pages, the drive's files and the
		 * AI panel's conversations, as the RetainNote has indexed them: where each is (a page and its heading, a drive file, a
		 * conversation's page) and its words.
		 */
		/** @param {{ query: string, limit?: number, kinds?: string[] }} args */
		async semanticSearch({ query, limit = 10, kinds }) {
			if (!String(query ?? '').trim()) throw new RetainNoteOpsError(t('要给出要找的意思（query）'));
			// The server owns the index. A tool request must release its own SQLite handle on Windows.
			const meaning = new SemanticIndex({ file: semanticIndexFile(testBlog ?? notes), settings: new EmbeddingSettings(settingsPath) });
			let found;
			try {
				found = await meaning.search(query, { limit, kinds: Array.isArray(kinds) ? kinds : typeof kinds === 'string' ? kinds.split(',') : null });
			} catch (error) {
				throw new RetainNoteOpsError(error instanceof Error ? error.message : String(error));
			} finally {
				meaning.close();
			}
			if (!found.configured) throw new RetainNoteOpsError(t('还没有设置按意思搜：在 RetainNote 的「设置 › AI › 按意思搜」里填向量模型（OpenAI 兼容的 /embeddings），或者用 search_pages 按字找'));
			const driveRoot = found.results.some((hit) => hit.kind === 'drive') ? await drive.root() : null;
			const chats = chatsRootOf(blogRoot);
			const results = found.results.map(({ kind, slug, path, chat, title, heading, passage, score }) => ({
				kind,
				...(kind === 'page' ? { slug, heading } : kind === 'drive' ? { path } : { chat, file: relative(notes, resolve(chats, chat, 'index.md')) }),
				title,
				passage: passage.length > 1200 ? `${passage.slice(0, 1200)}…` : passage,
				score,
			}));
			const said = found.indexing && found.total
				? t('RetainNote 正在建立索引（{done}/{total}），结果可能不全', { done: found.done, total: found.total })
				: results.length ? undefined : t('没有找到：索引可能还没建好（RetainNote 开着时会在后台建立），或者用 search_pages 按字找');
			return { ...(driveRoot ? { driveRoot } : {}), results, ...(said ? { note: said } : {}) };
		},

		/** The linking pages and their mentions, optionally with impact counts. */
		/** @param {{ slug: string, summary?: boolean }} args */
		async backlinks({ slug, summary = false }) {
			const backlinks = await articles.backlinks(slug, { site });
			if (!summary) return backlinks;
			const referringPages = backlinks.length;
			const draftPages = backlinks.filter(({ draft }) => draft).length;
			return {
				slug,
				referringPages,
				publishedPages: referringPages - draftPages,
				draftPages,
				mentionCount: backlinks.reduce((count, page) => count + page.mentions.length, 0),
				backlinks,
			};
		},

		async listTemplates() {
			return { templates: await templates.list() };
		},

		/**
		 * A new page, a draft: `title`, under `parent` (a folder name) when given,
		 * its text `body` (Markdown) when given. Its folder name is made up
		 * (`note-…`) unless `slug` is given; it gets one read from its title when
		 * it is published. Files of the parent its body names (`./img/…`) are copied in.
		 */
		/** @param {{ title?: string, template?: string, parent?: string, body?: string, slug?: string, description?: string, tags?: string[], props?: Record<string, unknown>, link?: boolean, link_after?: string, order?: number, icon?: string, heroImage?: string }} args */
		async createPage({ title, template, parent = '', body, slug, description, tags, props, link = true, link_after: after = '', order, icon, heroImage }) {
			const caption = typeof title === 'string' ? title.trim() : '';
			if ((template === undefined || title !== undefined) && !caption) {
				throw Object.assign(new RetainNoteOpsError(t('标题不能为空，请填写 title 或选择模板')), { statusCode: 400, code: 'INVALID_ARGUMENTS' });
			}
			const rendered = template === undefined ? null : await templates.render(template, { title: caption, useNameAsTitle: true });
			const pageTitle = rendered?.title ?? caption;
			const pageBody = body === undefined ? rendered?.body ?? '' : body;
			const pageTags = tags === undefined ? rendered?.tags : tags;
			const all = await pages();
			const above = parent ? all.find((page) => page.slug === parent) : null;
			if (parent && !above) throw new RetainNoteOpsError(t('上级页面 {parent} 不存在', { parent }));
			// Values are a row's: under a database.
			const values = props === undefined ? undefined : await rowValues(databases, parent, {}, props);
			const folder = slug || freeSlug(autoSlug(), all.map((page) => page.slug));
			// Where the page above links to it, found before it is made (words of it not there: nothing made).
			const linked = parent && link !== false && above?.type !== 'database' ? linkedFrom(await articles.read(parent), folder, pageTitle, after) : null;
			await articles.create({ slug: folder, title: pageTitle, parent, body: pageBody, description, tags: pageTags, props: values, files: parent && typeof pageBody === 'string' ? filesNamed(pageBody) : [], order, icon, heroImage });
			// Linked from the page above, as Notion's page block (a database's rows are not: its table lists them).
			if (linked) await writeParentOf(folder, parent, (source) => linkedFrom({ source }, folder, pageTitle, after) ?? source);
			const saved = await articles.read(folder);
			return { slug: folder, address: `/blog/${folder}/`, parent, revision: saved.revision, modified: saved.modified, ...(rendered ? { title: pageTitle, template: rendered.id } : {}), ...(linked ? { linked: true } : {}) };
		},

		/**
		 * 剪藏网页: the article at `url` read (web-article.mjs: its main text as Markdown, pictures as links, formulas
		 * kept) and made a draft page, as create_page makes one (under `parent`, linked from it); its properties say
		 * where it is from (`source`, `site`). A page with too little read (one made by its JavaScript) is said so.
		 */
		/** @param {{ url: string, parent?: string, link?: boolean, link_after?: string }} args */
		async clipUrl({ url, parent = '', link = true, link_after = '' }) {
			if (parent) await find(parent);
			const { fetchArticle, withClipSource } = await web();
			const article = await fetchArticle(url);
			const made = await this.createPage({ title: article.title, parent, body: article.markdown, link, link_after });
			const { source, revision } = await articles.read(made.slug);
			await articles.save(made.slug, { source: withClipSource(source, { url: article.finalUrl, site: article.site }), expectedRevision: revision });
			return { ...made, title: article.title, source: article.finalUrl, site: article.site, chars: article.chars, truncated: article.truncated, ...(article.rendered ? { rendered: true } : {}) };
		},

		/** A page of the web read (web_fetch): its article as Markdown (other text as it is), a part at a time. */
		async webFetch(args) {
			return (await web()).webFetch(args ?? {});
		},

		/** The web searched (web_search, DuckDuckGo): titles, addresses, what each says. */
		async webSearch(args) {
			return (await web()).webSearch(args ?? {});
		},

		/** @param {{ slug: string, edits?: PageReplacement[], old?: string, new?: string, all?: boolean }} args */
		async editPage({ slug, edits, old, new: replacement, all }) {
			const batch = edits !== undefined;
			if (batch && (!Array.isArray(edits) || !edits.length || edits.length > MAX_PAGE_EDITS || old !== undefined || replacement !== undefined || all !== undefined)) {
				throw new RetainNoteOpsError(t('edits 要给 1 到 {limit} 条替换，不能同时给旧的单处参数', { limit: MAX_PAGE_EDITS }));
			}
			const replacements = batch ? edits : [{ old, new: replacement, all }];
			for (const edit of replacements) {
				if (typeof edit?.old !== 'string' || !edit.old) throw new RetainNoteOpsError(t('old 不能为空：写正文里要改的那段原文'));
				if (typeof edit.new !== 'string') throw new RetainNoteOpsError(t('new 要是文字'));
				if (edit.all !== undefined && typeof edit.all !== 'boolean') throw new RetainNoteOpsError(t('all 要是布尔值'));
			}
			/** @type {ReturnType<typeof planPageEdits>['changes']} */
			let changes;
			const { problems, revision } = await articles.save(slug, (source) => {
				const plan = planPageEdits(source, replacements, slug);
				changes = plan.changes;
				return plan.source;
			}, keepBeforeChange(slug));
			const changed = changes.reduce((total, edit) => total + edit.count, 0);
			const result = { slug, changed, line: changes[0].line, problems };
			return batch ? { ...result, changes, revision } : { ...result, revision };
		},

		/**
		 * A page's text changed by its blocks (@blog/document/block-edits.ts), all of `edits` or none: `ids` in the
		 * result are what the blocks of each edit are called now. A change that takes away the block of a page under this
		 * one is refused unless it says what becomes of that page (`child_pages`: 'keep', only the block goes; 'trash').
		 * @param {{ slug: string, edits: import('@blog/document/block-edits.ts').BlockEdit[], child_pages?: 'keep' | 'trash' }} args
		 */
		async editBlocks({ slug, edits, child_pages: childPages }) {
			if (!Array.isArray(edits) || !edits.length || edits.length > MAX_PAGE_EDITS || edits.some((edit) => !edit || typeof edit !== 'object')) {
				throw refusedAs('INVALID_ARGUMENTS', t('edits 要给 1 到 {limit} 条改动', { limit: MAX_PAGE_EDITS }), t('每条写成 {"op": "insert", "section": "标题", "markdown": "内容"} 这样'));
			}
			if (childPages !== undefined && childPages !== 'keep' && childPages !== 'trash') throw refusedAs('INVALID_ARGUMENTS', t('child_pages 只能是 keep 或 trash'), t('keep 只去掉块，trash 把页面也移到回收站'));
			const under = await pagesUnder(slug);
			let going = [];
			const { done, above, problems, revision } = await saveBody(slug, (body) => {
				const plan = editBlocks(body, edits);
				going = plan.lostPages.filter((page) => under.has(page));
				if (going.length && !childPages) {
					throw refusedAs('CHILD_PAGE_AFFECTED', t('没有改：这样会去掉 {count} 个子页面的块', { count: going.length }), t('要去掉就写明 child_pages：keep 只去掉块，页面还在；trash 把页面移到回收站'), going.map((page) => ({ slug: page, title: under.get(page) })));
				}
				return plan;
			});
			// The text is saved by now: a page that will not go is said, not a failure of the whole.
			const trashed = [];
			const left = [];
			for (const page of childPages === 'trash' ? going : []) {
				try {
					trashed.push(...(await this.deletePage({ slug: page })).trashed);
				} catch (error) {
					left.push({ slug: page, error: error instanceof Error ? error.message : String(error) });
				}
			}
			return {
				slug,
				edits: done.results.map(({ line, ...result }) => ({ ...result, ...(line ? { line: line + above } : {}) })),
				...(done.merged.length ? { merged: done.merged, note: '相邻的列表并成了一个（merged 是它现在的编号）' } : {}), // i18n-ignore: for the AI
				...(done.activated.length ? { activated: done.activated } : {}),
				...(going.length ? { childPages: going, ...(trashed.length ? { trashed } : {}), ...(left.length ? { notTrashed: left } : {}) } : {}),
				problems,
				revision,
			};
		},

		/**
		 * Blocks of the page `slug` moved to the page `to` (ArticleRepository.moveBlocks): the block `id`, those from it to
		 * `through`, or the section `heading` begins; put where `before`, `after`, `section`, `at` say (its end without).
		 * @param {{ slug: string, to: string, id?: string, through?: string, heading?: string, before?: string, after?: string, section?: string, at?: 'start' | 'end' }} args
		 */
		async moveBlocks({ slug, to, id, through, heading, ...place }) {
			if (slug === to) throw refusedAs('INVALID_ARGUMENTS', t('两页是同一页'), t('在一页里移动用 edit_blocks 的 move'));
			if ((id === undefined) === (heading === undefined) || (heading !== undefined && through !== undefined)) {
				throw refusedAs('INVALID_ARGUMENTS', t('要移哪些没写清楚'), t('写 id（连续几块再加 through），或者只写 heading 移一整节'));
			}
			const all = new Set((await pages()).map((page) => page.slug));
			for (const page of [slug, to]) if (!all.has(page)) throw noPage(page);
			const where = Object.fromEntries(Object.entries(place).filter(([, value]) => value !== undefined));
			const { target, source, children, copied, renamed, above } = await articles.moveBlocks(slug, to, heading !== undefined ? { section: heading } : { id, through }, Object.keys(where).length ? where : { at: 'end' });
			return {
				slug, to, ids: target.ids,
				...(target.line ? { line: target.line + above } : {}),
				...(target.merged.length || source.merged.length ? { merged: { [slug]: source.merged, [to]: target.merged }, note: '相邻的列表并成了一个（merged 是它现在的编号）' } : {}), // i18n-ignore: for the AI
				...(target.activated.length ? { activated: target.activated } : {}),
				...(renamed.length ? { renamedNotes: renamed } : {}),
				...(Object.keys(copied).length ? { renamedFiles: copied } : {}),
				...(children.length ? { movedPages: children } : {}),
			};
		},

		/**
		 * One cell of one table of a page's text: the table by its block (`table`), or the only one in a section or the page.
		 * `cells`: several of that table, in order, all or none.
		 * @param {{ slug: string, table?: string, section?: string, row?: number | string, column?: number | string, value?: string, cells?: Array<{ row: number | string, column: number | string, value: string }> }} args
		 */
		async setCell({ slug, cells, ...cell }) {
			const whole = (each) => each && typeof each === 'object' && each.row !== undefined && each.column !== undefined && each.value !== undefined;
			if (cells !== undefined) {
				if ([cell.row, cell.column, cell.value].some((each) => each !== undefined)) throw refusedAs('INVALID_ARGUMENTS', t('cells 和 row、column、value 只给一种'), t('改几格就都写进 cells'));
				if (!Array.isArray(cells) || !cells.length || cells.length > MAX_PAGE_EDITS || !cells.every(whole)) {
					throw refusedAs('INVALID_ARGUMENTS', t('cells 要给 1 到 {limit} 格', { limit: MAX_PAGE_EDITS }), t('每格写成 {"row": "HF", "column": "能量", "value": "-76.4"} 这样'));
				}
				const { table, section } = cell;
				const { done, above, problems, revision } = await saveBody(slug, (body) => {
					let now = { body, id: undefined };
					const changed = cells.map(({ row, column, value }, index) => {
						try {
							now = setTableCell(now.body, now.id === undefined ? { table, section, row, column, value } : { table: now.id, row, column, value });
						} catch (error) {
							if (error instanceof Error) error.message = t('第 {index} 格不行，什么都没改：{error}', { index: index + 1, error: error.message });
							throw error;
						}
						const { body: _body, id: _id, ...said } = now;
						return said;
					});
					return { body: now.body, id: now.id, changed };
				});
				return { slug, table: done.id, cells: done.changed.map(({ line, ...said }) => ({ ...said, line: line + above })), problems, revision };
			}
			if (!whole(cell)) throw refusedAs('INVALID_ARGUMENTS', t('要给 row、column 和 value'), t('一次改几格就用 cells'));
			const { done, above, problems, revision } = await saveBody(slug, (body) => setTableCell(body, cell));
			const { body: _body, id, line, ...changed } = done;
			return { slug, table: id, ...changed, line: line + above, problems, revision };
		},

		/**
		 * A database (数据库): a page of its own, its rows the pages made under it; its columns (`columns`: name, type,
		 * options), shown as a table. Under `parent` when given, and shown in that page (a block at its end naming it)
		 * unless `show` is false (then a page under it, as a full-page database).
		 */
		/** @param {{ title: string, parent?: string, columns?: unknown[], show?: boolean, slug?: string }} args */
		async createDatabase({ title, parent = '', columns = [], show = true, slug: wanted }) {
			if (!title?.trim()) throw new RetainNoteOpsError(t('标题不能为空'));
			if (parent) await find(parent);
			if (!Array.isArray(columns)) throw new RetainNoteOpsError(t('columns 要写成列表：[{"name": "方法", "type": "select", "options": ["B3LYP"]}]'));
			const { slug } = await databases.create({ ...(wanted ? { slug: wanted } : {}), title: title.trim(), parent, config: { columns } });
			if (parent && show) {
				await writeParentOf(slug, parent, (source) => {
					const document = parseRetainNoteDocument(source);
					return replaceRetainNoteDocumentBody(document, withBlockAtEnd(document.body.raw, `\`\`\`database\n${referenceText(slug)}\n\`\`\``));
				});
			}
			return { slug, address: `/blog/${slug}/`, parent, columns: (await databases.config(slug))?.columns ?? [] };
		},

		/**
		 * The database `database` (its page's folder name, or that of a page showing one database): its columns, views
		 * and rows with their values, as the view `view` shows them, or picked out by `where`, ordered by `sort`, found
		 * by `query`; `offset`, `limit` of them (database-tools.mjs).
		 * @param {{ database: string, view?: string, where?: unknown[], sort?: unknown[], query?: string, offset?: number, limit?: number }} args
		 */
		async readDatabase({ database, ...asked }) {
			const { slug, info } = await databaseNamed(database);
			const rows = await databases.rows(slug);
			return { database: slug, title: info.title, ...described(info.config), ...pickedRows(rows, info.config, asked) };
		},

		/**
		 * Values set in rows of one database (`rows`: their folder names, up to CHANGED_MAX; `props`: column → value, null
		 * taking one away), each checked against its column's kind first (a wrong one: nothing written); a choice not
		 * among a column's yet made one of them. `title`: one row's title. Written as the table writes a cell
		 * (Databases.setValues, setTitle: the text before kept in the page's history).
		 * `database`: the one they are to be in, when said.
		 * @param {{ rows: string[] | string, props?: Record<string, unknown>, title?: string, database?: string }} args
		 */
		async setRowProps({ rows, props, title, database: said }) {
			const slugs = [...new Set((Array.isArray(rows) ? rows : typeof rows === 'string' ? [rows] : []).map((row) => String(row).trim()).filter(Boolean))];
			if (!slugs.length) throw new RetainNoteOpsError(t('rows 要写成行的文件夹名的列表'));
			if (slugs.length > CHANGED_MAX) throw new RetainNoteOpsError(t('一次最多改 {count} 行', { count: CHANGED_MAX }));
			if (props === undefined && title === undefined) throw new RetainNoteOpsError(t('要给 props 或 title'));
			if (title !== undefined && (typeof title !== 'string' || !title.trim())) throw new RetainNoteOpsError(t('title 不能为空'));
			if (title !== undefined && slugs.length > 1) throw new RetainNoteOpsError(t('title 只能在改一行时给'));
			const all = await pages();
			const parents = new Set();
			for (const slug of slugs) {
				const page = all.find((entry) => entry.slug === slug);
				if (!page) throw new RetainNoteOpsError(t('没有文件夹名为 {slug} 的页面', { slug }));
				parents.add(page.parent ?? '');
			}
			if (parents.size > 1) throw new RetainNoteOpsError(t('这些行不在同一个数据库里：一次只改一个数据库的行'));
			const [database] = parents;
			const config = database ? await databases.config(database) : null;
			if (!config) throw new RetainNoteOpsError(t('{slug} 不是数据库的行（它的上级不是数据库页面）', { slug: slugs[0] }));
			if (said !== undefined && (await databaseNamed(said)).slug !== database) throw new RetainNoteOpsError(t('这些行在数据库 {database} 里，不在 {said} 里', { database, said }));
			const { entries, added } = props === undefined ? { entries: [], added: {} } : checkedValues(config, props);
			for (const [column, options] of Object.entries(added)) for (const option of options) await databases.addOption(database, column, option);
			for (const slug of slugs) {
				if (entries.length) await databases.setValues(slug, entries);
				if (title !== undefined) await databases.setTitle(slug, title.trim());
			}
			return { database, rows: slugs, changed: entries.map(({ column, value }) => ({ column, value })), ...(title !== undefined ? { title: title.trim() } : {}), ...(Object.keys(added).length ? { optionsAdded: added } : {}) };
		},

		/**
		 * The database `database` changed by `ops`, in order (database-tools.mjs's plannedEdits): columns added, renamed,
		 * taken away, of another kind, choices added; views added, changed, taken away; its name; rows added and taken away (to the trash). All worked out
		 * first: one step not right, nothing written. Then written as the table writes them: its settings
		 * (Databases.setConfig), every row's values (changeColumns), each kept in its page's history first; rows made as
		 * its 新建 makes them (addRow, last), taken away as a page is deleted.
		 * @param {{ database: string, ops: unknown[] }} args
		 */
		async editDatabase({ database, ops: steps }) {
			const { slug, info } = await databaseNamed(database);
			const plan = plannedEdits(info.config, await databases.rows(slug), steps);
			await databases.setConfig(slug, JSON.parse(writeConfig(plan.config)));
			if (plan.removed.length) await databases.changeColumns(slug, { removed: plan.removed });
			if (Object.keys(plan.renames).length || Object.keys(plan.types).length) await databases.changeColumns(slug, { renames: plan.renames, types: plan.types });
			if (plan.title) await databases.setTitle(slug, plan.title);
			const added = [];
			for (const row of plan.adds) {
				const made = freeSlug(autoSlug(), (await pages()).map((page) => page.slug));
				await databases.addRow(slug, { slug: made, title: row.title, props: row.props });
				added.push(made);
			}
			const removed = [];
			for (const row of plan.removes) removed.push(...(await this.deletePage({ slug: row })).trashed);
			const config = (await databases.config(slug)) ?? plan.config;
			return { database: slug, done: plan.said, ...described(config), ...(added.length ? { rowsAdded: added } : {}), ...(removed.length ? { trashed: removed } : {}) };
		},

		/**
		 * A page's text and properties changed: `body` (Markdown, the whole text
		 * after the properties), and any of `title`, `description`, `tags`,
		 * `icon`. The text before is kept in its history.
		 */
		/** @param {{ slug: string, body?: string, title?: string, description?: string, tags?: string[], icon?: string, heroImage?: string, props?: Record<string, unknown> }} args */
		async updatePage({ slug, body, title, description, tags, icon, heroImage, props }) {
			const original = await articles.read(slug);
			if (heroImage) {
				const path = heroImage.replace(/^\.\//u, '');
				if (!(await manager.list(slug)).some((entry) => entry.path === path && entry.kind === 'file')) {
					throw refusedAs('FILE_NOT_FOUND', t('这一页没有 {path}', { path }), t('先用 add_file 把图放进这一页，再写它返回的路径'));
				}
			}
			const { source, properties } = original;
			let next = source;
			if (title !== undefined || description !== undefined || tags !== undefined || icon !== undefined || heroImage !== undefined) {
				next = updateRetainNoteFrontmatter(next, {
					...properties,
					...(title !== undefined ? { title } : {}),
					...(description !== undefined ? { description } : {}),
					...(tags !== undefined ? { tags } : {}),
					...(icon !== undefined ? { icon } : {}),
					...(heroImage !== undefined ? { cover: heroImage && `./${heroImage.replace(/^\.\//u, '')}` } : {}),
				});
			}
			if (body !== undefined) next = replaceRetainNoteDocumentBody(parseRetainNoteDocument(next), `${body.replace(/\s*$/u, '')}\n`);
			if (props !== undefined) {
				const frontmatter = parseArticleSource(source).frontmatter;
				const values = await rowValues(databases, frontmatter?.parent, frontmatter?.props ?? {}, props);
				next = setFrontmatterProps(next, Object.keys(values).length ? values : null);
			}
			await write(slug, next, original);
			const saved = await articles.read(slug);
			const page = (await pages()).find((entry) => entry.slug === slug);
			return { slug, address: page ? address(page) : `/blog/${slug}/`, revision: saved.revision, modified: saved.modified, problems: saved.problems };
		},

		/**
		 * Puts a page under another (`parent`, a folder name), or at the top with
		 * `parent` empty; with `before` or `after` (a page under the same one),
		 * just there. Not under itself, nor under a page under it. Under a database, a row of it, as in the RetainNote
		 * (Databases.movePage). `slugs`: several at once, in this order (Databases.movePages).
		 */
		/** @param {{ slug?: string, slugs?: string[], parent?: string, before?: string, after?: string }} args */
		async movePage({ slug, slugs, parent = '', before, after }) {
			const place = { before: before ?? '', after: after ?? '' };
			if (slug !== undefined && slugs === undefined) return databases.movePage(slug, parent, place);
			return databases.movePages(movedTogether(slug, slugs), parent, place);
		},

		/** Another folder name (its address on the blog): the links to it in the other pages follow it. */
		renamePage({ slug, to }) {
			return articles.rename(slug, to, { site });
		},

		/**
		 * 复制一份, as the RetainNote's menu does (ArticleRepository.duplicate): the page alone, not those under it, where
		 * it is in the tree. `title`: the copy's; `parent`: put under that page ('' the top), as movePage puts one there.
		 * @param {{ slug: string, title?: string, parent?: string }} args
		 */
		async duplicatePage({ slug, title, parent }) {
			if (title !== undefined && (typeof title !== 'string' || !title.trim())) throw refusedAs('INVALID_ARGUMENTS', t('标题不能为空'), t('不给 title 就用原标题加「（副本）」'));
			const all = await pages();
			const page = all.find((entry) => entry.slug === slug);
			if (!page) throw noPage(slug);
			if (parent && !all.some((entry) => entry.slug === parent)) throw noPage(parent);
			const { slug: made } = await articles.duplicate(slug, freeSlug(`${slug}-copy`, all.map((entry) => entry.slug)), { title: title?.trim() });
			if (parent !== undefined && parent !== (page.parent ?? '')) {
				try {
					await articles.setParent(made, parent);
				} catch (error) {
					await articles.exclusive(made, () => manager.trashArticle(made)).catch((failed) => {
						console.warn(`[retainnote] 没能收走刚建的 ${made}：${failed instanceof Error ? failed.message : failed}`); // i18n-ignore: developer log
					});
					throw error;
				}
			}
			const copy = await articles.read(made);
			return { slug: made, address: address({ slug: made, kind: copy.properties.kind }), title: copy.properties.title, parent: copy.properties.parent, draft: copy.properties.draft, from: slug, revision: copy.revision, modified: copy.modified, problems: copy.problems };
		},

		/**
		 * 转成子页面: the section a heading begins (its text `heading`, the first
		 * so if several; to the next heading as high or higher) made a page under
		 * this one, the heading its title, the files it names copied; in its
		 * place, a link to the new page. The section changed meanwhile: refused, no page made.
		 */
		async splitPage({ slug, heading }) {
			const { raw } = parseRetainNoteDocument((await articles.read(slug)).source).body;
			const section = sectionTakenOut(raw, heading);
			if (!section) throw new RetainNoteOpsError(markdownSection(raw, heading) ? t('标题「{heading}」在折叠块或分栏里，不能单独拆出去：先把它移到外面', { heading }) : t('这篇里没有标题「{heading}」', { heading }));
			const all = await pages();
			const folder = freeSlug(autoSlug(), all.map((page) => page.slug));
			await articles.create({
				slug: folder, title: section.title, parent: slug, body: section.text, files: filesNamed(section.text),
				// The page as it is by now: what else was written in it stays; the section itself changed, it is not the one copied.
				inParent: (source) => {
					const document = parseRetainNoteDocument(source);
					const now = sectionTakenOut(document.body.raw, heading);
					if (now?.whole !== section.whole) {
						throw new ArticleConflictError(t('「{heading}」这一节刚被别处改过，没有拆，正文没动：重新读这一页，确认后再拆一次', { heading }));
					}
					return replaceRetainNoteDocumentBody(document, now.without(pageLinkLine(folder, section.title)));
				},
			});
			return { slug: folder, title: section.title, address: `/blog/${folder}/`, parent: slug };
		},

		/** 并入上级页面: its text a section of the page it is under (in place of the link to it), itself to the trash. */
		async mergePage({ slug }) {
			return articles.merge(slug, { site, before: (parent, source) => history.keep(parent, source, 'before-change'), trash: (page) => manager.trashPlace(page) });
		},

		/**
		 * To the trash, from where `restorePage` brings it back (30 days): with
		 * the pages under it (`children: 'delete'`, the default), or alone, those
		 * under it put under the page it was under (`children: 'lift'`).
		 */
		/** @param {{ slug: string, children?: 'delete' | 'lift' }} args */
		async deletePage({ slug, children = 'delete' }) {
			await find(slug);
			return articles.trash(slug, { lift: children === 'lift', place: (page) => manager.trashPlace(page) });
		},

		/** What is in the trash. */
		async listTrash() {
			return (await manager.listTrash()).filter((entry) => entry.kind === 'article');
		},

		/** Brings back a page from the trash (`trashed` as listed). */
		async restorePage({ trashed }) {
			return articles.exclusive(trashedSlug(trashed), () => manager.restoreArticle(trashed));
		},

		/** What would stop the blog's build, or show broken on the page, if it were published as it is now. */
		async checkPage({ slug }) {
			const { source } = await articles.read(slug);
			const issues = await checkArticle(blogRoot, slug, source);
			const errors = issues.filter((issue) => issue.severity === 'error').length;
			// Said in so many words: nothing found is passed, not a check that did not run.
			return { ok: errors === 0, errors, warnings: issues.length - errors, issues };
		},

		/** Its widgets run in a headless browser: what went wrong, what they drew, a picture of each; steps done in one, as the author would (widget-check.mjs). */
		async checkWidgets({ slug, widget, steps }) {
			const { source } = await articles.read(slug);
			return checkWidgets(articleBundlePaths(blogRoot, slug).directory, source, { only: Number.isInteger(widget) ? widget : null, steps: steps ?? null });
		},

		/** How each kind of block is written (block-guide.mjs: loaded when asked, with the plugins that tell theirs). */
		async blockGuide({ kind } = {}) {
			const { blockGuide } = await import('../server/articles/block-guide.mjs');
			return blockGuide(kind);
		},

		/** How the page shows, block by block, in words (article-preview.mjs). */
		async previewPage({ slug, from }) {
			const { source } = await articles.read(slug);
			return previewArticle(blogRoot, slug, source, { from: Number.isInteger(from) && from > 0 ? from : 1 });
		},

		/**
		 * Published: no longer a draft, after the check before publishing (refused
		 * when it finds what would stop the build, or the page changed since it was checked). A page with a made-up folder
		 * name gets one read from its title, its address from now on (the links
		 * to it follow). The site goes up once it is pushed.
		 */
		async publishPage({ slug }) {
			const original = await articles.read(slug);
			const { source, properties } = original;
			const errors = (await checkArticle(blogRoot, slug, source)).filter((issue) => issue.severity === 'error');
			if (errors.length) throw new RetainNoteOpsError(t('发布前检查没通过：{problems}', { problems: errors.map((issue) => issue.message).join('；') }));
			await write(slug, updateRetainNoteFrontmatter(source, { ...properties, draft: false }), original);
			let at = slug;
			if (isAutoSlug(slug)) {
				const wanted = readableSlug(properties.title);
				if (wanted && !isAutoSlug(wanted)) {
					at = freeSlug(wanted, (await pages()).map((page) => page.slug));
					await articles.rename(slug, at, { site });
				}
			}
			const page = await find(at);
			return { slug: at, address: address(page) };
		},

		/** A draft again: off the blog at its next build. */
		async unpublishPage({ slug }) {
			await write(slug, (source) => updateRetainNoteFrontmatter(source, { ...articleProperties(source), draft: true }));
			return { slug, draft: true };
		},

		/** Commits the page's folder to git (and folders of pages gone), with `message`. Not pushed. */
		commitPage({ slug, message }) {
			return git.commit(slug, message);
		},

		/** What git has not committed yet, by page; of one page (`slug`): new, modified, vanished, or clean. */
		async gitStatus({ slug } = {}) {
			const status = await git.status();
			if (typeof slug !== 'string' || !slug) return status.available ? status : {
				...status, hint: t('笔记目录没有可用的 Git 仓库，无法提交页面。仍可用 list-history 查看笔记历史。'),
			};
			const state = status.changed[slug] ?? (status.vanished.includes(slug) ? 'vanished' : 'clean');
			return { available: status.available, slug, state };
		},

		/** The versions kept of a page (before each change made on disk, before restoring), newest first. */
		listHistory({ slug }) {
			return history.list(slug);
		},

		/** One kept version of a page: its whole Markdown. */
		async readHistory({ slug, name }) {
			return { slug, name, source: await history.read(slug, name) };
		},

		/**
		 * An earlier version's text brought back, as the RetainNote's 历史版本 does (ArticleSession.restoreVersion): the
		 * text only, so the page stays where it is in the tree, a draft or not, with its title and values. What is there
		 * now is kept in the history first; that failing, or the page changed meanwhile, nothing is written.
		 * @param {{ slug: string, name: string }} args
		 */
		async restoreHistory({ slug, name }) {
			let version;
			let page;
			try {
				// Read before anything is kept: keeping one more may drop the oldest, which may be this one.
				version = await history.read(slug, name);
				page = await articles.read(slug);
			} catch (error) {
				if (error?.name === 'ArticleNotFoundError') throw noPage(slug);
				if (error?.statusCode === 404) throw refusedAs('VERSION_NOT_FOUND', error.message, t('用 list_history 看这一页有哪些版本'));
				if (error?.statusCode === 400) throw refusedAs('INVALID_ARGUMENTS', error.message, t('slug 是页面的文件夹名，name 照 list_history 给出的写'));
				throw error;
			}
			const now = parseRetainNoteDocument(page.source);
			const { raw } = parseRetainNoteDocument(version).body;
			if (raw === now.body.raw) return { slug, name, restored: false, note: '正文和这个版本一样，没有改动', revision: page.revision, problems: page.problems }; // i18n-ignore: for the AI
			// Not by the save's `before`, which lets a version that cannot be kept go: here it is the way back.
			const kept = (await history.keep(slug, page.source, 'before-restore')).name ?? (await history.list(slug))[0].name;
			const { revision, problems } = await articles.save(slug, { source: replaceRetainNoteDocumentBody(now, raw), expectedRevision: page.revision });
			return { slug, name, restored: true, kept, revision, problems };
		},

		/**
		 * Pages an AI made or changed that the author has not looked at yet (待看,
		 * server/articles/to-review.mjs, the same list the server keeps in
		 * chats/to-review.json; kept only while RetainNote runs). The editor's inline
		 * accept/reject of one change is page-side state and is not reported here.
		 */
		async listPendingReview({ slug } = {}) {
			const review = new ToReview({ file: resolve(chatsRootOf(blogRoot), 'to-review.json'), blogRoot });
			if (!slug) return review.list();
			const page = await review.page(slug);
			return { slug, pending: page !== null, ...(page ? { page } : {}) };
		},

		/**
		 * What became of a page since a version of it kept: `name`'s, else the first kept from `since` on (a version is
		 * what was there before a change, so that one is what the page was then), else the newest.
		 * @param {{ slug: string, since?: string, name?: string }} args
		 */
		async pageChanges({ slug, since, name }) {
			await attachedPage(slug);
			const from = since === undefined ? null : timeOf(since, 'since');
			const [page, versions] = await Promise.all([articles.read(slug), history.list(slug)]);
			const version = name !== undefined ? versions.find((entry) => entry.name === name) : from === null ? versions[0] : versions.findLast((entry) => new Date(entry.time).getTime() >= from);
			if (name !== undefined && !version) throw refusedAs('VERSION_NOT_FOUND', t('找不到这个历史版本'), t('用 list_history 看这一页有哪些版本'));
			if (!version) {
				const newer = from === null || page.modified >= from;
				return { slug, from: null, added: 0, removed: 0, changes: [], note: newer ? '没有可以比的历史版本：可能是新建的，或者改之前没有存' : '这段时间没有改过' }; // i18n-ignore: for the AI
			}
			const lines = (text) => text.split(/\r\n|\r|\n/u);
			const changes = [];
			let line = 1;
			let open = null;
			let added = 0;
			let removed = 0;
			for (const { op, text } of diffLines(lines(await history.read(slug, version.name)), lines(page.source))) {
				if (op === 'same') {
					open = null;
					line += 1;
					continue;
				}
				if (!open) changes.push((open = { line, removed: [], added: [] }));
				open[op].push(text);
				if (op === 'added') {
					added += 1;
					line += 1;
				} else removed += 1;
			}
			// The first of a page rewritten; the whole of either is read_page's and read_history's.
			let length = 0;
			const shown = changes.filter((change) => (length += JSON.stringify(change).length) <= PAGE_PART);
			return { slug, from: { name: version.name, time: version.time, reason: version.reason }, added, removed, changes: shown, ...(shown.length < changes.length ? { cut: changes.length - shown.length } : {}), revision: page.revision };
		},

		/**
		 * A file put in a page's folder: words given, or what is at a public address (as Notion's create-attachment).
		 * The page's text stays as it is.
		 * @param {{ slug: string, name?: string, content?: string, url?: string, replace?: boolean }} args
		 */
		async addFile({ slug, name, content, url, replace = false }) {
			await attachedPage(slug);
			if ((content === undefined) === (url === undefined)) throw refusedAs('INVALID_ARGUMENTS', t('content 和 url 要给一个，只给一个'), t('文字内容用 content，网上的文件用 url'));
			if (url === undefined && !name) throw refusedAs('INVALID_ARGUMENTS', t('给 content 时要写文件名 name'), t('例如 能量.csv'));
			let body;
			let file = name;
			if (url !== undefined) {
				const { fetchBytes } = await import('../server/web/web-fetch.mjs');
				const got = await fetchBytes(url, { maxBytes: ADD_FILE_BYTES, timeout: 60_000, accept: '*/*' });
				body = got.body;
				file ||= /^image\//iu.test(got.contentType) ? webPictureName(got.finalUrl, got.contentType) : lastPart(got.finalUrl);
				if (!extname(file)) throw refusedAs('INVALID_ARGUMENTS', t('从网址看不出文件名，请写 name'), t('带扩展名，例如 论文.pdf'));
			} else body = Buffer.from(content, 'utf8');
			const picture = PICTURE_FILE.test(file);
			const saved = await manager.upload(slug, picture ? 'img' : 'assets', file, Readable.from([body]), { replace });
			const shown = saved.path.split('/').at(-1);
			return { slug, path: saved.path, size: saved.size, markdown: `${picture ? '!' : ''}[${shown.replace(/[\\[\]]/gu, '\\$&')}](<./${saved.path}>)` };
		},

		/**
		 * The files attached to a page, or those of every page with `name` in their names.
		 * @param {{ slug?: string, name?: string, offset?: number, limit?: number }} args
		 */
		async listFiles({ slug, name, offset, limit } = {}) {
			if (slug) await attachedPage(slug);
			return pageFiles.list({ slug, name, offset, limit });
		},

		/**
		 * The attached files whose words hold those of `query`, with the lines they are on.
		 * @param {{ query: string, slug?: string, offset?: number, limit?: number, wait?: number }} args `wait`: how long
		 * files not read yet are waited for (ms); not one of the operation's own, for the tests
		 */
		async searchFiles({ query, slug, offset = 0, limit = 20, wait }) {
			if (typeof query !== 'string' || !query.trim()) throw new RetainNoteOpsError(t('要给出找什么（query）'));
			if (slug) await attachedPage(slug);
			const from = Math.max(0, Math.trunc(Number(offset)) || 0);
			const most = Math.max(1, Math.min(Math.trunc(Number(limit)) || 20, 100));
			const { results, indexing, unread } = await filesText.lines(query, { slug, wait });
			const titles = new Map((await pages()).map((page) => [page.slug, page.title]));
			return {
				files: results.slice(from, from + most).map(({ slug: page, path, ...found }) => ({ slug: page, title: titles.get(page) ?? page, path, ...found })),
				total: results.length,
				next: from + most < results.length ? from + most : null,
				...(indexing ? { indexing: true, note: '还有附件没读完，这里没有的不等于没有：过一会儿用同样的参数再搜一次' } : {}), // i18n-ignore: for the AI
				...(unread.length ? {
					unread: {
						total: unread.length,
						files: unread.slice(0, 10).map((file) => ({
							slug: file.slug,
							path: file.path,
							reason: file.error ?? (/\.pdf$/iu.test(file.path) && !file.pdftotext ? t('读 PDF 的文字要用 pdftotext（poppler），这台电脑上没有找到') : t('文件太大，没有读')),
						})),
					},
				} : {}),
			};
		},

		/**
		 * What is in a file attached to a page, a part at a time (page-files.mjs).
		 * @param {{ slug: string, path: string, sheet?: string, range?: string, offset?: number, limit?: number }} args
		 */
		async readPageFile({ slug, path, sheet, range, offset, limit }) {
			await attachedPage(slug);
			return pageFiles.read({ slug, path, sheet, range, offset, limit });
		},

		/** Files in the drive (资料库) whose name or words hold `query`: where the drive is, and each file's path in it. */
		/** @param {{ query: string, limit?: number }} args */
		async searchDrive({ query, limit }) {
			const root = await drive.root();
			if (!root) throw new RetainNoteOpsError(t('还没有选资料库的文件夹（在 RetainNote 的「资料库」里选）'));
			const found = await new DriveText(drive).search(query, { limit });
			return { root, ...found };
		},

		/** The author's apps (apps/): what each is, where its code is, the blocks it gives. */
		async listApps() {
			const apps = new MiniApps(resolve(notes, 'apps'), { builtIn: resolve(projectRoot, 'apps') });
			// The author's from their notes' folder (where an AI works), the RetainNote's own (代码库…) whole.
			const said = (path) => (path && !relative(notes, path).startsWith('..') ? relative(notes, path) || '.' : path);
			return Promise.all((await apps.list()).map(async (app) => ({
				id: app.id,
				name: app.name,
				description: app.description,
				kind: app.kind,
				folder: said(await apps.folderOf(app.id)),
				...(app.kind === 'project' ? { code: said(await apps.root(app.id)) } : {}),
				blocks: app.blocks.map((block) => block.fence),
				...(app.problem ? { problem: app.problem } : {}),
			})));
		},

		/** 代码仓库: the repositories it shows (the RetainNote's own in repos/, and those of this machine added). */
		async listRepos() {
			return repositories.list();
		},

		/** One of this machine added to 代码仓库; or, `found`, those in the usual places not added yet. */
		async addRepo({ path, found } = {}) {
			if (found) return { found: await repositories.discover() };
			if (!path) throw new RetainNoteOpsError(t('要给出仓库的路径，或者 found: true 先找一找'));
			return { added: await repositories.add(path) };
		},

		/** A repository of the RetainNote's own made: repos/<name>/, git, a README, committed. */
		async createRepo({ name, description }) {
			return { created: await repositories.create({ name, description }) };
		},

		/** One added taken off 代码仓库's list (its folder left as it is). */
		async removeRepo({ id }) {
			return { removed: await repositories.remove(id) };
		},

		/** How an app is now, asked of the RetainNote running (its server's state and output, its pages' errors). */
		/**
		 * The last `turns` turns of a conversation of the AI panel (chats/<id>/ai/conversation.json, as last written):
		 * what the author said, what the AI said in the end, the notices put in it.
		 */
		/** @param {{ id: string, turns?: number }} asked */
		async readConversation({ id, turns = 3 }) {
			const store = new ChatStore(chatsRootOf(blogRoot));
			let record;
			try {
				record = await store.read(String(id ?? '').trim());
			} catch (error) {
				throw new RetainNoteOpsError(error?.statusCode === 404 ? t('没有这个对话：{id}', { id }) : error instanceof Error ? error.message : String(error));
			}
			return conversationTurns(record, Math.min(20, Math.max(1, Number(turns) || 3)));
		},
		/**
		 * What the AI tells the author (notify/ai-messages.mjs, by the running RetainNote, which knows where they are):
		 * about its own conversation unless another is named. Too many (one a minute a conversation, 20 a day): refused.
		 * @param {{ title: string, body?: string, urgent?: boolean, conversation?: string | null }} message
		 */
		async tellAuthor({ title, body, urgent, conversation }) {
			const url = await retainnoteUrl();
			if (!url) throw new RetainNoteOpsError(t('RetainNote 没有开着：要它开着才能告诉作者'));
			const about = typeof conversation === 'string' && conversation.trim() ? conversation.trim() : ownConversation || ownEnv('CONVERSATION') || null;
			const answer = await fetch(new URL('/api/retainnote/notify/tell', url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, body, urgent: urgent === true, conversation: about }) }).catch(() => null);
			if (!answer) throw new RetainNoteOpsError(t('连不上 RetainNote（{url}）', { url }));
			const told = await answer.json().catch(() => ({}));
			if (!answer.ok) throw new RetainNoteOpsError(told.error ?? t('没能告诉作者'));
			return { result: told.result, said: told.said, conversation: about };
		},
		async appStatus({ id }) {
			const url = await retainnoteUrl();
			if (!url) throw new RetainNoteOpsError(t('RetainNote 没有开着：小程序的状态要在 RetainNote 开着时才看得到'));
			const answer = await fetch(new URL(`/api/retainnote/apps/${encodeURIComponent(String(id ?? ''))}/status`, url)).catch(() => null);
			if (!answer) throw new RetainNoteOpsError(t('连不上 RetainNote（{url}）', { url }));
			const status = await answer.json();
			if (!answer.ok) throw new RetainNoteOpsError(status.error ?? t('没有这个小程序'));
			return { id, state: status.state, pageOpen: status.pageOpen, layout: status.layout, backend: status.backend, error: status.error, errors: status.errors, bridgeCalls: status.bridgeCalls?.slice(-20), log: String(status.log ?? '').split('\n').slice(-60).join('\n') };
		},
	};
	// What a program was cut off in the middle of is finished first, whichever operation is asked for: the pages it
	// reads are then whole, and one it writes is not half of another change.
	for (const [name, run] of Object.entries(operations)) {
		if (typeof run !== 'function') continue;
		operations[name] = async (...args) => {
			await articles.finishInterrupted();
			return run.apply(operations, args);
		};
	}
	return operations;
}

/** How much of each answer, and of what was said, read_conversation gives. */
const SAID_MAX = 4000;
const cutSaid = (text) => (text.length > SAID_MAX ? `${text.slice(0, SAID_MAX)}…` : text);

/**
 * A conversation's record (ai/conversation.json) as read_conversation gives it: its title, its AI, when it was last
 * spoken in, and its last `count` turns, each what the author said (with what was said in between), the AI's last
 * words (after its last tool), how many tools it used, how it ended; the notices put in it (notified) where they came.
 */
export function conversationTurns(record, count = 3) {
	const items = Array.isArray(record.items) ? record.items : [];
	const turns = [];
	let turn = null;
	for (const item of items) {
		if (item.kind === 'user' && !item.steer) {
			turn = { said: cutSaid(String(item.text ?? '')), between: [], answer: '', all: '', tools: 0, notices: [], ended: '' };
			turns.push(turn);
			continue;
		}
		if (item.kind === 'notified') {
			const notice = { title: item.title, body: item.body ?? '', at: new Date(item.at).toISOString(), ...(item.conversation ? { conversation: item.conversation } : {}), ...(item.page ? { page: item.page } : {}) };
			if (turn) turn.notices.push(notice);
			else turns.push((turn = { said: '', between: [], answer: '', all: '', tools: 0, notices: [notice], ended: '' }));
			continue;
		}
		if (!turn) continue;
		if (item.kind === 'user') turn.between.push(cutSaid(String(item.text ?? '')));
		else if (item.kind === 'tool') {
			turn.tools += 1;
			turn.answer = '';
		} else if (item.kind === 'message' && String(item.text ?? '').trim()) {
			turn.answer = cutSaid([turn.answer, String(item.text).trim()].filter(Boolean).join('\n\n'));
			turn.all = cutSaid([turn.all, String(item.text).trim()].filter(Boolean).join('\n\n'));
		}
		else if (item.kind === 'error') turn.ended = String(item.message ?? '').split('\n')[0];
		else if (item.kind === 'stop' && item.reason !== 'end_turn') turn.ended = String(item.reason ?? '');
	}
	const shown = turns.slice(-count).map(({ all, ...each }) => Object.fromEntries(Object.entries({ ...each, answer: each.answer || all }).filter(([, value]) => (Array.isArray(value) ? value.length : value !== ''))));
	return { id: record.id, title: record.title ?? '', agent: record.agent?.name ?? '', updated: record.updated ?? record.created ?? '', total: turns.length, turns: shown };
}
