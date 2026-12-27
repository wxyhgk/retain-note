// The pages: made, opened, moved, published, starred; where the open one is (the bar's path, ‹ ›); its ⋯ menu.
import { ClipboardCopy, Download, FolderSearch, FolderUp, Globe, ImageDown, ListOrdered, MessageCircleQuestion, Newspaper, Space, TextQuote, Upload, History, LayoutTemplate, Link, MoveHorizontal, Send } from '@blog/icons/index.ts';
import { t } from '@blog/i18n/index.mjs';
import { articleAddress } from '@blog/markdown/articles/rules.mjs';
import { articleGlance, clipWebPage, createArticle, createDatabase, getArticle, importFromNotion, importMarkdown as importPages, notionLink, notionSending, renderTemplate, revealArticleFile, saveArticle, saveAsTemplate, saveWebPicture, sendToNotion, setArticleParent, RetainNoteApiError, type NotionFound, type PagePlace } from '../api/client';
import { writeAnswer } from '../ai/panel/clipboard-write';
import { menuGroups, showContextMenu, type MenuItem } from '../common/context-menu';
import { keepText, keptText, STORED } from '../common/kept';
import { timeAgo } from '../common/time-ago';
import { showToast } from '../common/toast';
import { pageActions, type PageActions, type PageMenuHost } from '../pages/page-menu';
import { favoriteSlugs, moveFavorite, toggleFavorite } from '../pages/favorites';
import { chooseMarkdown, packForImport } from '../pages/import-markdown';
import { autoSlug, freeSlug, isAutoSlug, readableSlug } from '@blog/document/page-names.ts';
import { setFrontmatterField } from '@blog/document/frontmatter.ts';
import { parseRetainNoteDocument } from '@blog/document/parse.ts';
import { runCommand } from '../plugin-ui';
import { pluginCommands } from '../plugins';
import { openDialog } from '../shell/dialogs/Dialogs';
import { shell as shellState, type VisitShown } from '../shell/shell-state';
import { createVisits, type VisitPlace } from '../pages/visits';
import { trackWrite } from '../state/writes';
import { revealLabel } from '../files/file-menu';
import type { ArticleSummary } from '../types';
import type { RetainNote } from './retainnote';
import { rememberRecent } from '../state/recent-pages';
import { saveWebPictures, webPictures } from '../editor/web-pictures';
import { showHeadingNumbers } from '@blog/editor-kit/blocks/heading-numbers.ts';
import { spaceOutCjk } from '@blog/editor-kit/blocks/cjk-spacing.ts';


/** The page open last, kept on this machine: what the RetainNote opens again when it is started, not the first page. */
const LAST_OPENED = STORED.lastArticle;

function lastOpened(): string | null {
	return keptText(LAST_OPENED);
}

function rememberOpened(slug: string): void {
	rememberRecent(slug);
	// Storage refused (a private window): the first page next time.
	keepText(LAST_OPENED, slug);
}

/** `menuHost`: what any page's menu does (pages/page-menu.ts), the open one's ⋯ too. */
export function createPages(retainnote: RetainNote, askNote: (selected: boolean) => void, menuHost: PageMenuHost) {
	const { session, articleList, articleActions, properties, editorScroll } = retainnote;
	const slugs = () => articleList.articles().map((article) => article.slug);

	/**
	 * The pages opened, in order, for ‹ and › in the bar (as Notion's; pages/visits.ts); the places each can go to, named
	 * as the pages are now (renamed, their titles follow), for their lists (held down) and 全部历史. From Kettu:
	 * src/renderer/src/features/shell/place-title.ts (`usePlaceTitle`; adapted): there a place's name is read from the
	 * stores as they are now, here from the page list each time it changes.
	 */
	const visited = (() => {
		const visits = createVisits();
		const exists = () => {
			const have = new Set(slugs());
			return (slug: string) => have.has(slug);
		};
		let told = '';
		function tell(): void {
			const bySlug = new Map(articleList.articles().map((article) => [article.slug, article]));
			const named = (place: VisitPlace): VisitShown => {
				const page = bySlug.get(place.slug);
				return { ...place, title: page?.title || t('无标题'), ...(page?.icon ? { icon: page.icon } : {}) };
			};
			const has = exists();
			const now = visits.current();
			const shown = { back: visits.places('back', has).map(named), forward: visits.places('forward', has).map(named), now: now ? named({ ...now, index: -1 }) : null };
			// The list read anew, the tree's pages unfolded, chosen: told only when what they show changed.
			const said = JSON.stringify(shown);
			if (said === told) return;
			told = said;
			shellState.set({ nav: { back: shown.back.length > 0, forward: shown.forward.length > 0 }, visits: shown });
		}
		articleList.follow(tell);
		function open(slug: string | null): void {
			if (!slug) return;
			retainnote.showView('editor');
			void session.open(slug);
		}
		return {
			shown(slug: string): void {
				rememberOpened(slug);
				visits.shown(slug);
				tell();
			},
			/** One page back (-1) or forward (1), past those deleted since. */
			step(by: -1 | 1): void {
				open(visits.step(by, exists()));
			},
			/** A page of ‹'s or ›'s list gone to in one step. */
			goTo(place: VisitPlace): void {
				open(visits.goTo(place));
			},
		};
	})();

	/** Reads the article list and opens one: `slug`, the one in the address, the one open last, or the first. */
	async function openFromList(slug?: string, discard = false): Promise<void> {
		const articles = await articleList.load();
		const exists = (wanted: string | null | undefined) => (wanted && articles.some((article) => article.slug === wanted) ? wanted : undefined);
		const initial = exists(slug) ?? exists(new URL(window.location.href).searchParams.get('article')) ?? exists(lastOpened()) ?? articles[0]?.slug;
		if (initial) await session.open(initial, { discard });
		else retainnote.topBar.showEmpty();
	}

	/**
	 * A new page, at once (as in Notion): no dialog, no folder name to think of
	 * (one is made up; it gets one read from the title when it is published);
	 * opened with its title selected, to be typed over. Under `parent` when given.
	 */
	async function newPage(parent = ''): Promise<void> {
		if (!(await session.saveBeforeLeaving())) return;
		const slug = freeSlug(autoSlug(), slugs());
		try {
			// Not named: its title to type, or not (a note may have none, as in Notion); the page above links to it.
			await trackWrite(() => createArticle(slug, '', parent, { link: true }));
		} catch (error) {
			showToast(error instanceof Error ? error.message : t('新建失败'), true);
			return;
		}
		await enterNewPage(slug);
	}

	// No page yet: what looks like an untitled page is none, so a click on its title or the space under it makes the first.
	let makingFirst = false;
	const noPages = () => articleList.loaded() && !articleList.articles().length;
	articleList.follow(() => editorScroll.classList.toggle('is-empty-workspace', !articleList.articles().length));
	editorScroll.addEventListener('click', () => {
		if (makingFirst || !noPages()) return;
		makingFirst = true;
		void newPage().finally(() => (makingFirst = false));
	});

	/** Create under a tree row without changing the selection, view or navigation history. */
	async function createChildInTree(parent: string, title: string): Promise<string | null> {
		if (session.slug === parent && !(await session.flush())) return null;
		const slug = freeSlug(autoSlug(), slugs());
		try {
			await trackWrite(() => createArticle(slug, title, parent, { link: true }));
		} catch (error) {
			showToast(error instanceof Error ? error.message : t('新建失败'), true);
			return null;
		}
		// Linking the child changes the parent's body. Merge edits typed during the request
		// rather than reloading a stale copy over the current document.
		if (session.slug === parent) session.changedOnDisk(['index.md']);
		// The page exists even if refreshing fails. Don't prompt for a second create.
		try {
			await articleList.load();
		} catch {
			showToast(t('已新建子页面「{title}」，请刷新页面列表', { title }), true);
		}
		return slug;
	}

	/**
	 * A new database (as Notion's full-page one): a page of its own, its rows the pages to be made under it; under
	 * `parent` when given; opened, its title selected.
	 */
	async function newDatabase(parent = ''): Promise<void> {
		if (!(await session.saveBeforeLeaving())) return;
		let slug: string;
		try {
			slug = (await trackWrite(() => createDatabase('', parent))).slug;
		} catch (error) {
			showToast(error instanceof Error ? error.message : t('新建失败'), true);
			return;
		}
		await enterNewPage(slug);
	}

	/** A new page from a template (templates/), under `parent` when given; opened, its title selected. */
	async function newFromTemplate(id: string, parent = ''): Promise<void> {
		if (!(await session.saveBeforeLeaving())) return;
		const slug = freeSlug(autoSlug(), slugs());
		try {
			const { title, body, tags } = await renderTemplate(id);
			await trackWrite(() => createArticle(slug, title, parent, { body, link: true, ...(tags?.length ? { tags } : {}) }));
		} catch (error) {
			showToast(error instanceof Error ? error.message : t('新建失败'), true);
			return;
		}
		await enterNewPage(slug);
	}


	/**
	 * 导入 Markdown: `.md` files, a zip (Notion's export, an Obsidian vault's) or a folder of them, made pages (under
	 * `parent` when given); the first of them opened, what could not be found told.
	 */
	async function importMarkdown(kind: 'files' | 'folder', parent = ''): Promise<void> {
		const files = await chooseMarkdown(kind);
		if (!files.length) return;
		if (!(await session.saveBeforeLeaving())) return;
		showToast(t('正在导入 {count} 个文件…', { count: files.length }));
		try {
			const done = await trackWrite(async () => importPages(await packForImport(files), parent));
			await articleList.load();
			const first = done.pages[0];
			if (first) {
				retainnote.showView('editor');
				await session.open(first.slug);
			}
			const said = t('导入了 {pages} 个页面、{files} 个文件', { pages: done.pages.length, files: done.files });
			showToast(done.missing.length ? `${said}；${t('有 {count} 处引用的文件没找到：{first}', { count: done.missing.length, first: done.missing[0] })}` : said, done.missing.length > 0);
		} catch (error) {
			showToast(error instanceof Error ? error.message : t('没能导入'), true);
		}
	}

	/**
	 * 剪藏网页: the address asked for, the article there read by the server (its main text as Markdown, pictures as
	 * links, formulas kept) and made a page (under `parent` when given), opened; how far it has come, and why it could
	 * not (a page made by its JavaScript, a site saying no), told.
	 */
	async function clipWeb(parent = ''): Promise<void> {
		const url = window.prompt(t('要剪藏的网页地址'), '')?.trim();
		if (!url) return;
		if (!(await session.saveBeforeLeaving())) return;
		const ongoing = 'clip-web';
		let host = url;
		try {
			host = new URL(/^https?:\/\//iu.test(url) ? url : `https://${url}`).hostname;
		} catch {}
		showToast(t('正在剪藏 {host}…', { host }), { ongoing });
		try {
			const clipped = await trackWrite(() => clipWebPage(url, parent));
			await articleList.load();
			retainnote.showView('editor');
			await session.open(clipped.slug);
			const said = t('已剪藏「{title}」（{count} 字）', { title: clipped.title, count: clipped.chars });
			showToast(clipped.truncated ? `${said}；${t('原文太长，只剪了前面一部分')}` : said);
		} catch (error) {
			showToast(t('没能剪藏：{why}', { why: error instanceof Error ? error.message : String(error) }), true);
		}
	}

	/** 从 Notion 导入: a page or database shared with the integration chosen, brought in as pages (under `parent` when given), the first opened. */
	function importNotion(parent = ''): void {
		openDialog('notion', {
			mode: 'import',
			pick: (found) => void bringFromNotion(found, parent),
		});
	}

	async function bringFromNotion(found: NotionFound, parent: string): Promise<void> {
		if (!(await session.saveBeforeLeaving())) return;
		showToast(t('正在从 Notion 导入「{title}」…', { title: found.title || t('无标题') }));
		try {
			const done = await trackWrite(() => importFromNotion(found.id, found.kind, parent));
			await articleList.load();
			retainnote.showView('editor');
			await session.open(done.slug);
			const said = t('从 Notion 导入了 {pages} 个页面、{files} 个文件', { pages: done.pages, files: done.files });
			showToast(done.missing.length ? `${said}；${t('有 {count} 个文件没能下载：{first}', { count: done.missing.length, first: done.missing[0] })}` : said, done.missing.length > 0);
		} catch (error) {
			showToast(error instanceof Error ? error.message : t('没能从 Notion 导入'), true);
		}
	}

	/**
	 * 发送到 Notion: the page sent into the Notion page it was sent to (or brought in from) before; the first time, under
	 * a page chosen there. Changed there since: asked first whether to write over it.
	 */
	async function sendNotion(slug: string): Promise<void> {
		await session.flush();
		let link: Awaited<ReturnType<typeof notionLink>>;
		try {
			link = await notionLink(slug);
		} catch (error) {
			showToast(error instanceof Error ? error.message : t('没能发送到 Notion'), true);
			return;
		}
		if (link) void send(slug, {});
		else openDialog('notion', { mode: 'send', pick: (found) => void send(slug, { parent: found.id }) });
	}

	async function send(slug: string, options: { parent?: string; force?: boolean }): Promise<void> {
		const ongoing = `notion-${slug}`;
		showToast(t('正在发送到 Notion…'), { ongoing });
		try {
			const { id } = await sendToNotion(slug, options);
			// A large file takes minutes to go up: how far it has come, asked once a second.
			let now = await notionSending(id);
			while (!now.done) {
				const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0);
				showToast(now.file ? t('正在发送到 Notion：上传 {file}（{sent} / {size} MB）', { file: now.file, sent: mb(now.sent), size: mb(now.size) }) : now.files ? t('正在发送到 Notion：已上传 {count} 个文件', { count: now.files }) : t('正在发送到 Notion…'), { ongoing });
				await new Promise((done) => window.setTimeout(done, 1000));
				now = await notionSending(id);
			}
			if (now.error) throw new RetainNoteApiError(now.error.message, 502, now.error.code);
			const sent = now.result!;
			const said = sent.created ? t('已发送到 Notion') : t('已更新 Notion 里的这一页');
			showToast(sent.skipped.length ? `${said}；${t('{count} 个文件没能发送：{first}', { count: sent.skipped.length, first: sent.skipped[0] })}` : said, {
				error: sent.skipped.length > 0,
				action: { label: t('在 Notion 中打开'), run: () => window.open(sent.url, '_blank', 'noopener') },
			});
		} catch (error) {
			if (error instanceof RetainNoteApiError && error.code === 'changed' && !options.force) {
				if (window.confirm(t('{message}。还是要发送吗？', { message: error.message }))) void send(slug, { ...options, force: true });
				return;
			}
			if (error instanceof RetainNoteApiError && error.code === 'parent' && !options.parent) {
				// The page it was sent to is gone from Notion: another chosen.
				openDialog('notion', { mode: 'send', pick: (found) => void send(slug, { parent: found.id }) });
				return;
			}
			showToast(error instanceof Error ? error.message : t('没能发送到 Notion'), true);
		}
	}

	/** 导出 Markdown: the page's .md (or a .zip with its files, and the pages under it when asked), downloaded. */
	async function exportPage(slug: string, children: boolean): Promise<void> {
		await session.flush();
		const link = document.createElement('a');
		link.href = `/api/retainnote/articles/${encodeURIComponent(slug)}/export${children ? '?children=1' : ''}`;
		link.download = '';
		document.body.append(link);
		link.click();
		link.remove();
		showToast(t('正在导出，放在「下载」文件夹里'));
	}

	/** 存为模板: the open page's body kept as a template (its pictures and files left out: they stay the page's). */
	async function keepAsTemplate(article: ArticleSummary): Promise<void> {
		const name = window.prompt(t('模板的名字'), article.untitled ? '' : article.title)?.trim();
		if (!name) return;
		await session.flush();
		try {
			await saveAsTemplate(article.slug, name);
			showToast(t('已存为模板「{name}」：⌘K 输入 > 新建，或在正文里 /模板', { name }));
		} catch (error) {
			showToast(error instanceof Error ? error.message : t('没能存为模板'), true);
		}
	}

	/** Opens a page just made, its title selected to be typed over; what is open saved first. */
	async function enterNewPage(slug: string): Promise<void> {
		if (!(await session.saveBeforeLeaving())) return;
		await openFromList(slug, true);
		if (session.slug === slug) properties.selectTitle();
	}

	/**
	 * 新建子页面 from `[[`: a page of this title under the open one, linked
	 * where the `[[` was; the author writes on where they were (as SiYuan's
	 * reference picker makes a document), and opens it from the toast.
	 */
	async function makeLinkedPage(title: string): Promise<{ title: string; href: string } | null> {
		const parent = session.slug;
		if (!parent) return null;
		const slug = freeSlug(autoSlug(), slugs());
		try {
			await trackWrite(() => createArticle(slug, title, parent));
		} catch (error) {
			showToast(error instanceof Error ? error.message : t('新建失败'), true);
			return null;
		}
		await articleList.load();
		showToast(t('已新建子页面「{title}」', { title }), { action: { label: t('打开'), run: () => void session.open(slug) } });
		return { title, href: articleAddress('blog', slug) };
	}

	/** 页面 (/page): a page under the open one, linked where the caret is (and gone into, by the editor). */
	/** A new page with `title` and `body` (a plan the AI made, 存成页面), at the top, gone into. */
	async function newWith(title: string, body: string): Promise<void> {
		const slug = freeSlug(autoSlug(), slugs());
		try {
			await trackWrite(() => createArticle(slug, title, '', { body }));
		} catch (error) {
			showToast(error instanceof Error ? error.message : t('新建失败'), true);
			return;
		}
		await enterNewPage(slug);
	}

	async function makePage(): Promise<{ slug: string; title: string; href: string } | null> {
		const parent = session.slug;
		if (!parent) return null;
		const slug = freeSlug(autoSlug(), slugs());
		try {
			await trackWrite(() => createArticle(slug, '', parent));
		} catch (error) {
			showToast(error instanceof Error ? error.message : t('新建失败'), true);
			return null;
		}
		return { slug, title: '无标题', href: articleAddress('blog', slug) }; // i18n-ignore: the link written into the article
	}

	/** 转成子页面: a page under the open article, made with a section of it. */
	const subPage = {
		plan: () => (session.slug ? freeSlug(autoSlug(), slugs()) : null),
		async make(slug: string, title: string, body: string, files: string[]): Promise<boolean> {
			const parent = session.slug;
			if (!parent) return false;
			try {
				await trackWrite(() => createArticle(slug, title, parent, { body, files }));
			} catch (error) {
				showToast(error instanceof Error ? error.message : t('没能转成子页面'), true);
				return false;
			}
			await articleList.load();
			showToast(t('已转成子页面「{title}」', { title }), { action: { label: t('打开'), run: () => void session.open(slug) } });
			return true;
		},
	};

	/** The moves asked for, one after the other: each reads where the pages are once the last is over (the list read again). */
	let moving: Promise<void> = Promise.resolve();

	/**
	 * Pages (in this order) under `parent`, or at the top with it empty; with
	 * `place`, just before or after that page, one after the other. On disk, the
	 * open one too (saved first): only its properties change, which it takes in
	 * quietly.
	 */
	function movePages(moved: string[], parent: string, place: PagePlace = {}): Promise<void> {
		const done = moving.then(() => movePagesNow(moved, parent, place));
		moving = done.catch(() => {});
		return done;
	}

	/**
	 * `undo`: a move taken back, each page to the one it was under (`from`), just where it was there. A move says where
	 * they went, with 撤销; put elsewhere among the same pages, nothing is said (it is seen).
	 */
	async function movePagesNow(moved: string[], parent: string, place: PagePlace, undo?: Map<string, string>): Promise<void> {
		// The pages they leave and the one they go under get a page block taken out or put in (as Notion has it): the open
		// one among them, saved first, is read again after, quietly, not reviewed as a change made by someone else.
		const was = new Map(moved.map((slug) => [slug, articleList.articles().find((article) => article.slug === slug)?.parent ?? '']));
		const to = (slug: string) => undo?.get(slug) ?? parent;
		const touched = new Set([...was.values(), ...moved.map(to)]);
		const open = session.slug ?? '';
		const changesOpen = Boolean(open) && touched.has(open);
		if ((moved.includes(open) || changesOpen) && !(await session.flush())) {
			showToast(t('这一页还没能保存，先没有移动'), true);
			return;
		}
		let previous: string | null = null;
		const done: string[] = [];
		const failed: string[] = [];
		const without = new Set<string>();
		await trackWrite(async () => {
			for (const slug of moved) {
				const here: PagePlace = previous ? { after: previous } : place;
				try {
					const made = await setArticleParent(slug, to(slug), undo ? { back: true } : here);
					for (const name of made.without ?? []) without.add(name);
					done.push(slug);
					// The next one after this, where it is (with no place given, each goes after those there).
					if (previous || place.before || place.after) previous = slug;
				} catch (error) {
					failed.push(error instanceof Error ? error.message : t('没能移动这个页面'));
				}
			}
			if (changesOpen && session.slug === open) await session.reload();
		});
		await articleList.load();
		// The databases shown that they left or went into: their rows, and their choices, read again.
		for (const page of touched) if (articleList.articles().some((article) => article.slug === page && article.type === 'database')) window.dispatchEvent(new CustomEvent('retainnote:database-rows', { detail: page }));
		const gone = done.filter((slug) => was.get(slug) !== to(slug));
		const why = [...new Set(failed)].join('；');
		const take = { label: t('撤销'), run: () => void takeBack(gone, was) };
		if (failed.length) showToast(gone.length ? t('移动了 {count} 个，其余没能移动：{error}', { count: gone.length, error: why }) : why, { error: true, ...(gone.length && !undo ? { action: take } : {}) });
		else if (undo) showToast(t('已放回原处'));
		else if (gone.length) {
			const title = articleList.articles().find((article) => article.slug === parent)?.title || t('无标题');
			const said = !parent ? t('已移到最上层') : gone.length > 1 ? t('已把 {count} 个页面移到《{title}》', { count: gone.length, title }) : t('已移到《{title}》', { title });
			showToast(without.size ? t('{said}。那里没有「{columns}」列，值还留在页面里', { said, columns: [...without].join('、') }) : said, { action: take });
		} else if (done.length > 1) showToast(t('已移动 {count} 个页面', { count: done.length }));
	}
	/** A move taken back, the last first (each page's block then where it was among the others'). */
	function takeBack(moved: string[], was: Map<string, string>): void {
		moving = moving.then(() => movePagesNow([...moved].reverse(), '', {}, was)).catch(() => {});
	}

	/**
	 * A page given another title from the list (double-clicked, F2: pages/tree/PageTree.tsx), the way a title typed in
	 * its header is: the page open, through its header, saved at once; another, only the title field is updated.
	 * This preserves unrelated YAML and works on pages without a publication date. Either way the server
	 * has the links to it whose words were its title follow (article-repository.mjs, #titleChanged), and its folder name
	 * (its address) is kept, as a title typed in the header keeps it.
	 */
	async function retitle(slug: string, title: string): Promise<void> {
		if (slug === session.slug) {
			if (properties.setTitle(title)) await session.flush();
			return;
		}
		try {
			const article = await getArticle(slug);
			const next = { ...article.properties, title };
			await trackWrite(() => saveArticle(slug, setFrontmatterField(article.source, 'title', title), article.revision));
			articleList.saved(slug, next);
		} catch (error) {
			showToast(error instanceof Error ? t('改名失败：{error}', { error: error.message }) : t('改名失败'), true);
		}
		await articleList.load();
		showPath();
	}

	/** The pages the open one is under, in the bar, with their icons and its own; 常用, at the top of the left column; how many there are. */
	function showPath(): void {
		const articles = articleList.articles();
		const bySlug = new Map(articles.map((article) => [article.slug, article]));
		const pages: Array<{ slug: string; title: string; icon?: string }> = [];
		const seen = new Set<string>();
		for (let at = session.slug ? bySlug.get(session.slug)?.parent : undefined; at && !seen.has(at) && bySlug.has(at); at = bySlug.get(at)?.parent) {
			seen.add(at);
			pages.unshift({ slug: at, title: bySlug.get(at)!.title, icon: bySlug.get(at)!.icon });
		}
		const starred = favoriteSlugs();
		const open = session.slug ? bySlug.get(session.slug) : undefined;
		shellState.set({
			pageIndex: bySlug,
			path: pages,
			icon: (session.slug && bySlug.get(session.slug)?.icon) || '',
			count: articles.length,
			favorite: Boolean(session.slug && starred.includes(session.slug)),
			slug: session.slug ?? '',
			favorites: starred.flatMap((slug) => {
				const page = bySlug.get(slug);
				return page ? [{ slug, title: page.title || slug, icon: page.icon }] : [];
			}),
		});
	}

	/** A tile of 常用 dragged: the page before another (at the end for none). */
	function moveStar(slug: string, before: string | null): void {
		moveFavorite(slug, before);
		showPath();
	}

	/** ☆: a page starred in 常用, or no longer; said so. */
	function starPage(slug: string | null): void {
		if (!slug) return;
		const starred = toggleFavorite(slug).includes(slug);
		showToast(starred ? t('已加入常用') : t('已移出常用'));
		showPath();
	}

	/**
	 * Published: saved, and, if its folder name is still one made up for a new
	 * page, given one read from its title, which is its address on the blog from
	 * now on (a published page is never renamed so, its address kept).
	 */
	async function publishAndName(): Promise<void> {
		if (!(await session.flush())) return;
		const slug = session.slug;
		const article = articleList.articles().find((entry) => entry.slug === slug);
		if (!slug || !article || article.draft !== false || article.untitled || !isAutoSlug(slug)) return;
		const wanted = readableSlug(article.title);
		if (!wanted || isAutoSlug(wanted)) return;
		const to = freeSlug(wanted, slugs());
		const renamed = await articleActions.renameTo(article, to);
		if (!renamed) return;
		const address = articleAddress(article.kind, to);
		showToast(renamed.relinked ? t('已发布，网址是 {address}，{count} 篇里指向它的链接已跟着改', { address, count: renamed.relinked }) : t('已发布，网址是 {address}', { address }));
	}

	/**
	 * After a search: the first block of the open article that holds `text`, in
	 * view and marked for a moment. The mark is laid over the block, since the
	 * editor redraws its own elements and would drop a class added to them.
	 */
	function showFound(text: string): void {
		const needle = text.toLocaleLowerCase('zh-CN');
		const blocks = editorScroll.querySelectorAll<HTMLElement>('.ProseMirror > *, .ProseMirror li, .ProseMirror td');
		// A picture's or a file's path (the 小程序 that gather the notes' things go back by it): the block showing it.
		const shownFile = () => {
			const path = text.replace(/^\.\//u, '');
			const element = [...editorScroll.querySelectorAll<HTMLElement>('.ProseMirror img[src], .ProseMirror [data-path], .ProseMirror a[href]')].find((candidate) => {
				const named = candidate.getAttribute('src') ?? candidate.dataset.path ?? candidate.getAttribute('href') ?? '';
				let decoded = named;
				try {
					decoded = decodeURIComponent(named);
				} catch {
					// Written as it is.
				}
				return decoded.split(/[?#]/u)[0].endsWith(`/${path}`) || decoded.replace(/^\.\//u, '') === path;
			});
			return element ? ([...blocks].reverse().find((candidate) => candidate.contains(element)) ?? element) : undefined;
		};
		const block = [...blocks].find((element) => element.textContent?.toLocaleLowerCase('zh-CN').includes(needle)) ?? shownFile();
		if (block) light(block);
	}

	/** `block` of the article in view, marked for a moment (laid over it: the editor redraws its own elements). */
	function light(block: HTMLElement): void {
		block.scrollIntoView({ block: 'center' });
		editorScroll.querySelector('.search-flash')?.remove();
		const box = block.getBoundingClientRect();
		const frame = editorScroll.getBoundingClientRect();
		const mark = document.createElement('div');
		mark.className = 'search-flash';
		mark.style.top = `${box.top - frame.top + editorScroll.scrollTop - 2}px`;
		mark.style.left = `${box.left - frame.left + editorScroll.scrollLeft - 6}px`;
		mark.style.width = `${box.width + 12}px`;
		mark.style.height = `${box.height + 4}px`;
		editorScroll.append(mark);
		window.setTimeout(() => mark.remove(), 1700);
	}

	/** Opens an article from somewhere else on the page, at the first paragraph holding `text`. */
	async function openAt(slug: string, text = ''): Promise<void> {
		retainnote.showView('editor');
		await session.open(slug);
		if (text && session.slug === slug) requestAnimationFrame(() => showFound(text));
	}

	/**
	 * A link to a heading (`/blog/<slug>/#<id>`, the blog's id: heading-anchors.mjs): the article opened there, the
	 * heading marked. Found by its words (the article as saved names it by its id), else by its place among the page's
	 * headings; a long article's may come in a moment after it opens.
	 */
	async function openHeading(slug: string, id: string): Promise<void> {
		retainnote.showView('editor');
		await session.open(slug);
		if (session.slug !== slug) return;
		const anchors = (await articleGlance(slug).catch(() => null))?.headings.filter((anchor) => anchor.top) ?? [];
		const which = anchors.findIndex((anchor) => anchor.id === id);
		// Not one of its headings (renamed since, or a formula's `#eq-…`): the article from its top, as before.
		if (which < 0) return;
		const wanted = anchors[which]!.text;
		for (let tries = 0; tries < 20 && session.slug === slug; tries += 1) {
			const headings = [...editorScroll.querySelectorAll<HTMLElement>('.ProseMirror > :is(h1, h2, h3, h4, h5, h6)')];
			const heading = headings.find((element) => element.textContent?.trim() === wanted) ?? (headings.length >= anchors.length ? headings[which] : undefined);
			if (heading) {
				light(heading);
				return;
			}
			await new Promise((done) => window.setTimeout(done, 100));
		}
	}

	/** The open article, as the list knows it, for the actions on a whole article. */
	function openSummary(): ArticleSummary | null {
		return articleList.articles().find((article) => article.slug === session.slug) ?? null;
	}

	/**
	 * 把网络图片存到本页 (SiYuan's): the pictures the open page links to on the web downloaded into its img/ and linked
	 * there, so the page keeps them when the site drops them; saved as any edit is.
	 */
	async function keepWebPictures(): Promise<void> {
		const slug = session.slug;
		const view = retainnote.editor.view();
		if (!slug || !view) return;
		const all = webPictures(view).length;
		if (!all) {
			showToast(t('这页没有网络图片'));
			return;
		}
		const ongoing = `web-pictures-${slug}`;
		showToast(t('正在下载网络图片（0 / {all}）…', { all }), { ongoing });
		const { saved, failed } = await saveWebPictures(view, async (url) => (await saveWebPicture(slug, url)).path, (done) => showToast(t('正在下载网络图片（{done} / {all}）…', { done, all }), { ongoing }));
		if (!failed.length) showToast(t('已把 {count} 张网络图片存到本页', { count: saved }));
		else showToast(t('已存到本页 {saved} 张，{failed} 张没下载到，还用网上的地址', { saved, failed: failed.length }), !saved);
	}

	/** 中英文之间加空格 (SiYuan's 优化排版): in what is selected, else all of the open page; saved as any edit is. */
	function spaceOut(): void {
		const view = retainnote.editor.view();
		if (!view) return;
		const count = spaceOutCjk(view);
		showToast(count ? t('加了 {count} 处空格（⌘Z 撤回）', { count }) : t('中英文之间都已经有空格了'));
	}

	function clip(text: string, said: string): void {
		navigator.clipboard.writeText(text).then(() => showToast(said), () => showToast(t('浏览器不允许写入剪贴板'), true));
	}

	/** 复制链接: the page's address here; pasted in a note, a link with its title (editor/smart-paste.ts). */
	function copyLink(article: ArticleSummary): void {
		const link = new URL('/retainnote', window.location.origin);
		link.searchParams.set('article', article.slug);
		// Pasted in a page it is a link to this one (editor/smart-paste.ts), which says where the page is on the blog.
		if (article.kind === 'wiki') link.searchParams.set('kind', article.kind);
		clip(link.href, t('已复制链接'));
	}

	/** What can be done to a page, for its menu in 常用, on its tab, in the bar's path. */
	function actionsOf(slug: string, rename?: () => void): PageActions | null {
		const article = articleList.articles().find((entry) => entry.slug === slug);
		return article ? pageActions(article, menuHost, { rename }) : null;
	}

	/** ⋯: what can be done to the page, as in Notion's page menu. */
	function showPageMenu(pageMenu: HTMLElement): void {
		const article = openSummary();
		if (!article) return;
		const address = articleAddress(article.kind, article.slug);
		const editorPanel = retainnote.shell.querySelector<HTMLElement>('.editor-panel')!;
		const view = retainnote.editor.view();
		// In groups, in the order of Notion's: starred; the page itself (its link, copied, moved, to the trash); how it
		// looks; the AI; in and out of the RetainNote; the plugins'; the blog's; its earlier versions; when it was last edited.
		const page = pageActions(article, menuHost);
		const publish = { label: properties.isDraft() ? t('发布到博客…') : t('撤回发布'), icon: Globe, action: () => void properties.togglePublished() };
		const blogLink = {
			label: t('复制博客链接'),
			icon: Link,
			action: () => {
				const link = new URL(address, import.meta.env.SITE ?? window.location.origin).href;
				clip(link, t('已复制 {link}', { link }));
			},
		};
		/** 复制页面内容: what is typed saved first, then the page's Markdown as it is now (its properties left out). */
		const copyContent = async () => {
			const saved = await session.flush();
			if (session.slug !== article.slug) return;
			if (!saved) return showToast(t('这页还没能保存，没有复制'), true);
			const text = parseRetainNoteDocument(session.current.source).body.raw.trim();
			if (!text) return showToast(t('这页还没有内容'));
			const copied = await writeAnswer(`${text}\n`);
			showToast(copied ? t('已复制页面内容') : t('浏览器不允许写入剪贴板'), !copied);
		};
		const plugins = (pluginCommands()?.list('page-menu') ?? []).map((command) => ({ label: command.label, icon: command.icon, action: () => runCommand(command, 'page-menu') }));
		const bringIn: MenuItem[] = [
			{ label: t('导入 Markdown 文件…'), icon: Upload, action: () => void importMarkdown('files', article.slug) },
			{ label: t('导入 Markdown 文件夹…'), icon: FolderUp, action: () => void importMarkdown('folder', article.slug) },
			{ label: t('从 Notion 导入…'), icon: Upload, action: () => importNotion(article.slug) },
			{ label: t('剪藏网页…'), icon: Newspaper, action: () => void clipWeb(article.slug) },
		];
		const takeOut: MenuItem[] = [
			{ label: t('导出 Markdown'), icon: Download, action: () => void exportPage(article.slug, false) },
			...(articleList.articles().some((entry) => entry.parent === article.slug) ? [{ label: t('导出 Markdown（连同子页面）'), icon: Download, action: () => void exportPage(article.slug, true) }] : []),
			...(article.type === 'database' ? [] : [{ label: t('发送到 Notion'), icon: Send, action: () => void sendNotion(article.slug) }]),
		];
		showContextMenu(
			menuGroups(
				[page.favorite],
				[page.link, { label: t('复制页面内容'), icon: ClipboardCopy, action: () => void copyContent() }, page.duplicate, page.move, page.remove],
				[
					{
						label: t('全宽'),
						icon: MoveHorizontal,
						on: () => properties.isWide(),
						action: () => {
							if (properties.setWide(!properties.isWide())) editorPanel.classList.toggle('is-wide', properties.isWide());
						},
					},
					{
						label: t('标题编号'),
						icon: ListOrdered,
						on: () => properties.isNumbered(),
						action: () => {
							if (properties.setNumbered(!properties.isNumbered())) showHeadingNumbers(view, properties.isNumbered());
						},
					},
					{ label: t('中英文之间加空格'), icon: Space, action: spaceOut },
					Boolean(view && webPictures(view).length) && { label: t('把网络图片存到本页'), icon: ImageDown, action: () => void keepWebPictures() },
				],
				[
					{ label: t('问这篇'), icon: MessageCircleQuestion, action: () => askNote(false) },
					retainnote.editor.hasSelection() && { label: t('问选中内容'), icon: TextQuote, action: () => askNote(true) },
				],
				[
					{ label: t('导入到这页下面'), icon: Upload, items: bringIn },
					{ label: t('导出'), icon: Download, items: takeOut },
					{ label: t('存为模板…'), icon: LayoutTemplate, action: () => void keepAsTemplate(article) },
					{ label: revealLabel(), icon: FolderSearch, action: () => void revealArticleFile(article.slug, '') },
				],
				// The plugins' (`ctx.commands`, `places: ['page-menu']`).
				plugins,
				[publish, blogLink],
				[{ label: t('历史版本…'), icon: History, action: () => openDialog('history', { slug: article.slug, host: { restore: (source) => void session.restoreVersion(source) } }) }],
				[page.edited],
			),
			pageMenu,
			{ search: true },
		);
	}

	return { copyLink, actionsOf, visited, keepWebPictures, spaceOut, importMarkdown, importNotion, clipWeb, openFromList, newPage, createChildInTree, newWith, newDatabase, newFromTemplate, enterNewPage, makeLinkedPage, makePage, subPage, movePages, retitle, showPath, starPage, moveStar, publishAndName, openAt, openHeading, showPageMenu };
}
