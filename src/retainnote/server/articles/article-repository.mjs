import { ArticleConflictError } from './article-conflict.mjs';
export { ArticleConflictError };
import { randomUUID } from 'node:crypto';
import { cp, lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { setFrontmatterField, updateRetainNoteFrontmatter } from '@blog/document/frontmatter.ts';
import { comparePages } from '../../../articles/page-order.mjs';
import { atomicWriteText, contentRevision, toldMade, toldWritten } from '../files/atomic-write.mjs';
import { withPageLocks } from './page-lock.mjs';
import { pictureSizes } from './picture-sizes.mjs';
import { DEFAULT_ARTICLE_VIEWS, readMoleculeViews, writeMoleculeView } from '../../../articles/article-views.mjs';
import { articleBundlePaths, assertArticleSlug, resolveInside, RetainNotePathError } from '../../../articles/bundle-paths.mjs';
import { ARTICLE_FOLDERS, SLUG_PATTERN } from '@blog/markdown/articles/rules.mjs';
import { findArticleLinks, relinkArticle, retitleArticleLinks } from '@blog/markdown/articles/article-links.mjs';
import { hasPageLink, pageLinkLine, withBlockAtEnd, withoutPageLink, withPageInstead } from '@blog/document/page-links.ts';
import { parseRetainNoteDocument } from '@blog/document/parse.ts';
import { replaceRetainNoteDocumentBody } from '@blog/document/serialize.ts';
import { articlePath } from '@blog/markdown/articles/article-references.mjs';
import { relinkDatabases } from '@blog/database/blocks.mjs';
import { parseBibtex } from '@blog/markdown/references/bibtex.mjs';
import { ArticleValidationError, articleListSummary, articleMacros, articleProblems, articleProperties, articleSummary, createArticleSource, localDay, parseArticleSource } from '../../../articles/schemas.mjs';
import { t } from '@blog/i18n/index.mjs';
import { ArticleTextIndex } from './text-index.mjs';

const titleOrder = new Intl.Collator('zh-CN', { numeric: true });
const READ_BATCH = 32;
/** How many times a page is worked out again when a program that knows no lock (an editor, git) writes it meanwhile. */
const WRITE_TRIES = 3;
/** How many pages' last moves can be taken back. */
const MOVES_KEPT = 200;

/** What the editor must have read for a change to apply: the article's text and its saved views. */
function bundleRevision(source, viewsSource) {
	return contentRevision(`${source}\0${viewsSource}`);
}

async function readViewsSource(path) {
	try {
		return await readFile(path, 'utf8');
	} catch (error) {
		if (error?.code === 'ENOENT') return DEFAULT_ARTICLE_VIEWS;
		throw error;
	}
}

/**
 * The page `slug` as a page block at the end of `source`, unless one is there already, or `source` is a database's (the
 * pages under it are its rows, not links in it).
 */
export function withPageBlock(source, slug, title) {
	if (articleSummary(source, '').type === 'database') return source;
	const document = parseRetainNoteDocument(source);
	if (hasPageLink(document.body.raw, slug)) return source;
	return replaceRetainNoteDocumentBody(document, withBlockAtEnd(document.body.raw, pageLinkLine(slug, title)));
}

/** `source` without the page blocks of `slug` (lines that are only a link to it), nor the blank line each leaves. */
export function withoutPageBlock(source, slug) {
	const document = parseRetainNoteDocument(source);
	return replaceRetainNoteDocumentBody(document, withoutPageLink(document.body.raw, slug));
}

export class ArticleRepository {
	/** Per article, the end of its queue of writes. */
	#writes = new Map();
	/** Per article whose title is being changed: the title it had, the newest, and when the links follow. */
	#titles = new Map();
	/** The links following a title that stayed, being written. */
	#retitling = new Set();
	/** Per article, the page it is under as last seen (`followParents`); null till first looked at. */
	#parents = null;
	#parentsLoading = null;
	/**
	 * Per page, its last move (`setParent`), for taking it back just as it was: where from and to, the order it had, the
	 * text of the page it left with its page block and without it, whether the one it went under was given one.
	 */
	#moves = new Map();
	/**
	 * When each article's `index.md` had last changed as the parent index last read it: before a database's rows are
	 * listed (`children`), the pages changed since — by the RetainNote itself, or by something else while the watcher
	 * is slow, or tells nothing at all (a Mac out of watches) — are read again, and only those.
	 */
	#parentsSeen = new Map();
	/**
	 * Per article, the links in its text as last read (`{ source, site, links }`): each article opened asks what
	 * links to it, and reading every article's Markdown again each time took most of a second (two OCR'd books),
	 * with what was clicked next waiting behind it.
	 */
	#links = new Map();
	/** Simultaneous startup work (database migration, parent index and article list) shares one disk scan. */
	#sourcesPending = null;
	/** The pages' words, for search (made when first searched). */
	#textIndex = null;

	/**
	 * @param {string} blogRoot
	 * @param {{ keep?: (slug: string, source: string) => unknown, retitleAfter?: number, searchCache?: string | null, searchSaveAfter?: number, renamed?: (from: string, to: string) => unknown }} [options]
	 * `keep`: keeps a page's text as a version before the RetainNote rewrites it for another page's change
	 * (the links to a page renamed, retitled, merged). `retitleAfter`: how long a title stays as typed
	 * before the links that were its title follow it (ms; 0: at once), so a title typed one letter at a
	 * time is followed once, from what it was to what it became. `searchCache`: where the pages' words are kept for
	 * search between runs (text-index.mjs; none: not kept); `searchSaveAfter`: how long after a change they are written
	 * (ms; 0: before the search answers, for a command run once). `renamed`: told of an article given another folder
	 * name (what is kept of it outside it, its 书签 in the margin, follows it).
	 */
	constructor(blogRoot, { keep = null, retitleAfter = 0, searchCache = null, searchSaveAfter = undefined, renamed = null } = {}) {
		this.blogRoot = resolve(blogRoot);
		this.keep = keep;
		this.retitleAfter = retitleAfter;
		this.searchCache = searchCache;
		this.searchSaveAfter = searchSaveAfter;
		this.renamed = renamed;
	}

	// Access private slots in the generation that owns their class brand.
	handoff() {
		return { writes: this.#writes, titles: this.#titles, retitling: this.#retitling, parents: this.#parents, parentsSeen: this.#parentsSeen, links: this.#links };
	}

	adopt(previous) {
		if (!previous) return;
		const state = previous.handoff();
		this.#writes = state.writes;
		this.#titles = state.titles;
		this.#retitling = state.retitling;
		this.#parents = state.parents;
		this.#parentsSeen = state.parentsSeen;
		this.#links = state.links;
	}

	/**
	 * Runs `task` once the article's earlier writes are done, and while no other
	 * program of the RetainNote's (the AI, the `retainnote` command) writes it
	 * (page-lock.mjs). A write reads the article, checks its revision and writes
	 * it back; two of them at once could both pass the check and the later one
	 * silently undo the earlier. Every change to a page goes through here: a lock
	 * only some of them take protects none.
	 * What changes other articles too changes them each in its own `exclusive`,
	 * after its own (#rewrite), or asks for them together (`exclusiveAll`): never
	 * one inside another's, which two such changes at once could do the other way
	 * round, forever.
	 */
	exclusive(slug, task) {
		return this.queued(slug, () => withPageLocks(this.blogRoot, slug, task));
	}

	/** `exclusive` for several articles at once. */
	exclusiveAll(slugs, task) {
		const ordered = [...new Set(slugs)].sort();
		// Each queue inside the one before it, always by name; then their locks, in the same order.
		const enter = (at) => (at < ordered.length ? this.queued(ordered[at], () => enter(at + 1)) : withPageLocks(this.blogRoot, ordered, task));
		return enter(0);
	}

	/**
	 * Runs `task` once the article's earlier writes here are done, other programs let be: for what only reads the
	 * page and may take long (a commit, with its hooks).
	 */
	queued(slug, task) {
		const run = (this.#writes.get(slug) ?? Promise.resolve()).then(task);
		const done = run.catch(() => {});
		this.#writes.set(slug, done);
		done.then(() => {
			if (this.#writes.get(slug) === done) this.#writes.delete(slug);
		});
		return run;
	}

	/**
	 * Every article, by title: what the sidebar shows, and the properties the
	 * table of all articles sorts and filters by, with when its text last changed.
	 */
	async list() {
		const articles = [];
		for (const { slug, source, modified } of await this.#sources()) {
			// Not named (an empty title): listed as 无标题, as Notion lists Untitled; `untitled` says it is not a title.
			const summary = articleListSummary(source);
			const untitled = !summary.title;
			articles.push({ slug, ...summary, title: summary.title || t('无标题'), ...(untitled ? { untitled } : {}), modified });
		}
		articles.sort((a, b) => titleOrder.compare(a.title, b.title));
		return articles;
	}

	/** Every page's Markdown and modification time, shared with concurrent startup consumers. */
	sources() {
		return this.#sources();
	}

	/** How many distinct other pages link to each page, from one scan of the notes. */
	async referenceCounts({ site } = {}) {
		const sources = await this.#sources();
		const counts = new Map();
		for (const { slug, source } of sources) {
			const targets = new Set(this.#linksIn(slug, source, site).map((link) => link.slug));
			targets.delete(slug);
			for (const target of targets) counts.set(target, (counts.get(target) ?? 0) + 1);
		}
		this.#forgetMissingLinks(sources);
		return counts;
	}

	/**
	 * A database's row pages: read only the children recorded in the parent index, not every page in the notes.
	 * The first call builds the index from disk; it is normally already populated by followParents during startup.
	 */
	async children(slug) {
		await this.#loadParents();
		await this.#catchUpParents();
		const slugs = [...this.#parents].filter(([, parent]) => parent === slug).map(([child]) => child);
		return Promise.all(slugs.map(async (child) => {
			const markdown = articleBundlePaths(this.blogRoot, child).markdown;
			try {
				const [source, info] = await Promise.all([readFile(markdown, 'utf8'), stat(markdown)]);
				return { slug: child, source, modified: info.mtimeMs };
			} catch (error) {
				if (error?.code !== 'ENOENT') throw error;
				this.#parents.delete(child);
				return null;
			}
		})).then((rows) => rows.filter(Boolean));
	}

	async exists(slug) {
		assertArticleSlug(slug);
		try {
			await stat(articleBundlePaths(this.blogRoot, slug).markdown);
			return true;
		} catch (error) {
			if (error?.code === 'ENOENT') return false;
			throw error;
		}
	}

	/**
	 * The articles that link to `slug` (findArticleLinks), each with where and
	 * in what words; `site` is the blog's address, for links written in full.
	 */
	async backlinks(slug, { site } = {}) {
		assertArticleSlug(slug);
		const found = [];
		const sources = await this.#sources();
		let yieldAt = performance.now() + 12;
		for (const { slug: from, source } of sources) {
			// Cold link parsing must not block editor saves and other API requests.
			if (performance.now() >= yieldAt) {
				await new Promise((done) => setImmediate(done));
				yieldAt = performance.now() + 12;
			}
			if (from === slug) continue;
			/** @type {Array<{ line: number, text: string, context: string }>} */
			const mentions = this.#linksIn(from, source, site).filter((link) => link.slug === slug);
			if (!mentions.length) continue;
			const { title, icon, draft } = articleSummary(source, from);
			found.push({ slug: from, title, icon, draft, mentions: mentions.map(({ line, text, context }) => ({ line, text, context })) });
		}
		this.#forgetMissingLinks(sources);
		return found.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
	}

	#forgetMissingLinks(sources) {
		const there = new Set(sources.map(({ slug }) => slug));
		for (const page of this.#links.keys()) if (!there.has(page)) this.#links.delete(page);
	}

	/** The links in `page`'s text: read again only when the text is not what was read before. */
	#linksIn(page, source, site) {
		const known = this.#links.get(page);
		if (known && known.source === source && known.site === site) return known.links;
		// ARTICLE_ADDRESS always contains /blog/ or /wiki/. Character references and
		// escaped punctuation can spell those differently, so leave them to Markdown.
		const candidate = source.includes('/blog/') || source.includes('/wiki/') || source.includes('&') || source.includes('\\');
		const links = candidate ? findArticleLinks(source, { site }) : [];
		this.#links.set(page, { source, site, links });
		return links;
	}

	/** Each article's folder name, its `index.md`, and when that last changed. */
	#sources() {
		if (this.#sourcesPending) return this.#sourcesPending;
		const reading = this.#readSources();
		this.#sourcesPending = reading;
		void reading.then(
			() => {
				if (this.#sourcesPending === reading) this.#sourcesPending = null;
			},
			() => {
				if (this.#sourcesPending === reading) this.#sourcesPending = null;
			},
		);
		return reading;
	}

	async #readSources() {
		let entries;
		try {
			entries = await readdir(this.blogRoot, { withFileTypes: true });
		} catch (error) {
			if (error?.code === 'ENOENT') return [];
			throw error;
		}
		const sources = [];
		// Bound open handles while reading unrelated pages together. Keep directory order
		// even when reads finish out of order (titles can tie).
		const pages = entries.filter((entry) => entry.isDirectory() && !entry.isSymbolicLink() && SLUG_PATTERN.test(entry.name));
		for (let start = 0; start < pages.length; start += READ_BATCH) {
			const batch = await Promise.all(pages.slice(start, start + READ_BATCH).map(async ({ name: slug }) => {
				const markdown = articleBundlePaths(this.blogRoot, slug).markdown;
				try {
					const [source, info] = await Promise.all([readFile(markdown, 'utf8'), stat(markdown)]);
					return { slug, source, modified: info.mtimeMs };
				} catch (error) {
					if (error?.code !== 'ENOENT') throw error;
					return null;
				}
			}));
			for (const page of batch) if (page) sources.push(page);
		}
		return sources;
	}

	/**
	 * The articles that hold every word of `query` (apart by spaces), ignoring case: those whose title holds them all
	 * first, then by where and how often their text does, each with a few of the lines they are on (`line` counts in the
	 * whole file) and where they are in each (`ranges`). Looked up in the pages' words kept by `textIndex`
	 * (text-index.mjs): only pages changed since are read again.
	 */
	search(query, { limit = 30, perArticle = 3 } = {}) {
		return this.textIndex.search(query, { limit, perArticle });
	}

	/** The pages' words, for search: kept in `searchCache` between runs when given. */
	get textIndex() {
		this.#textIndex ??= new ArticleTextIndex(this.blogRoot, { cacheFile: this.searchCache, ...(this.searchSaveAfter === undefined ? {} : { saveAfter: this.searchSaveAfter }) });
		return this.#textIndex;
	}

	/**
	 * A new article: a draft titled `title`, under `parent` when given. With
	 * `body`, that is its text (a section of its parent, 转成子页面), and the
	 * parent's files it names (`files`: `img/…`, `assets/…`) are copied into
	 * its own folder, where its `./img/…` links then find them. With `link`, the
	 * page it is under links to it at its end (as Notion's page block; a
	 * database's rows not: its table lists them), what that page was kept first.
	 */
	async create({ slug, title, parent = '', body = '', files = [], type = '', kind = '', link = false, description, tags, props, order, icon, heroImage }) {
		assertArticleSlug(slug);
		if (parent) assertArticleSlug(parent);
		if (typeof body !== 'string' || !Array.isArray(files)) throw new ArticleValidationError(t('新页面的内容无效'));
		const paths = articleBundlePaths(this.blogRoot, slug);
		const source = createArticleSource({ title, parent, body, type, kind, description, tags, props, order, icon, heroImage });
		// Making the folder is taking the name: two made at once, one of them is refused.
		await this.exclusive(slug, () => this.#create(paths, source, { parent, body, files, heroImage }));
		this.#parents?.set(slug, parent);
		// Its link's words its title, or 无标题 till it has one (they follow it as it is typed: #titleChanged).
		if (link && parent) await this.#rewrite(parent, (source) => withPageBlock(source, slug, String(title ?? '').trim() || '无标题'), { keep: true }); // i18n-ignore: the words of the link to it
		return { slug };
	}

	async #create(paths, source, { parent, body, files, heroImage }) {
		try {
			await mkdir(paths.directory);
		} catch (error) {
			if (error?.code === 'EEXIST') throw new ArticleConflictError(t('该页面目录已经存在'));
			throw error;
		}
		try {
			await Promise.all(ARTICLE_FOLDERS.map((name) => mkdir(paths[name], { recursive: true })));
			await Promise.all([
				writeFile(paths.markdown, source, { encoding: 'utf8', flag: 'wx' }),
				writeFile(paths.views, DEFAULT_ARTICLE_VIEWS, { encoding: 'utf8', flag: 'wx' }),
			]);
			// The RetainNote's own page (disk-backups.mjs: not one made outside it).
			toldWritten(paths.markdown, source);
			if (parent) {
				const cover = heroImage ? articlePath(heroImage) : null;
				await this.#copyParentFiles(parent, paths.directory, body, cover ? [...files, cover] : files);
			}
		} catch (error) {
			// Not half an article.
			await rm(paths.directory, { recursive: true, force: true }).catch(() => {});
			throw error;
		}
	}

	/**
	 * The parent's files a section taken from it names (`img/…`, `assets/…`), copied into the new page's
	 * folder; its library (assets/refs.bib) too when the section cites. Only files really in the parent's
	 * folder: a folder there that is a link to elsewhere is not followed.
	 */
	async #copyParentFiles(parent, into, body, files) {
		const from = articleBundlePaths(this.blogRoot, parent).directory;
		const root = await realpath(from);
		const wanted = new Set(files.filter((file) => typeof file === 'string' && /^(?:img|assets)\//u.test(file)));
		if (CITATION.test(body)) wanted.add('assets/refs.bib');
		for (const file of wanted) {
			let real;
			try {
				real = await realpath(resolveInside(from, file));
				if (!isInside(root, real) || !(await lstat(real)).isFile()) continue;
			} catch {
				continue;
			}
			const target = resolveInside(into, file);
			await mkdir(dirname(target), { recursive: true });
			await cp(real, target, { errorOnExist: false, force: false });
			toldMade(target);
		}
	}

	/**
	 * Gives the article another folder name, which is its address on the blog
	 * (`/blog/<slug>/`). Its text says nothing of its folder, so nothing in it
	 * changes; the pages under it (`parent:` its old name) are put under its new one.
	 */
	async rename(slug, to, { site } = {}) {
		articleBundlePaths(this.blogRoot, slug);
		assertArticleSlug(to);
		const moved = await this.exclusiveAll([slug, to], async () => {
			const from = articleBundlePaths(this.blogRoot, slug);
			await assertReadableBundle(from);
			if (to === slug) return false;
			const target = articleBundlePaths(this.blogRoot, to);
			await assertFree(target.directory);
			await rename(from.directory, target.directory);
			return true;
		});
		if (!moved) return { slug, relinked: 0 };
		// Kept outside it, and not worth undoing the rename for.
		await Promise.resolve(this.renamed?.(slug, to)).catch((error) => console.warn(`[retainnote] ${error instanceof Error ? error.message : error}`));
		for (const child of await this.#children(slug)) await this.#rewrite(child, (source) => withFields(source, { parent: to }));
		if (this.#parents?.has(slug)) {
			const parent = this.#parents.get(slug);
			this.#parents.delete(slug);
			this.#parents.set(to, parent);
			for (const [child, place] of this.#parents) if (place === slug) this.#parents.set(child, to);
		}
		// The links to it in the articles (its own too) follow it to its new address.
		let relinked = 0;
		for (const { slug: page, source } of await this.#sources()) {
			if (!source.includes(slug)) continue;
			// A database's blocks in other pages name it by its folder.
			if (await this.#rewrite(page, (text) => relinkDatabases(relinkArticle(text, slug, to, { site }).source, slug, to), { keep: true })) relinked += 1;
		}
		return { slug: to, relinked };
	}

	/**
	 * Puts the article under another page (`parent:` its folder name), or, with
	 * `parent` empty, at the top. Not under itself, nor under a page under it.
	 * With `before` or `after` (a page under the same one), just there among
	 * them: those pages are numbered again (`order:` 10, 20, …) in the order
	 * they then have (put before the first or after the last, only it is). Without, after the pages given an order there, if any.
	 * `drawn`: its page block was put there already (a row dropped among the page's lines). `back`: its last move taken back (撤销): the order it had, its page block where it was, if that page is still as it was left.
	 */
	async setParent(slug, parent, { before = '', after = '', back = false, drawn = false } = {}) {
		assertArticleSlug(slug);
		if (parent) assertArticleSlug(parent);
		// The pages around it numbered again, each in its own queue once this one's is done.
		const others = await this.exclusive(slug, async () => {
			await assertReadableBundle(articleBundlePaths(this.blogRoot, slug));
			const pages = (await this.#sources()).map(({ slug: page, source }) => ({ slug: page, source, ...articleSummary(source, page) }));
			const bySlug = new Map(pages.map((page) => [page.slug, page]));
			if (parent) {
				if (!bySlug.has(parent)) throw new ArticleNotFoundError(t('上级页面不存在'));
				for (let at = parent, steps = 0; at && steps <= pages.length; at = bySlug.get(at)?.parent ?? '', steps += 1) {
					if (at === slug) throw new ArticleValidationError(t('不能放到它自己或它下面的页面下面'));
				}
			}
			const next = bySlug.get(before || after);
			if ((before || after) && (!next || next.parent !== parent || next.slug === slug)) throw new ArticleValidationError(t('要放在旁边的页面不在那里'));
			const siblings = pages.filter((page) => page.parent === parent && page.slug !== slug).sort(comparePages);
			const moved = bySlug.get(slug);
			const was = { from: moved.parent ?? '', title: moved.title || slug, order: moved.order };
			const last = back ? this.#moves.get(slug) : null;
			if (last && last.from === parent && last.to === was.from) {
				await this.#writeFields(slug, { parent, order: typeof last.order === 'number' ? last.order : null });
				return { ...was, renumbered: [], last };
			}
			// Under another page now: no longer a row of a database of the one it left.
			const left = (moved.parent ?? '') !== parent && moved.database ? { database: null } : {};
			if (next) {
				const index = siblings.indexOf(next) + (after ? 1 : 0);
				// Before the first of them: a number less than its, the others' files let be (a database's 新建, however many rows).
				// After the last, one more.
				if (typeof next.order === 'number' && (index === 0 || index === siblings.length)) {
					await this.#writeFields(slug, { parent, order: next.order + (after ? 10 : -10), ...left });
					return { ...was, renumbered: [] };
				}
				const placed = [...siblings.slice(0, index), moved, ...siblings.slice(index)];
				const renumbered = [];
				for (const [index, page] of placed.entries()) {
					if (page === moved) await this.#writeFields(slug, { parent, order: (index + 1) * 10, ...left });
					else if (page.order !== (index + 1) * 10) renumbered.push([page.slug, (index + 1) * 10]);
				}
				return { ...was, renumbered };
			}
			const ordered = siblings.filter((page) => typeof page.order === 'number');
			const lastOrder = ordered.length ? Math.max(...ordered.map((page) => page.order)) : null;
			await this.#writeFields(slug, { parent, order: lastOrder !== null ? lastOrder + 10 : !siblings.length && bySlug.get(parent)?.type === 'database' ? 10 : null, ...left });
			return { ...was, renumbered: [] };
		});
		for (const [page, order] of others.renumbered) await this.#rewrite(page, (source) => withFields(source, { order }));
		this.#parents?.set(slug, parent);
		// As Notion has it: a page moved under another is a page block at the end of it, and no longer one in the page
		// it left (only a line that is just a link to it; a link in a sentence stays).
		if (others.from !== parent) {
			const { last } = others;
			const move = { from: others.from, to: parent, order: others.order, left: null, given: false };
			// (Taken back: one it had there before is let be.)
			if (others.from && (!last || last.given)) {
				await this.#rewrite(others.from, (source) => {
					const without = withoutPageBlock(source, slug);
					move.left = without === source ? null : { source, without };
					return without;
				});
			}
			if (last?.left) await this.#rewrite(parent, (source) => (source === last.left.without ? last.left.source : withPageBlock(source, slug, others.title)));
			else if (parent && !last) move.given = (await this.#rewrite(parent, (source) => withPageBlock(source, slug, others.title))) || drawn;
			this.#moves.delete(slug);
			if (!last) this.#moves.set(slug, move);
			if (this.#moves.size > MOVES_KEPT) this.#moves.delete(this.#moves.keys().next().value);
		}
		return { slug, parent };
	}

	/**
	 * Pages whose place (`parent:`) was written by someone else (an AI editing the file, another editor): as when one is
	 * moved here (`setParent`), the page it went under gets a page block for it at its end, and the one it left loses
	 * its own. A page not seen before (new, or back from the trash) is only learned: it was not moved. The first call
	 * (with none) learns where every page is.
	 */
	async followParents(slugs = []) {
		await this.#loadParents();
		if (!slugs.length) return;
		for (const slug of new Set(slugs)) {
			let source;
			try {
				source = await readFile(articleBundlePaths(this.blogRoot, slug).markdown, 'utf8');
			} catch {
				// Gone (to the trash), or not an article.
				this.#parents.delete(slug);
				continue;
			}
			const { parent = '', title } = articleSummary(source, '');
			const from = this.#parents.get(slug);
			this.#parents.set(slug, parent);
			if (from === undefined || from === parent) continue;
			if (from) await this.#rewrite(from, (text) => withoutPageBlock(text, slug));
			if (parent) await this.#rewrite(parent, (text) => withPageBlock(text, slug, title || '无标题')); // i18n-ignore: the words of the link to it
		}
	}

	/** The pages whose `index.md` changed (or came, or went) since the parent index read them, followed (`followParents`). */
	async #catchUpParents() {
		let entries;
		try {
			entries = await readdir(this.blogRoot, { withFileTypes: true });
		} catch (error) {
			if (error?.code === 'ENOENT') return;
			throw error;
		}
		const changed = [];
		const there = new Set();
		await Promise.all(entries.map(async (entry) => {
			if (!entry.isDirectory() || entry.isSymbolicLink() || !SLUG_PATTERN.test(entry.name)) return;
			try {
				const { mtimeMs } = await stat(articleBundlePaths(this.blogRoot, entry.name).markdown);
				there.add(entry.name);
				if (this.#parentsSeen.get(entry.name) !== mtimeMs) {
					changed.push(entry.name);
					this.#parentsSeen.set(entry.name, mtimeMs);
				}
			} catch (error) {
				if (error?.code !== 'ENOENT') throw error;
			}
		}));
		for (const slug of this.#parents.keys()) if (!there.has(slug)) changed.push(slug);
		for (const slug of [...this.#parentsSeen.keys()]) if (!there.has(slug)) this.#parentsSeen.delete(slug);
		if (changed.length) await this.followParents(changed);
	}

	async #loadParents() {
		if (!this.#parents) {
			this.#parents = new Map();
			this.#parentsLoading = this.#sources().then((sources) => {
				for (const { slug, source, modified } of sources) {
					this.#parents.set(slug, articleSummary(source, slug).parent ?? '');
					this.#parentsSeen.set(slug, modified);
				}
			}).catch((error) => {
				this.#parents = null;
				throw error;
			});
		}
		if (this.#parentsLoading) {
			const loading = this.#parentsLoading;
			try {
				await loading;
			} finally {
				if (this.#parentsLoading === loading) this.#parentsLoading = null;
			}
		}
	}

	/**
	 * 并入上级页面 (the way back from 转成子页面): the article's text goes into
	 * the page it is under, as a section headed by its title, in place of a
	 * line that is only a link to it, or at the end; its files are copied to
	 * that page's folder (its own names kept: one there already stays), the
	 * pages under it go under that page, and links to it go to that page.
	 * `before(parent, source)` is told the parent's text as it was, first. The
	 * article itself is left for the caller to put in the trash.
	 */
	async merge(slug, { site, before } = {}) {
		assertArticleSlug(slug);
		const own = articleBundlePaths(this.blogRoot, slug);
		await assertReadableBundle(own);
		const { parent } = articleSummary(await readFile(own.markdown, 'utf8'), slug);
		if (!parent) throw new ArticleValidationError(t('它不在别的页面下面，没有可以并入的上级'));
		await this.exclusiveAll([slug, parent], async () => {
			await assertReadableBundle(own);
			const source = await readFile(own.markdown, 'utf8');
			const { title, parent: now } = articleSummary(source, slug);
			// Moved while it waited: the page it is under now is not one of those held.
			if (now !== parent) throw new ArticleConflictError(t('文件已被其他程序修改，请重新载入后再保存'));
			const above = articleBundlePaths(this.blogRoot, parent);
			await assertReadableBundle(above);
			const parentSource = await readFile(above.markdown, 'utf8');
			// Its files first, so what the section links to is there once the section is; one of the same name
			// that is another file is copied under another name, and the section's links to it changed.
			const renamed = await mergeFiles(own.directory, above.directory);
			const body = relinkFiles(source.replace(/^(?:\uFEFF)?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u, '').trim(), renamed);
			const section = `## ${title}\n\n${body}`.trim();
			const document = parseRetainNoteDocument(parentSource);
			// There already (a merge stopped halfway, asked again): not twice.
			if (document.body.raw.replace(/\r\n/gu, '\n').includes(section.replace(/\r\n/gu, '\n'))) return;
			await before?.(parent, parentSource);
			const merged = replaceRetainNoteDocumentBody(document, withPageInstead(document.body.raw, slug, section));
			await this.#replace(above.markdown, parentSource, merged);
		});
		for (const child of await this.#children(slug)) await this.#rewrite(child, (source) => withFields(source, { parent }));
		for (const { slug: page, source: text } of await this.#sources()) {
			if (page === slug || !text.includes(slug)) continue;
			await this.#rewrite(page, (current) => relinkArticle(current, slug, parent, { site }).source, { keep: true });
		}
		return { slug, parent };
	}

	/**
	 * Changes another article than the one whose queue this runs in: in its own queue, read again there
	 * (whatever was saved meanwhile is what is changed), its text kept as a version first when `keep`.
	 * Whether it changed; an article gone meanwhile is left gone.
	 * @param {(source: string) => string} change
	 */
	#rewrite(slug, change, { keep = false } = {}) {
		return this.exclusive(slug, async () => {
			const { markdown } = articleBundlePaths(this.blogRoot, slug);
			return triedAgain(async () => {
				let source;
				try {
					source = await readFile(markdown, 'utf8');
				} catch (error) {
					if (error?.code === 'ENOENT') return false;
					throw error;
				}
				const next = change(source);
				if (next === source) return false;
				if (keep) await this.#keep(slug, source);
				await this.#replace(markdown, source, next);
				return true;
			});
		});
	}

	/**
	 * Puts `next` in place of a page's text, on the disk, if that is still `was`: an editor or git, which know nothing
	 * of the page's lock, may have written it since it was read. Every `index.md` changed here is changed through this.
	 */
	#replace(markdown, was, next, { before = null } = {}) {
		return atomicWriteText(markdown, next, {
			durable: true,
			before: async () => {
				await before?.();
				if ((await readFile(markdown, 'utf8')) !== was) throw new ChangedMeanwhileError();
			},
		});
	}

	/** Keeps a version of the article; one that cannot be kept stops nothing (it is said in the server's log). */
	async #keep(slug, source) {
		try {
			await this.keep?.(slug, source);
		} catch (error) {
			console.warn(`[retainnote] 没能存下 ${slug} 的历史版本：${error instanceof Error ? error.message : error}`); // i18n-ignore: developer log
		}
	}

	/** The folder names of the pages right under `slug`. */
	async #children(slug) {
		return (await this.#sources()).filter(({ source, slug: page }) => articleSummary(source, page).parent === slug).map(({ slug: page }) => page);
	}

	/** Sets the article's tree fields (withFields), in its own queue (the caller's). */
	async #writeFields(slug, fields) {
		const { markdown } = articleBundlePaths(this.blogRoot, slug);
		await triedAgain(async () => {
			const source = await readFile(markdown, 'utf8');
			const next = withFields(source, fields);
			if (next !== source) await this.#replace(markdown, source, next);
		});
	}

	/**
	 * Copies the article, its files and saved views, into a new folder: a
	 * draft dated today, its title marked 副本 (or `title`), the rest of its text
	 * as it is. An id of the notes API (`retainnoteId`) names one page only: the
	 * copy gets its own, and is not what the first one's creation asked for.
	 * @param {string} slug
	 * @param {string} to
	 * @param {{ now?: Date, title?: string }} [options]
	 */
	async duplicate(slug, to, { now = new Date(), title } = {}) {
		return this.exclusiveAll([slug, assertArticleSlug(to)], async () => {
			const from = articleBundlePaths(this.blogRoot, slug);
			await assertReadableBundle(from);
			const target = articleBundlePaths(this.blogRoot, to);
			await assertFree(target.directory);
			await cp(from.directory, target.directory, {
				recursive: true,
				errorOnExist: true,
				force: false,
				// Links and hidden files (.DS_Store, an upload under way) stay behind.
				filter: async (path) => !basename(path).startsWith('.') && !(await lstat(path)).isSymbolicLink(),
			});
			const source = await readFile(target.markdown, 'utf8');
			const properties = articleProperties(source, slug);
			try {
				let copy = updateRetainNoteFrontmatter(source, {
					...properties,
					title: title ?? `${properties.title || '无标题'}（副本）`, // i18n-ignore: written into the article
					pubDate: localDay(now),
					draft: true,
				});
				if (parseArticleSource(source).frontmatter?.retainnoteId !== undefined) {
					copy = setFrontmatterField(setFrontmatterField(copy, 'retainnoteId', randomUUID()), 'retainnoteCreateDigest', null);
				}
				await this.#replace(target.markdown, source, copy);
			} catch {
				// Properties it cannot change (broken YAML): the copy keeps them as they are.
			}
			return { slug: to };
		});
	}

	/** Metadata only, for a window which already holds a clean page. Does not scan other pages. */
	async bodyVersion(slug) {
		return bodyVersion(articleBundlePaths(this.blogRoot, slug));
	}

	async read(slug, { forWindow = false } = {}) {
		const paths = articleBundlePaths(this.blogRoot, slug);
		const initial = forWindow ? await bodyVersion(paths) : null;
		if (!initial) await assertReadableBundle(paths);
		const [source, viewsSource, info] = await Promise.all([readFile(paths.markdown, 'utf8'), readViewsSource(paths.views), stat(paths.markdown)]);
		const revision = bundleRevision(source, viewsSource);
		// Only associate bytes with a stamp when both sides of the read agree.
		const stable = initial && (await bodyVersion(paths)).stamp === initial.stamp;
		return {
			...(stable ? { pageIdentity: initial.identity, bodyStamp: initial.stamp } : {}),
			// When its text last changed, in milliseconds.
			modified: info.mtimeMs,
			slug,
			source,
			revision,
			// Not named: no title (the page shows 无标题 in grey, to type over), not its folder name.
			properties: articleProperties(source, ''),
			problems: articleProblems(source),
			macros: articleMacros(source),
			chemistryViews: readMoleculeViews(viewsSource),
			// How large its pictures are: the editor keeps their room till it loads them (picture-sizes.mjs).
			pictures: await pictureSizes(paths.directory, source),
		};
	}

	/** The saved macros without reading images or views. */
	async readMacros(slug) {
		const paths = articleBundlePaths(this.blogRoot, slug);
		await assertReadableBundle(paths);
		return { macros: articleMacros(await readFile(paths.markdown, 'utf8')) };
	}

	/** The article's text files as they are now, with the revision they make together. */
	async snapshot(slug) {
		const paths = articleBundlePaths(this.blogRoot, slug);
		await assertReadableBundle(paths);
		const [source, viewsSource] = await Promise.all([readFile(paths.markdown, 'utf8'), readViewsSource(paths.views)]);
		return { paths, source, viewsSource, revision: bundleRevision(source, viewsSource) };
	}

	/**
	 * Writes a new `index.md` and `article.views.json` computed from `snapshot`.
	 * Only files that differ are written. Take the snapshot and write it
	 * within one `exclusive`, or another write may come in between.
	 */
	async writeSnapshot(snapshot, { source, viewsSource }) {
		if (source !== snapshot.source) await this.#replace(snapshot.paths.markdown, snapshot.source, source);
		if (viewsSource !== snapshot.viewsSource) await atomicWriteText(snapshot.paths.views, viewsSource);
		return bundleRevision(source, viewsSource);
	}

	/**
	 * Writes the article. Its title changed: the links to it in the other
	 * articles whose words were its title follow it (`retitled`: in how many
	 * articles), as Notion's links to a page do; `site` is the blog's address,
	 * for links written in full. `before` is given the text as it was, before
	 * it is written over (to keep it as a version).
	 * A synchronous transform, instead of a prepared change, reads and edits
	 * the latest source inside this page's write queue.
	 * @param {string} slug
	 * @param {{ source: string, expectedRevision?: string, expectedIdentity?: string } | ((current: string) => string)} change
	 */
	async save(slug, change, { site, before } = {}) {
		const { retitle, ...saved } = await this.exclusive(slug, () => typeof change === 'function'
			? triedAgain(() => this.#save(slug, change, { before }))
			: this.#save(slug, change, { before }));
		// The links in the other articles: once this one's queue is done (#rewrite).
		const retitled = retitle ? await this.#titleChanged(slug, retitle.from, retitle.to, { site }) : 0;
		return retitled ? { ...saved, retitled } : saved;
	}

	async #save(slug, change, { before }) {
		const transform = typeof change === 'function';
		if (!transform && typeof change.source !== 'string') throw new ArticleValidationError(t('页面内容必须是文本'));
		const paths = articleBundlePaths(this.blogRoot, slug);
		const { directory } = await assertReadableBundle(paths);
		const samePage = folder => {
			if (!transform && change.expectedIdentity && change.expectedIdentity !== pageIdentity(folder)) {
				throw Object.assign(new ArticleConflictError(t('同名页面已被替换，请先保留改动，再打开新页面')), { code: 'page-replaced' });
			}
		};
		samePage(directory);
		const [current, viewsSource] = await Promise.all([readFile(paths.markdown, 'utf8'), readViewsSource(paths.views)]);
		const currentRevision = bundleRevision(current, viewsSource);
		const nextSource = transform ? change(current) : change.source;
		if (typeof nextSource !== 'string') throw new ArticleValidationError(t('页面内容必须是文本'));
		// Already so: a save sent again (its answer lost on the way) is the same save, not someone else's change.
		if (current === nextSource) return { revision: currentRevision, problems: articleProblems(current) };
		const expected = transform ? undefined : change.expectedRevision;
		if (expected && currentRevision !== expected) {
			throw new ArticleConflictError(t('文件已被其他程序修改，请重新载入后再保存'));
		}
		// A version that cannot be kept (a full disk…) does not keep the text typed from being saved.
		try {
			await before?.(current);
		} catch (error) {
			console.warn(`[retainnote] 没能存下 ${slug} 的历史版本：${error instanceof Error ? error.message : error}`); // i18n-ignore: developer log
		}
		// The history write above may have yielded to a folder replacement with identical bytes.
		const stillSamePage = async () => {
			if (!transform && change.expectedIdentity) samePage((await assertReadableBundle(paths)).directory);
		};
		// Saved even when the properties are wrong, so nothing typed is lost; `problems` says what to fix.
		if (expected || transform) await this.#replace(paths.markdown, current, nextSource, { before: stillSamePage });
		else await atomicWriteText(paths.markdown, nextSource, { durable: true, before: stillSamePage });
		const revision = bundleRevision(nextSource, viewsSource);
		// Titles as typed; a page not named is linked to as 无标题 (`/page`), which its links follow from when it is named.
		const was = articleSummary(current, '').title || '无标题'; // i18n-ignore: the words of the links to it
		const is = articleSummary(nextSource, '').title || '无标题'; // i18n-ignore: the words of the links to it
		return { revision, problems: articleProblems(nextSource), ...(was !== is ? { retitle: { from: was, to: is } } : {}) };
	}

	/**
	 * The article's title went from `from` to `to`: the links to it whose words were its title follow, at
	 * once (in how many articles), or once the title has stayed `retitleAfter` ms (0 then): from the title it
	 * had before it began to change, so links that happen to read as a title half typed are left alone.
	 */
	async #titleChanged(slug, from, to, { site }) {
		if (!this.retitleAfter) return this.#retitleLinks(slug, from, to, { site });
		const waiting = this.#titles.get(slug);
		clearTimeout(waiting?.timer);
		const first = waiting?.from ?? from;
		if (first === to) {
			this.#titles.delete(slug);
			return 0;
		}
		const timer = setTimeout(() => {
			this.#titles.delete(slug);
			const run = this.#retitleLinks(slug, first, to, { site })
				.catch((error) => console.warn(`[retainnote] 链接文字没能跟着 ${slug} 的新标题改：${error?.message ?? error}`)) // i18n-ignore: developer log
				.finally(() => this.#retitling.delete(run));
			this.#retitling.add(run);
		}, this.retitleAfter);
		timer.unref?.();
		this.#titles.set(slug, { from: first, timer });
		return 0;
	}

	/** The links to `slug` in the other articles whose words are `from`, in words `to`; in how many articles. */
	/** Resolves once no title is waited on (`retitleAfter`) and the links that follow one are written. For tests. */
	async settled() {
		while (this.#titles.size || this.#retitling.size) {
			if (this.#retitling.size) await Promise.all([...this.#retitling]);
			else await new Promise((done) => setTimeout(done, 10));
		}
	}

	async #retitleLinks(slug, from, to, { site }) {
		let retitled = 0;
		for (const { slug: page, source } of await this.#sources()) {
			// Not parsed unless it may link there: a book's text takes a while to parse.
			if (page === slug || !source.includes(slug)) continue;
			if (await this.#rewrite(page, (text) => retitleArticleLinks(text, slug, from, to, { site }).source, { keep: true })) retitled += 1;
		}
		return retitled;
	}

	saveMoleculeView(slug, key, change) {
		return this.exclusive(slug, () => this.#saveMoleculeView(slug, key, change));
	}

	async #saveMoleculeView(slug, key, { format, view, display, expectedRevision }) {
		const paths = articleBundlePaths(this.blogRoot, slug);
		await assertReadableBundle(paths);
		const [source, viewsSource] = await Promise.all([readFile(paths.markdown, 'utf8'), readViewsSource(paths.views)]);
		const currentRevision = bundleRevision(source, viewsSource);
		if (expectedRevision && currentRevision !== expectedRevision) {
			throw new ArticleConflictError(t('页面或视角配置已被其他程序修改，请重新载入后再保存'));
		}
		const nextViewsSource = writeMoleculeView(viewsSource, key, format, view, display);
		await atomicWriteText(paths.views, nextViewsSource);
		const revision = bundleRevision(source, nextViewsSource);
		return { revision, chemistryViews: readMoleculeViews(nextViewsSource) };
	}
}

/** Something that takes no lock wrote the page between its being read and its being replaced: it is as that left it. */
class ChangedMeanwhileError extends ArticleConflictError {
	constructor() {
		super(t('文件已被其他程序修改，请重新载入后再保存'));
	}
}

/** `attempt`, which reads the page and works out its change, again if the page changed under it; a few times at most. */
async function triedAgain(attempt) {
	for (let tries = 1; ; tries += 1) {
		try {
			return await attempt();
		} catch (error) {
			if (!(error instanceof ChangedMeanwhileError) || tries >= WRITE_TRIES) throw error;
		}
	}
}

function pageIdentity(directory) {
	return contentRevision([directory.dev, directory.ino, directory.birthtimeNs].join(':'));
}

async function bodyVersion(paths) {
	const [{ directory, markdown }, views] = await Promise.all([
		assertReadableBundle(paths),
		lstat(paths.views, { bigint: true }).catch(error => {
			if (error?.code === 'ENOENT') return null;
			throw error;
		}),
	]);
	if (views && !views.isFile()) throw new RetainNotePathError(t('页面目录包含不允许的符号链接或文件类型'));
	const identity = pageIdentity(directory);
	const mark = file => file ? [file.dev, file.ino, file.birthtimeNs, file.ctimeNs, file.mtimeNs, file.size].join(':') : '-';
	return { identity, stamp: contentRevision([identity, mark(markdown), mark(views)].join('/')) };
}

async function assertReadableBundle(paths) {
	const [directory, markdown] = await Promise.all([lstat(paths.directory, { bigint: true }), lstat(paths.markdown, { bigint: true })]).catch((error) => {
		if (error?.code === 'ENOENT') throw new ArticleNotFoundError();
		throw error;
	});
	if (directory.isSymbolicLink() || !directory.isDirectory() || markdown.isSymbolicLink() || !markdown.isFile()) {
		throw new RetainNotePathError(t('页面目录包含不允许的符号链接或文件类型'));
	}
	return { directory, markdown };
}

/** No article, or anything else, has this folder yet. */
async function assertFree(directory) {
	try {
		await lstat(directory);
	} catch (error) {
		if (error?.code === 'ENOENT') return;
		throw error;
	}
	throw new ArticleConflictError(t('已经有一个叫 {name} 的页面了', { name: basename(directory) }));
}

export class ArticleNotFoundError extends Error {
	constructor(message = t('页面不存在')) {
		super(message);
		this.name = 'ArticleNotFoundError';
		this.statusCode = 404;
	}
}

/** A citation in Markdown: `[@key]`, `[see @key, p. 3]`. */
const CITATION = /\[[^\]\n]*@[\w:.-]/u;

function isInside(root, path) {
	return path === root || path.startsWith(root + sep);
}

/** The text with the tree's fields given (`parent`, `order`; empty or null takes one out), the rest as it was. */
function withFields(source, fields) {
	let next = source;
	for (const [key, value] of Object.entries(fields)) next = setFrontmatterField(next, key, value);
	return next;
}

/** The files under `folder` (relative, with `/`): no links, nothing hidden. */
async function filesUnder(folder, prefix = '') {
	let entries;
	try {
		entries = await readdir(folder, { withFileTypes: true });
	} catch (error) {
		if (error?.code === 'ENOENT') return [];
		throw error;
	}
	const found = [];
	for (const entry of entries) {
		if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
		if (entry.isDirectory()) found.push(...(await filesUnder(join(folder, entry.name), `${prefix}${entry.name}/`)));
		else if (entry.isFile()) found.push(`${prefix}${entry.name}`);
	}
	return found;
}

async function sameFile(left, right) {
	const [a, b] = await Promise.all([stat(left), stat(right)]);
	if (a.size !== b.size) return false;
	const [x, y] = await Promise.all([readFile(left), readFile(right)]);
	return x.equals(y);
}

/**
 * A page's img/ and assets/ copied into the folder of the page it is merged into. A file of the same name
 * there that is the same stays; one that is another file stays too, and this one is copied beside it as
 * `name-2.ext` (…-3, …); a library (assets/refs.bib) gets the entries it lacks. What was copied under
 * another name, by its path (`img/a.png` → `img/a-2.png`).
 */
async function mergeFiles(from, into) {
	const renamed = new Map();
	for (const folder of ['img', 'assets']) {
		for (const file of await filesUnder(join(from, folder), `${folder}/`)) {
			const source = resolveInside(from, file);
			const target = resolveInside(into, file);
			const there = await lstat(target).catch(() => null);
			if (!there) {
				await mkdir(dirname(target), { recursive: true });
				await cp(source, target, { errorOnExist: true, force: false });
				toldMade(target);
				continue;
			}
			if (there.isFile() && (await sameFile(source, target))) continue;
			if (file === 'assets/refs.bib' && there.isFile()) {
				await atomicWriteText(target, mergedLibrary(await readFile(target, 'utf8'), await readFile(source, 'utf8')));
				continue;
			}
			const extension = extname(file);
			const stem = file.slice(0, file.length - extension.length);
			for (let number = 2; ; number += 1) {
				const name = `${stem}-${number}${extension}`;
				const other = resolveInside(into, name);
				const taken = await lstat(other).catch(() => null);
				if (taken && !(taken.isFile() && (await sameFile(source, other)))) continue;
				if (!taken) {
					await cp(source, other, { errorOnExist: true, force: false });
					toldMade(other);
				}
				renamed.set(file, name);
				break;
			}
		}
	}
	return renamed;
}

/** `kept`'s library with the entries of `added` whose keys it lacks (one it has keeps its own). */
function mergedLibrary(kept, added) {
	const known = parseBibtex(kept);
	const heads = [...added.matchAll(/@\s*([A-Za-z]+)\s*[{(]\s*([^,\s]+)\s*,/gu)];
	const missing = [];
	for (const [index, head] of heads.entries()) {
		if (known.has(head[2]) || /^(?:comment|preamble|string)$/iu.test(head[1])) continue;
		missing.push(added.slice(head.index, heads[index + 1]?.index ?? added.length).trim());
	}
	return missing.length ? `${kept.replace(/\s*$/u, '')}\n\n${missing.join('\n\n')}\n` : kept;
}

/** The text with its links to files copied under other names (`renamed`) changed to them. */
function relinkFiles(text, renamed) {
	let next = text;
	for (const [from, to] of renamed) {
		const escaped = from.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
		next = next.replace(new RegExp(`(^|[\\s("'=:])(\\./)?${escaped}(?=$|[\\s)"'#?}\\]])`, 'gmu'), (_, lead, dot = '') => `${lead}${dot}${to}`);
	}
	return next;
}
