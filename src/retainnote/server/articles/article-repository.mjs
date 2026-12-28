import { ArticleConflictError, ArticleNotFoundError } from './article-conflict.mjs';
export { ArticleConflictError, ArticleNotFoundError };
import { randomUUID } from 'node:crypto';
import { cp, lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { setFrontmatterField, updateRetainNoteFrontmatter } from '@blog/document/frontmatter.ts';
import { comparePages } from '../../../articles/page-order.mjs';
import { atomicWriteText, contentRevision, syncFile, syncFolder, toldMade } from '../files/atomic-write.mjs';
import { ArticleHistory } from './article-history.mjs';
import { PageDraft } from './page-draft.mjs';
import { PageOperations } from './page-operations.mjs';
import { withPageLocks } from './page-lock.mjs';
import { pictureSizes } from './picture-sizes.mjs';
import { DEFAULT_ARTICLE_VIEWS, readMoleculeViews, writeMoleculeView } from '../../../articles/article-views.mjs';
import { articleBundlePaths, assertArticleSlug, resolveInside, RetainNotePathError } from '../../../articles/bundle-paths.mjs';
import { ARTICLE_FOLDERS, SLUG_PATTERN } from '@blog/markdown/articles/rules.mjs';
import { findArticleLinks, relinkArticle, retitleArticleLinks } from '@blog/markdown/articles/article-links.mjs';
import { moveBlocksToPage, withDefinitionsFor } from '@blog/document/block-moves.ts';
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
/** A page last written longer ago than this (ms) shows by its file's time that it was written since: times are too coarse for one just written. */
const SETTLED = 2_000;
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
	/** The changes to several pages at once, written down till they are done (page-operations.mjs). */
	#operations;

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
		this.#operations = new PageOperations(this.blogRoot, {
			carry: (step, how) => this.#carry(step, how),
			// Its text is still in the page it was to be taken from.
			takeBack: ({ slug }) => rm(articleBundlePaths(this.blogRoot, slug).directory, { recursive: true, force: true }),
			stash: ({ slug, next }) => new ArticleHistory(this.blogRoot).keep(slug, next, 'unsaved'),
			titleOf: async (slug) => articleSummary(await readFile(articleBundlePaths(this.blogRoot, slug).markdown, 'utf8').catch(() => ''), slug).title || slug,
			hold: (slugs, task) => this.exclusiveAll(slugs, task),
			settle: (owed) => this.#settle(owed),
		});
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
	 * What changes other articles too asks for them together (`exclusiveAll`,
	 * `changeTogether`): never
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
	 * Changes several pages as one: all of it, or nothing; cut off in the middle (a crash, a power cut), the rest is
	 * done once any program of the RetainNote's looks (`finishInterrupted`). `plan` is given the pages `slugs` as they
	 * are, held till it is all written, and says what each is to be (page-draft.mjs):
	 *
	 *     await articles.changeTogether(['from', 'to'], (pages) => {
	 *       pages.change('to', (source) => withBlock(source, block), { keep: true });
	 *       pages.change('from', (source) => withoutBlock(source, block), { keep: true, needs: ['to'] });
	 *     });
	 *
	 * Written in the order asked: what is added first, what is taken away after it, with `needs` naming the pages that
	 * must have it by then. `plan` throwing, nothing is written; what it returns is returned. Each change is a function
	 * of the page's text, asked again when an editor (which knows no lock) writes the page meanwhile. Not to be asked
	 * while holding a page (`exclusive`), nor to wait in `plan` for anything but the disk.
	 * @template T
	 * @param {string[]} slugs
	 * @param {(pages: PageDraft) => T | Promise<T>} plan
	 * @returns {Promise<T>}
	 */
	async changeTogether(slugs, plan) {
		await this.finishInterrupted();
		return this.exclusiveAll(slugs, async () => {
			const sources = [];
			for (const slug of new Set(slugs)) {
				const source = await readFile(articleBundlePaths(this.blogRoot, slug).markdown, 'utf8').catch((error) => {
					if (error?.code === 'ENOENT') return null;
					throw error;
				});
				if (source !== null) sources.push({ slug, source });
			}
			return this.#commit(new PageDraft(sources), plan);
		});
	}

	/**
	 * `changeTogether` where which pages it takes is only known from all of them (who links to a page, who is beside
	 * it): `touched` tells them from the pages as they are, then, those held, the plan is made from the pages read
	 * again. One more by then (a link just written): asked again with it.
	 */
	async #changeAmong(touched, plan) {
		await this.finishInterrupted();
		const summaries = new Map();
		const settled = Date.now() - SETTLED;
		const before = await this.#sources();
		// The pages not written for a while need no reading twice.
		const known = new Map(before.filter(({ modified }) => modified < settled).map((page) => [page.slug, page]));
		let slugs = await touched(new PageDraft(before, summaries));
		for (let tries = 1; ; tries += 1) {
			const held = new Set(slugs);
			const done = await this.exclusiveAll(slugs, async () => {
				// Read here, not shared with a scan begun before these were held.
				const sources = await this.#readSources(known);
				const now = await touched(new PageDraft(sources, summaries));
				if (now.some((slug) => !held.has(slug))) return { more: now };
				return { value: await this.#commit(new PageDraft(sources, summaries), plan) };
			});
			if (!done.more) return done.value;
			if (tries >= WRITE_TRIES) throw new ChangedMeanwhileError();
			slugs = [...held, ...done.more];
		}
	}

	async #commit(draft, plan) {
		const value = await plan(draft);
		const left = await this.#operations.commit(draft.steps);
		if (left.length) throw new ArticleConflictError(t('{pages} 刚被别处改过，没有写入，要写的那份存进了它的历史版本；其他页面已经改好', { pages: left.join(t('、')) }));
		return value;
	}

	/**
	 * Does the rest of the changes to several pages that a program ended in the middle of (page-operations.mjs). Asked
	 * by whoever starts, or is about to make another. Never throws, and leaves alone what a program still running does.
	 */
	finishInterrupted() {
		return this.#operations.recover();
	}

	/** What the author is to know of the changes finished so (a page that had been changed since), given to `tell` once. */
	tellInterrupted(tell) {
		return this.#operations.tellLeft(tell);
	}

	/** One step of a change to several pages (page-draft.mjs), its page held; done already, it is only found so. */
	async #carry(step, { live, again }) {
		const paths = articleBundlePaths(this.blogRoot, step.slug);
		if (step.do === 'renamed') {
			// Kept outside the pages, and not worth undoing the rename for.
			await Promise.resolve(this.renamed?.(step.slug, step.to)).catch((error) => console.warn(`[retainnote] ${error instanceof Error ? error.message : error}`));
			return 'done';
		}
		if (step.do === 'move') return this.#moveFolder(paths, step);
		const readNow = () => readFile(paths.markdown, 'utf8').catch((error) => {
			if (error?.code === 'ENOENT') return null;
			throw error;
		});
		if (step.do === 'make') {
			const there = live ? null : await readNow();
			// Its text goes in last: with it, the page is whole.
			if (there !== null) return there === step.next ? 'done' : 'changed';
			await this.#create(paths, step.next, step, { begun: !live });
			return 'done';
		}
		return triedAgain(async () => {
			const source = await readNow();
			if (source === null) return 'gone';
			if (source === step.next) return 'done';
			if (source !== step.was) {
				// Only who thought of it can say what it makes of another text.
				if (!step.change) return 'changed';
				const next = step.change(source);
				if (next === source) return 'done';
				Object.assign(step, { was: source, next });
				await again(step);
			}
			if (step.keep) await this.#keep(step.slug, source, step.keepWith);
			await this.#replace(paths.markdown, source, step.next);
			return 'done';
		});
	}

	/** A page's folder moved (another name, the trash), unless its text is not the one it was to be moved with. */
	async #moveFolder(paths, { to, was, folder }) {
		const target = resolve(this.blogRoot, to);
		const look = (path) => lstat(path, { bigint: true }).catch((error) => {
			if (error?.code === 'ENOENT') return null;
			throw error;
		});
		const [from, there] = await Promise.all([look(paths.directory), look(target)]);
		// There, and it is that folder: the one under the old name now, if any, is another page.
		if (there && (!from || String(there.ino) === folder)) return 'done';
		if (!from) return 'gone';
		if (there || (await readFile(paths.markdown, 'utf8').catch(() => null)) !== was) return 'changed';
		await mkdir(dirname(target), { recursive: true });
		await rename(paths.directory, target);
		for (const parent of new Set([dirname(target), this.blogRoot])) await syncFolder(parent);
		return 'done';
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

	/**
	 * Every page's Markdown and modification time, shared with concurrent startup consumers: whole, what a program was
	 * cut off in the middle of finished first (the old databases are made pages from these).
	 */
	async sources() {
		await this.finishInterrupted();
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

	/** `known`: pages read before, by folder name, not read again while their file is the same by its time and length. */
	async #readSources(known = null) {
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
					const was = known?.get(slug);
					if (was) {
						const info = await stat(markdown);
						if (info.mtimeMs === was.modified && info.size === was.size) return was;
					}
					const [source, info] = await Promise.all([readFile(markdown, 'utf8'), stat(markdown)]);
					return { slug, source, modified: info.mtimeMs, size: info.size };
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
	 * `inParent` (its text in, its text out) says what else becomes of that page
	 * (the section taken out of it): both are written, or, when it throws, neither.
	 */
	async create({ slug, title, parent = '', body = '', files = [], type = '', kind = '', link = false, inParent = null, description, tags, props, order, icon, heroImage }) {
		assertArticleSlug(slug);
		if (parent) assertArticleSlug(parent);
		if (typeof body !== 'string' || !Array.isArray(files)) throw new ArticleValidationError(t('新页面的内容无效'));
		const paths = articleBundlePaths(this.blogRoot, slug);
		const source = createArticleSource({ title, parent, body, type, kind, description, tags, props, order, icon, heroImage });
		const make = { parent, body, files, heroImage };
		// Its link's words its title, or 无标题 till it has one (they follow it as it is typed: #titleChanged).
		const change = inParent ?? (link ? (text) => withPageBlock(text, slug, String(title ?? '').trim() || '无标题') : null); // i18n-ignore: the words of the link to it
		// Making the folder is taking the name: two made at once, one of them is refused.
		if (!parent || !change) await this.exclusive(slug, () => this.#create(paths, source, make));
		else {
			await this.changeTogether([slug, parent], async (pages) => {
				await assertFree(paths.directory, t('该页面目录已经存在'));
				pages.make(slug, source, make);
				pages.change(parent, change, { keep: true, needs: [slug] });
			});
		}
		this.#parents?.set(slug, parent);
		return { slug };
	}

	/** `begun`: by a program that ended before it was whole: its folder is this page's. */
	async #create(paths, source, { parent, body, files, heroImage }, { begun = false } = {}) {
		try {
			await mkdir(paths.directory);
		} catch (error) {
			if (error?.code !== 'EEXIST') throw error;
			if (!begun) throw new ArticleConflictError(t('该页面目录已经存在'));
			for (const file of await filesUnder(paths.directory)) if (file.endsWith('.tmp')) await rm(join(paths.directory, file), { force: true });
		}
		try {
			await Promise.all(ARTICLE_FOLDERS.map((name) => mkdir(paths[name], { recursive: true })));
			await writeFile(paths.views, DEFAULT_ARTICLE_VIEWS, { encoding: 'utf8', flag: begun ? 'w' : 'wx' });
			if (parent) {
				const cover = heroImage ? articlePath(heroImage) : null;
				await this.#copyParentFiles(parent, paths.directory, body, cover ? [...files, cover] : files);
			}
			// Last, and on the disk: a page is there once its text is, and what it was made from may be taken away then.
			await atomicWriteText(paths.markdown, source, { durable: true });
			await syncFolder(this.blogRoot);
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
			if (!(await lstat(target).catch(() => null))) await copyWhole(real, target);
		}
	}

	/**
	 * Gives the article another folder name, which is its address on the blog
	 * (`/blog/<slug>/`). Its text says nothing of its folder, so nothing in it
	 * changes; the pages under it (`parent:` its old name) are put under its new one.
	 */
	async rename(slug, to, { site } = {}) {
		const from = articleBundlePaths(this.blogRoot, slug);
		assertArticleSlug(to);
		await assertReadableBundle(from);
		if (to === slug) return { slug, relinked: 0 };
		const target = articleBundlePaths(this.blogRoot, to).directory;
		/** The pages whose links followed it. */
		const relinked = new Set();
		await this.#changeAmong((pages) => [slug, to, ...pages.under(slug), ...pages.mentioning(slug)], async (pages) => {
			const { directory } = await assertReadableBundle(from);
			await assertFree(target);
			const touched = new Set([...pages.under(slug), ...pages.mentioning(slug)]);
			pages.rename(slug, to, { path: relative(this.blogRoot, target), folder: directory.ino });
			for (const page of touched) {
				if (page !== slug && pages.summary(page).parent === slug) pages.change(page, (source) => withFields(source, { parent: to }), { needs: [slug] });
				// The links to it in the articles (its own too) follow it to its new address; a database's blocks in
				// other pages name it by its folder.
				const at = page === slug ? to : page;
				pages.change(at, (source) => {
					const next = relinkDatabases(relinkArticle(source, slug, to, { site }).source, slug, to);
					if (next !== source) relinked.add(at);
					return next;
				}, { keep: true, needs: [slug] });
			}
		});
		if (this.#parents?.has(slug)) {
			const parent = this.#parents.get(slug);
			this.#parents.delete(slug);
			this.#parents.set(to, parent);
			for (const [child, place] of this.#parents) if (place === slug) this.#parents.set(child, to);
		}
		return { slug: to, relinked: relinked.size };
	}

	/**
	 * Puts the article under another page (`parent:` its folder name), or, with
	 * `parent` empty, at the top. Not under itself, nor under a page under it.
	 * With `before` or `after` (a page under the same one), just there among
	 * them: those pages are numbered again (`order:` 10, 20, …) in the order
	 * they then have (put before the first or after the last, only it is). Without, after the pages given an order there, if any.
	 * `drawn`: its page block was put there already (a row dropped among the page's lines). `back`: its last move taken back (撤销): the order it had, its page block where it was, if that page is still as it was left.
	 */
	async setParent(slug, parent, options = {}) {
		assertArticleSlug(slug);
		if (parent) assertArticleSlug(parent);
		await assertReadableBundle(articleBundlePaths(this.blogRoot, slug));
		const move = await this.#changeAmong(
			(pages) => {
				this.#planMove(pages, slug, parent, options);
				return [slug, ...pages.touched];
			},
			(pages) => this.#planMove(pages, slug, parent, options),
		);
		this.#parents?.set(slug, parent);
		if (move) {
			this.#moves.delete(slug);
			if (!move.back) this.#moves.set(slug, move);
			if (this.#moves.size > MOVES_KEPT) this.#moves.delete(this.#moves.keys().next().value);
		}
		return { slug, parent };
	}

	/**
	 * Blocks of the page `slug` moved to the page `to` (@blog/document/block-moves.ts: `what`, `place`), with the
	 * footnotes and links they use and copies of the files they name; a page under `slug` whose block is among them
	 * goes under `to`. Both pages are changed, or neither.
	 * @param {string} slug
	 * @param {string} to
	 * @param {import('@blog/document/block-moves.ts').BlocksToMove} what
	 * @param {import('@blog/document/block-edits.ts').BlockPlace} place
	 */
	async moveBlocks(slug, to, what, place) {
		const [from, into] = [slug, to].map((page) => articleBundlePaths(this.blogRoot, page));
		if (slug === to) throw new ArticleValidationError(t('两页是同一页'));
		const bodyOf = (source) => parseRetainNoteDocument(source).body.raw;
		const planned = (pages, files = {}) => {
			const made = moveBlocksToPage(bodyOf(pages.source(slug)), bodyOf(pages.source(to)), what, place, { files });
			return { ...made, children: made.pages.filter((page) => page !== slug && pages.has(page) && (pages.summary(page).parent ?? '') === slug) };
		};
		const done = await this.#changeAmong((pages) => [slug, to, ...planned(pages).children], async (pages) => {
			await Promise.all([from, into].map(assertReadableBundle));
			const [source, target] = [slug, to].map((page) => bodyOf(pages.source(page)));
			const first = planned(pages);
			// Refused before a file is copied: a page cannot go under itself.
			for (const child of first.children) if (child === to || pages.below(child).includes(to)) throw new ArticleValidationError(t('不能放到它自己或它下面的页面下面'));
			// The files first, so what is moved finds them there; under another name where that page has another of the name.
			const cites = (text) => text.match(CITATIONS)?.length ?? 0;
			const files = {};
			for (const file of [...first.files, ...(cites(first.target.body) > cites(target) ? ['assets/refs.bib'] : [])]) {
				const name = await bringFile(from.directory, into.directory, file);
				if (name && name !== file) files[file] = name;
			}
			const made = planned(pages, files);
			const withBody = (text, body) => replaceRetainNoteDocumentBody(parseRetainNoteDocument(text), body);
			pages.change(to, (text) => withBody(text, moveBlocksToPage(source, bodyOf(text), what, place, { files }).target.body), { keep: true });
			pages.change(slug, (text) => {
				// What leaves is what the other page was given, or it stays.
				const again = moveBlocksToPage(bodyOf(text), target, what, place, { files });
				if (again.target.body !== made.target.body) throw new ChangedMeanwhileError();
				return withBody(text, again.source.body);
			}, { keep: true, needs: [to] });
			for (const child of made.children) this.#planMove(pages, child, to, { needs: [to], placed: true });
			const above = pages.source(to).slice(0, parseRetainNoteDocument(pages.source(to)).body.start).split(/\r\n|\r|\n/u).length - 1;
			return { ...made, copied: files, above };
		});
		for (const child of done.children) {
			this.#moves.delete(child);
			this.#parents?.set(child, to);
		}
		return done;
	}

	/**
	 * What `setParent` changes, in `pages`; the move, for taking it back (null: under the same page still). `placed`:
	 * its page block has moved already; `needs`: the pages to be written first.
	 */
	#planMove(pages, slug, parent, { before = '', after = '', back = false, drawn = false, placed = false, needs = [] } = {}) {
		if (!pages.has(slug)) throw new ArticleNotFoundError();
		if (parent) {
			if (!pages.has(parent)) throw new ArticleNotFoundError(t('上级页面不存在'));
			for (let at = parent, steps = 0; at && steps <= pages.size; at = pages.has(at) ? pages.summary(at).parent ?? '' : '', steps += 1) {
				if (at === slug) throw new ArticleValidationError(t('不能放到它自己或它下面的页面下面'));
			}
		}
		const moved = pages.summary(slug);
		const from = moved.parent ?? '';
		const title = moved.title || slug;
		const next = before || after;
		if (next && (!pages.has(next) || pages.summary(next).parent !== parent || next === slug)) throw new ArticleValidationError(t('要放在旁边的页面不在那里'));
		const last = back ? this.#moves.get(slug) : null;
		const undone = last && last.from === parent && last.to === from ? last : null;
		// Under another page now: no longer a row of a database of the one it left.
		const left = from !== parent && moved.database ? { database: null } : {};
		const place = (order) => pages.change(slug, (source) => withFields(source, { parent, order, ...left }), { needs });
		/** The pages around it numbered again. */
		const renumbered = [];
		if (undone) pages.change(slug, (source) => withFields(source, { parent, order: typeof undone.order === 'number' ? undone.order : null }));
		else {
			const siblings = pages.under(parent).filter((page) => page !== slug).map((page) => ({ ...pages.summary(page), slug: page })).sort(comparePages);
			if (next) {
				const beside = siblings.find((page) => page.slug === next);
				const index = siblings.indexOf(beside) + (after ? 1 : 0);
				// Before the first of them: a number less than its, the others' files let be (a database's 新建, however many rows).
				// After the last, one more.
				if (typeof beside.order === 'number' && (index === 0 || index === siblings.length)) place(beside.order + (after ? 10 : -10));
				else {
					place((index + 1) * 10);
					for (const [at, page] of siblings.entries()) {
						const order = (at < index ? at + 1 : at + 2) * 10;
						if (page.order !== order) renumbered.push([page.slug, order]);
					}
				}
			} else {
				const orders = siblings.map((page) => page.order).filter((order) => typeof order === 'number');
				place(orders.length ? Math.max(...orders) + 10 : !siblings.length && parent && pages.summary(parent).type === 'database' ? 10 : null);
			}
		}
		if (placed) return null;
		// As Notion has it: a page moved under another is a page block at the end of it, and no longer one in the page
		// it left (only a line that is just a link to it; a link in a sentence stays). There first, then no longer here.
		const move = from === parent ? null : { from, to: parent, order: moved.order, left: null, given: false, back: Boolean(undone) };
		if (move && parent && undone?.left) pages.change(parent, (source) => (source === undone.left.without ? undone.left.source : withPageBlock(source, slug, title)), { needs: [slug] });
		else if (move && parent && !undone) {
			pages.change(parent, (source) => {
				const given = withPageBlock(source, slug, title);
				move.given = given !== source || drawn;
				return given;
			}, { needs: [slug] });
		}
		// (Taken back: one it had there before is let be.)
		if (move && from && pages.has(from) && (!undone || undone.given)) {
			pages.change(from, (source) => {
				const without = withoutPageBlock(source, slug);
				move.left = without === source ? null : { source, without };
				return without;
			}, { needs: [slug] });
		}
		for (const [page, order] of renumbered) pages.change(page, (source) => withFields(source, { order }));
		return move;
	}

	/**
	 * To the trash: the page with those under it, or (`lift`) alone, those under it put under the page it was under.
	 * `place`: where in the trash a page goes (`ArticleFileManager.trashPlace`). The pages gone, and their names there,
	 * the lowest first.
	 * @param {string} slug
	 * @param {{ lift?: boolean, place: (slug: string) => Promise<{ trashed: string, trashedTo: string }> }} options
	 */
	async trash(slug, { lift = false, place }) {
		const planned = (pages) => {
			if (!pages.has(slug)) throw new ArticleNotFoundError();
			if (!lift) return [slug, ...pages.below(slug)];
			const above = pages.summary(slug).parent ?? '';
			for (const child of pages.under(slug)) this.#planMove(pages, child, pages.has(above) ? above : '');
			return [slug];
		};
		return this.#changeAmong(
			(pages) => {
				const going = planned(pages);
				return [...going, ...pages.touched];
			},
			async (pages) => {
				const deleted = planned(pages);
				const trashed = [];
				for (const page of [...deleted].reverse()) trashed.push(await this.#planTrash(pages, page, place));
				return { deleted, trashed };
			},
		);
	}

	/** The page put in the trash once those it `needs` are written; its name there. */
	async #planTrash(pages, slug, place, needs = []) {
		const { directory } = await assertReadableBundle(articleBundlePaths(this.blogRoot, slug));
		const { trashed, trashedTo } = await place(slug);
		pages.move(slug, { path: relative(this.blogRoot, trashedTo), folder: directory.ino, needs });
		return trashed;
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
			await this.changeTogether([from, parent].filter(Boolean), (pages) => {
				if (pages.has(parent)) pages.change(parent, (text) => withPageBlock(text, slug, title || '无标题')); // i18n-ignore: the words of the link to it
				if (pages.has(from)) pages.change(from, (text) => withoutPageBlock(text, slug));
			});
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
	 * article itself goes to the trash with `trash` (where in it: `trash`'s
	 * `place`), once all that is written; without, it is left for the caller to.
	 * @param {string} slug
	 * @param {{ site?: string, before?: (parent: string, source: string) => unknown, trash?: ((slug: string) => Promise<{ trashed: string, trashedTo: string }>) | null }} [options]
	 */
	async merge(slug, { site, before, trash = null } = {}) {
		assertArticleSlug(slug);
		const own = articleBundlePaths(this.blogRoot, slug);
		await assertReadableBundle(own);
		const { parent } = articleSummary(await readFile(own.markdown, 'utf8'), slug);
		if (!parent) throw new ArticleValidationError(t('它不在别的页面下面，没有可以并入的上级'));
		const above = articleBundlePaths(this.blogRoot, parent);
		const trashed = await this.#changeAmong((pages) => [slug, parent, ...pages.under(slug), ...pages.mentioning(slug)], async (pages) => {
			await assertReadableBundle(own);
			// Moved while it waited: the page it is under now is not one of those held.
			if (pages.summary(slug).parent !== parent) throw new ArticleConflictError(t('文件已被其他程序修改，请重新载入后再保存'));
			await assertReadableBundle(above);
			const source = pages.source(slug);
			// Its files first, so what the section links to is there once the section is; one of the same name
			// that is another file is copied under another name, and the section's links to it changed.
			const renamed = await mergeFiles(own.directory, above.directory);
			const body = relinkFiles(source.replace(/^(?:\uFEFF)?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u, '').trim(), renamed);
			const section = `## ${pages.summary(slug).title}\n\n${body}`.trim();
			const following = new Set([...pages.under(slug), ...pages.mentioning(slug)]);
			pages.change(parent, (text) => {
				const document = parseRetainNoteDocument(text);
				// There already (a merge stopped halfway, asked again): not twice.
				if (document.body.raw.replace(/\r\n/gu, '\n').includes(section.replace(/\r\n/gu, '\n'))) return text;
				// Its footnotes and link definitions beside that page's: one of the same name that says something else gets another.
				return replaceRetainNoteDocumentBody(document, withPageInstead(document.body.raw, slug, withDefinitionsFor(document.body.raw, section).markdown));
			}, { keep: before ? (page, text) => before(page, text) : true });
			for (const page of following) {
				if (page === slug) continue;
				if (pages.summary(page).parent === slug) pages.change(page, (text) => withFields(text, { parent }), { needs: page === parent ? [] : [parent] });
				pages.change(page, (text) => relinkArticle(text, slug, parent, { site }).source, { keep: true, needs: page === parent ? [] : [parent] });
			}
			return trash ? this.#planTrash(pages, slug, trash, [parent]) : null;
		});
		return { slug, parent, ...(trashed ? { trashed } : {}) };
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
	async #keep(slug, source, keep = this.keep) {
		try {
			await keep?.(slug, source);
		} catch (error) {
			console.warn(`[retainnote] 没能存下 ${slug} 的历史版本：${error instanceof Error ? error.message : error}`); // i18n-ignore: developer log
		}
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
			? triedAgain(() => this.#save(slug, change, { site, before }))
			: this.#save(slug, change, { site, before }));
		// The links in the other articles: once this one's queue is done, those articles held themselves.
		const retitled = retitle ? await this.#titleChanged(slug, retitle.from, retitle.to, { site, owed: retitle.owed }) : 0;
		return retitled ? { ...saved, retitled } : saved;
	}

	async #save(slug, change, { site, before }) {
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
		// Titles as typed; a page not named is linked to as 无标题 (`/page`), which its links follow from when it is named.
		const was = articleSummary(current, '').title || '无标题'; // i18n-ignore: the words of the links to it
		const is = articleSummary(nextSource, '').title || '无标题'; // i18n-ignore: the words of the links to it
		// Written down before the title is: this program ending before the links have followed it, nothing would say what
		// they were called. Once while a title is typed, from what it was at first.
		const owed = was !== is && !this.#titles.has(slug) ? await this.#oweLinks({ slug, from: was, site }) : null;
		try {
			// Saved even when the properties are wrong, so nothing typed is lost; `problems` says what to fix.
			if (expected || transform) await this.#replace(paths.markdown, current, nextSource, { before: stillSamePage });
			else await atomicWriteText(paths.markdown, nextSource, { durable: true, before: stillSamePage });
		} catch (error) {
			await owed?.paid().catch(() => {});
			throw error;
		}
		const revision = bundleRevision(nextSource, viewsSource);
		return { revision, problems: articleProblems(nextSource), ...(was !== is ? { retitle: { from: was, to: is, owed } } : {}) };
	}

	/** That the links to a page are to follow its title, written down (`PageOperations.owe`); not there to be written, the title is saved all the same. */
	async #oweLinks(owed) {
		try {
			return await this.#operations.owe({ links: owed });
		} catch (error) {
			console.warn(`[retainnote] ${error instanceof Error ? error.message : error}`);
			return null;
		}
	}

	/** Something owed by a program that ended: the links to a page follow the title it has now. */
	async #settle({ links: { slug, from, site } }) {
		const source = await readFile(articleBundlePaths(this.blogRoot, slug).markdown, 'utf8').catch((error) => {
			if (error?.code === 'ENOENT') return null;
			throw error;
		});
		if (source === null) return;
		const now = articleSummary(source, '').title || '无标题'; // i18n-ignore: the words of the links to it
		if (now !== from) await this.#retitleLinks(slug, from, now, { site });
	}

	/**
	 * The article's title went from `from` to `to`: the links to it whose words were its title follow, at
	 * once (in how many articles), or once the title has stayed `retitleAfter` ms (0 then): from the title it
	 * had before it began to change, so links that happen to read as a title half typed are left alone.
	 */
	async #titleChanged(slug, from, to, { site, owed = null }) {
		if (!this.retitleAfter) return this.#followTitle(slug, from, to, { site, owed });
		const waiting = this.#titles.get(slug);
		clearTimeout(waiting?.timer);
		// Two saves at once each wrote it down: the first says from what.
		if (waiting?.owed) await owed?.paid();
		const first = waiting?.from ?? from;
		const paper = waiting?.owed ?? owed;
		if (first === to) {
			this.#titles.delete(slug);
			await paper?.paid();
			return 0;
		}
		const timer = setTimeout(() => {
			this.#titles.delete(slug);
			const run = this.#followTitle(slug, first, to, { site, owed: paper })
				.catch((error) => console.warn(`[retainnote] 链接文字没能跟着 ${slug} 的新标题改：${error?.message ?? error}`)) // i18n-ignore: developer log
				.finally(() => this.#retitling.delete(run));
			this.#retitling.add(run);
		}, this.retitleAfter);
		timer.unref?.();
		this.#titles.set(slug, { from: first, timer, owed: paper });
		return 0;
	}

	/** Resolves once no title is waited on (`retitleAfter`) and the links that follow one are written. For tests. */
	async settled() {
		while (this.#titles.size || this.#retitling.size) {
			if (this.#retitling.size) await Promise.all([...this.#retitling]);
			else await new Promise((done) => setTimeout(done, 10));
		}
	}

	/** `#retitleLinks`, and what was written down of it done with; not done now, left for the next program to do. */
	async #followTitle(slug, from, to, { site, owed }) {
		try {
			const retitled = await this.#retitleLinks(slug, from, to, { site });
			await owed?.paid();
			return retitled;
		} catch (error) {
			await owed?.leave();
			throw error;
		}
	}

	/** The links to `slug` in the other articles whose words are `from`, in words `to`; in how many articles. */
	async #retitleLinks(slug, from, to, { site }) {
		const linking = (pages) => pages.mentioning(slug).filter((page) => page !== slug);
		const retitled = new Set();
		await this.#changeAmong(linking, (pages) => {
			for (const page of linking(pages)) {
				pages.change(page, (source) => {
					const next = retitleArticleLinks(source, slug, from, to, { site }).source;
					if (next !== source) retitled.add(page);
					return next;
				}, { keep: true });
			}
		});
		return retitled.size;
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
async function assertFree(directory, said = t('已经有一个叫 {name} 的页面了', { name: basename(directory) })) {
	try {
		await lstat(directory);
	} catch (error) {
		if (error?.code === 'ENOENT') return;
		throw error;
	}
	throw new ArticleConflictError(said);
}

/** A citation in Markdown: `[@key]`, `[see @key, p. 3]`. */
const CITATION = /\[[^\]\n]*@[\w:.-]/u;
const CITATIONS = new RegExp(CITATION, 'gu');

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

/** `source` copied to `target`, where there is nothing: whole or not at all, else one cut short would be taken for another file next time. */
async function copyWhole(source, target) {
	const temporary = `${target}.${randomUUID()}.tmp`;
	try {
		await cp(source, temporary);
		await syncFile(temporary);
		await rename(temporary, target);
	} catch (error) {
		await rm(temporary, { force: true }).catch(() => {});
		throw error;
	}
	toldMade(target);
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
			const name = await bringFile(from, into, file);
			if (name && name !== file) renamed.set(file, name);
		}
	}
	return renamed;
}

/** One file of an article copied to another's folder: its name there; null when it has none such, or it leads out of the article. */
async function bringFile(from, into, file) {
	const source = await realpath(resolveInside(from, file)).catch(() => null);
	if (!source || !isInside(await realpath(from), source) || !(await lstat(source)).isFile()) return null;
	const target = resolveInside(into, file);
	const there = await lstat(target).catch(() => null);
	if (!there) {
		await mkdir(dirname(target), { recursive: true });
		await copyWhole(source, target);
		return file;
	}
	if (there.isFile() && (await sameFile(source, target))) return file;
	if (file === 'assets/refs.bib' && there.isFile()) {
		await atomicWriteText(target, mergedLibrary(await readFile(target, 'utf8'), await readFile(source, 'utf8')), { durable: true });
		return file;
	}
	const extension = extname(file);
	const stem = file.slice(0, file.length - extension.length);
	for (let number = 2; ; number += 1) {
		const name = `${stem}-${number}${extension}`;
		const other = resolveInside(into, name);
		const taken = await lstat(other).catch(() => null);
		if (taken && !(taken.isFile() && (await sameFile(source, other)))) continue;
		if (!taken) await copyWhole(source, other);
		return name;
	}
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
