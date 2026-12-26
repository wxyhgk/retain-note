// 在旁边打开: another article (or the same one) in a column beside the article open, to read and compare. This first
// version only reads it; the column is a column of its own (its editor, its scroller, its outline, its ⌘F), so that it
// can be given a session (state/article-session.ts) to be written in later, as the article in the middle is.
import { parseRetainNoteDocument } from '@blog/document/index.ts';
import { t } from '@blog/i18n/index.mjs';
import { macrosFor } from '@blog/math/macros.mjs';
import { useMacros } from '@blog/math/render.ts';
import { keepFormulasFitted } from '@blog/math/browser/fit-formulas.ts';
import { Columns2, Expand, FileText, PanelRight, RectangleVertical } from '../icons/index.ts';
import { getArticle } from '../api/client';
import { showContextMenu } from '../common/context-menu';
import { watchDisk } from '../common/disk-events';
import { keep, kept } from '../common/kept';
import { showToast } from '../common/toast';
import { createFindBar } from '../editor/find-in-article';
import { createRetainNoteEditor, type RetainNoteEditor, type RetainNoteEditorHost } from '../editor/retainnote-editor';
import { createOutline } from '../pages/outline';
import { anchorScroll } from '../pages/scroll-anchor';
import { ARTICLE_TEXT_FILES } from '../state/article-session';
import type { ArticlePayload } from '../types';
import type { OwnEditorHost } from './editor-host';

/** What the column needs of the RetainNote round it (main.ts). */
export type SideArticleParts = {
	/** The row the article columns are in (.article-columns): the article open's, then this one. */
	columns: HTMLElement;
	/** The article open's panel (.editor-panel): where the keys were last, this column's or that one's. */
	mainPanel: HTMLElement;
	/** An editor's host for the article `slugOf()` names (wiring/editor-host.ts). */
	hostFor(slugOf: () => string | null, own: OwnEditorHost): RetainNoteEditorHost;
	/** The article open in the middle (its folder name), and as it is drawn (its macros, its blocks' saved views). */
	mainSlug(): string | null;
	mainShown(): ArticlePayload | null;
	/** The article opened in the middle, in place of the one there. */
	openMain(slug: string): Promise<void>;
	/** As openMain, in a tab of its own; whether it is shown. */
	openInNewTab(slug: string): Promise<boolean>;
	/** The plugins told which article is being drawn (`retainnote/article-showing`). */
	showing(slug: string): void;
	/** The pages right under this one's page (its parent's children, in tree order): the default list the column's ^v steps through. */
	siblingsOf?(slug: string): string[];
	/** 查找替换 in all the pages, with these words. */
	findEverywhere(words: string): void;
	/** The column opened, another article shown in it, or closed: the page's picture taken again (page-snapshot.ts). */
	changed(): void;
};

/** How wide the column is, of the row (both articles), kept in this browser; its narrowest and the article open's. */
const KEPT = 'retainnote.side-article';
const NARROWEST = 300;
const MAIN_NARROWEST = 320;

/** Lucide's arrow-left-right and x, as the editor's own buttons draw theirs. */
const svg = (paths: string) =>
	`<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const SWAP_ICON = svg('<path d="M8 3 4 7l4 4"/><path d="M4 7h16"/><path d="m16 21 4-4-4-4"/><path d="M20 17H4"/>');
const CLOSE_ICON = svg('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>');
const CHEVRONS_RIGHT_ICON = svg('<path d="m6 17 5-5-5-5"/><path d="m13 17 5-5-5-5"/>');
const EXPAND_ICON = svg('<path d="M15 3h6v6"/><path d="m21 3-7 7"/><path d="m3 21 7-7"/><path d="M9 21H3v-6"/>');
const PANEL_RIGHT_ICON = svg('<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/>');
const CENTER_ICON = svg('<rect width="14" height="20" x="5" y="2" rx="2"/>');
const CHEV_UP_ICON = svg('<path d="m18 15-6-6-6 6"/>');
const CHEV_DOWN_ICON = svg('<path d="m6 9 6 6 6-6"/>');
const CHECK_ICON = svg('<path d="M20 6 9 17l-5-5"/>');
const NEW_WINDOW_ICON = svg('<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>');

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
	const made = document.createElement(tag);
	made.className = className;
	if (text !== undefined) made.textContent = text;
	return made;
}

/**
 * The column beside the article open (在旁边打开, from a page's menu in the tree, a link's, ⌘K's ⌘↵): an article drawn as
 * the middle draws it, its own formulas' macros, pictures' sizes and plugins' blocks; scrolled, gone through by its
 * outline, found in (⌘F, the keys last there); read only. The address says which (`?beside=`). Changed on disk (saved in
 * the middle, written by an AI), shown as it is now, where it was read.
 */
export function createSideArticle(parts: SideArticleParts) {
	const { columns, mainPanel } = parts;
	/** The article shown (its folder name and as read), and its body as shown, to tell a change on disk from none. */
	let slug: string | null = null;
	let article: ArticlePayload | null = null;
	let shownBody: string | null = null;
	/** Which time an article was asked for: one asked for after it takes over. */
	let asked = 0;
	/** The article being drawn now, in this column's editor (the plugins' `shown()` meanwhile). */
	let drawingNow: ArticlePayload | null = null;
	/** How the column is shown: beside the article (side) or centred over it (center). */
	let peekMode: 'side' | 'center' = 'side';
	/** The list the column was opened from (a search's results, the pages under it), for its ^v; set in `open`. */
	let sourceList: string[] = [];
	/** Whether the mode menu is showing (the bar's hover-only buttons stay shown while it is). */
	let menuOpen = false;

	/** Where the keys were last: this column, or the article open (⌘F finds in that one). */
	let lastHere = false;
	/** Its share of the row's width (0–1), kept in this browser. */
	let share = kept<number>(KEPT, 0.5, (value) => typeof value === 'number' && value > 0.1 && value < 0.9);
	function placeWidth(): void {
		if (column) column.pane.style.flexBasis = `${(share * 100).toFixed(2)}%`;
	}
	/** The share for the column's left edge at `x`, the narrowest each column may be kept. */
	function shareAt(x: number): number {
		const box = columns.getBoundingClientRect();
		if (!box.width) return share;
		const most = Math.max(0.1, 1 - MAIN_NARROWEST / box.width);
		const least = Math.min(most, NARROWEST / box.width);
		return Math.min(most, Math.max(least, (box.right - x) / box.width));
	}
	/**
	 * What this column's editor draws is drawn as its article's: the plugins' blocks are told it is the one shown (their
	 * files, their saved views), and the article open again after.
	 */
	function drawing<T>(draw: () => T): T {
		if (!article || drawingNow) return draw();
		const main = parts.mainShown();
		const other = main?.slug !== article.slug;
		drawingNow = article;
		if (other) parts.showing(article.slug);
		try {
			return draw();
		} finally {
			drawingNow = null;
			if (other && main) parts.showing(main.slug);
		}
	}

	/** The column, made the first time an article is put in it (till then the page is as it was without it). */
	let column: ReturnType<typeof make> | null = null;
	const made = () => (column ??= make());


	/** The peek's mode switched: `side` beside the article open, `center` centred over it (the shade behind it). */
	function setMode(next: 'side' | 'center'): void {
		peekMode = next;
		const c = made();
		c.pane.classList.toggle('is-center', next === 'center');
		c.backdrop.hidden = next !== 'center';
		updateModeUI();
	}

	/** The mode button's drawing and the menu's checks, as the mode is now. */
	function updateModeUI(): void {
		const c = made();
		const center = peekMode === 'center';
		c.modeButton.innerHTML = center ? CENTER_ICON : PANEL_RIGHT_ICON;
		c.closeButton.innerHTML = center ? CLOSE_ICON : CHEVRONS_RIGHT_ICON;
		const label = center ? t('关闭 (Esc)') : t('关闭旁边的页面 (Esc)');
		c.closeButton.title = label;
		c.closeButton.setAttribute('aria-label', label);
		for (const item of c.modeMenu.querySelectorAll<HTMLElement>('[data-mode]')) {
			item.setAttribute('aria-checked', String(item.dataset.mode === peekMode));
		}
	}

	/** ^v at the ends of the list it was opened from, and the group shown only while there is such a list with this page in it. */
	function updateNav(): void {
		const c = made();
		const at = sourceList.indexOf(slug ?? '');
		const show = sourceList.length > 0 && at >= 0;
		c.navGroup.hidden = !show;
		c.prevButton.disabled = !show || at <= 0;
		c.nextButton.disabled = !show || at < 0 || at >= sourceList.length - 1;
	}

	/** One step in the list it was opened from (the previous or next page, as Notion's peek ^v). */
	function step(dir: -1 | 1): void {
		const at = sourceList.indexOf(slug ?? '');
		const next = sourceList[at + dir];
		if (next) void open(next, undefined, sourceList);
	}

	/** Opened in the full page: this article in the middle (written in), the column closed. */
	async function expand(): Promise<void> {
		const mine = slug;
		if (!mine) return;
		await parts.openMain(mine);
		if (parts.mainSlug() === mine) close();
	}

	/** Opened in the middle in a tab of its own (the page there stays in its tab), the column closed. */
	async function openTab(): Promise<void> {
		const mine = slug;
		if (mine && (await parts.openInNewTab(mine))) close();
	}

	function closeModeMenu(): void {
		if (!menuOpen) return;
		menuOpen = false;
		const c = made();
		c.modeMenu.hidden = true;
		c.bar.classList.remove('is-menu-open');
	}

	function toggleModeMenu(): void {
		if (menuOpen) return closeModeMenu();
		menuOpen = true;
		const c = made();
		updateModeUI();
		c.modeMenu.hidden = false;
		c.bar.classList.add('is-menu-open');
		c.modeMenu.querySelector<HTMLElement>('[data-mode]')?.focus();
	}

	function make() {
		const divider = element('div', 'side-article-divider');
		divider.setAttribute('role', 'separator');
		divider.setAttribute('aria-orientation', 'vertical');
		divider.setAttribute('aria-label', t('调整两栏宽度'));
		divider.title = t('拖动调整宽度，双击两栏一样宽');
		divider.tabIndex = 0;
		const pane = element('section', 'side-article');
		pane.setAttribute('aria-label', t('旁边的页面'));
		const bar = element('header', 'side-article-bar');
		const badge = element('span', 'side-article-badge', t('只读'));
		const name = element('span', 'side-article-name');
		const button = (className: string, title: string, icon: string, run: () => void) => {
			const added = element('button', className);
			added.type = 'button';
			added.title = title;
			added.setAttribute('aria-label', title);
			added.innerHTML = icon;
			added.addEventListener('click', run);
			return added;
		};
		// The peek's top-left group, as Notion's side peek has it: » closes (side only), the diagonal expands to
		// the full page; then, shown only while the pointer is in the bar, the mode switch and ^v through the
		// list it was opened from. The swap and the 只读 badge stay at the right, ours as before.
		const closeButton = button('side-article-close', t('关闭旁边的页面 (Esc)'), CHEVRONS_RIGHT_ICON, () => close());
		const expandButton = button('side-article-expand', t('在全页打开 (⌘↩)'), EXPAND_ICON, () => void expand());
		const sep = () => {
			const line = element('span', 'side-article-sep');
			line.setAttribute('aria-hidden', 'true');
			return line;
		};
		const modeButton = button('side-article-mode', t('切换打开方式'), PANEL_RIGHT_ICON, () => toggleModeMenu());
		const modeGroup = element('span', 'peek-hover-group');
		modeGroup.append(sep(), modeButton);
		const prevButton = button('side-article-prev', t('上一项 (⌥K)'), CHEV_UP_ICON, () => step(-1));
		const nextButton = button('side-article-next', t('下一项 (⌥J)'), CHEV_DOWN_ICON, () => step(1));
		const navGroup = element('span', 'peek-hover-group');
		navGroup.append(sep(), prevButton, nextButton);
		navGroup.hidden = true;
		const toMainButton = button('side-article-to-main', t('换成主编辑区（左边那篇放到这里）'), SWAP_ICON, () => void toMain());
		bar.append(closeButton, expandButton, modeGroup, navGroup, name, badge, toMainButton);
		// The mode menu: side / center / full page / a new window.
		const modeMenu = element('div', 'side-peek-mode-menu');
		modeMenu.setAttribute('role', 'menu');
		modeMenu.setAttribute('aria-label', t('切换打开方式'));
		modeMenu.hidden = true;
		const menuItem = (label: string, icon: string, run: () => void, choice?: 'side' | 'center') => {
			const item = element('button', 'side-peek-mode-item');
			item.type = 'button';
			item.setAttribute('role', choice ? 'menuitemradio' : 'menuitem');
			if (choice) item.dataset.mode = choice;
			item.innerHTML = `${icon}<span>${label}</span><span class="side-peek-mode-check">${CHECK_ICON}</span>`;
			item.addEventListener('click', () => {
				closeModeMenu();
				run();
			});
			return item;
		};
		modeMenu.append(
			menuItem(t('侧边预览'), PANEL_RIGHT_ICON, () => setMode('side'), 'side'),
			menuItem(t('居中预览'), CENTER_ICON, () => setMode('center'), 'center'),
			element('div', 'side-peek-mode-separator'),
			menuItem(t('整页打开 (⌘↩)'), EXPAND_ICON, () => void expand()),
			menuItem(t('在新标签页打开'), NEW_WINDOW_ICON, () => void openTab()),
		);
		bar.append(modeMenu);
		document.addEventListener('pointerdown', (event) => {
			if (menuOpen && !bar.contains(event.target as Node)) closeModeMenu();
		});
		// Centre mode's shade: a click on it closes, as the database peek's does.
		const backdrop = element('button', 'side-article-backdrop');
		backdrop.type = 'button';
		backdrop.setAttribute('aria-label', t('关闭'));
		backdrop.hidden = true;
		backdrop.addEventListener('click', () => close());
		// The editor's scroller (.editor-scroll: what the editor scrolls, as the middle's), the title over the text.
		const scroller = element('div', 'editor-scroll side-article-scroll');
		const head = element('header', 'side-article-head');
		const icon = element('span', 'side-article-icon');
		const title = element('h1', 'side-article-title');
		head.append(icon, title);
		const root = element('div', 'crepe-host math-editor block-editor side-article-editor');
		root.setAttribute('aria-label', t('旁边的页面（只读）'));
		scroller.append(head, root);
		// Its outline, as the middle's (pages/outline.ts): its headings gone to, a book's too.
		const rail = element('nav', 'outline-rail side-article-outline');
		rail.setAttribute('aria-label', t('页面目录'));
		rail.hidden = true;
		const pop = element('div', 'outline-pop');
		pop.append(element('div', 'outline-list'));
		const marks = element('div', 'outline-marks');
		marks.setAttribute('aria-hidden', 'true');
		rail.append(pop, marks);
		pane.append(bar, scroller, rail);

		const needsMain = () => showToast(t('换成主编辑区再用'));
		const own: OwnEditorHost = {
			subPage: { plan: () => null, make: async () => false },
			editFile: needsMain,
			openFile: needsMain,
			fileMenu: () => {},
			changed: () => {},
			// A link to another page, clicked: that page here (the article open stays as it is).
			openArticle: (next, heading) => void open(next, heading),
			makePage: async () => null,
			enterPage: () => {},
			askAI: needsMain,
			writeWithAI: () => {},
			ocrPdf: needsMain,
			recognize: needsMain,
			reviewing: () => {},
			shown: () => {
				outline.draw();
				find.refresh();
			},
			linkMenu: (next, heading, at) =>
				showContextMenu(
					[
						{ label: t('在这一栏打开'), icon: Columns2, action: () => void open(next, heading || undefined) },
						{ label: t('在主编辑区打开'), icon: FileText, action: () => void parts.openMain(next) },
					],
					at,
				),
			pictureSizes: () => article?.pictures,
			drawing,
		};
		const editor: RetainNoteEditor = createRetainNoteEditor(root, parts.hostFor(() => slug, own), { readonly: true });
		const outline = createOutline(
			scroller,
			rail,
			{ headings: () => editor.bookHeadings(), start: () => editor.bookStart(), reveal: (at) => editor.revealBook(at) },
			{ view: () => editor.view(), readOnly: true },
		);
		const find = createFindBar({ panel: pane, scroller, view: () => editor.view(), findEverywhere: (words) => parts.findEverywhere(words), readOnly: true });
		// As the middle's: display formulas fitted to the column, the text kept still as what is above it is drawn.
		keepFormulasFitted(scroller);
		anchorScroll(scroller);
		// The peek's keys, while the keys are in this column: Esc closes (the mode menu first), ⌘↩ opens it in
		// the full page, ⌥K/⌥J step through the list it was opened from.
		pane.addEventListener('keydown', (event) => {
			if (event.key === 'Escape') {
				if (menuOpen) {
					closeModeMenu();
					event.preventDefault();
				} else if (!find.isOpen()) close();
				return;
			}
			if (event.altKey && !event.metaKey && !event.ctrlKey) {
				const key = event.key.toLowerCase();
				if (key === 'k') {
					event.preventDefault();
					step(-1);
				} else if (key === 'j') {
					event.preventDefault();
					step(1);
				}
				return;
			}
			if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
				event.preventDefault();
				void expand();
			}
		});

		for (const [where, here] of [[pane, true], [mainPanel, false]] as const) {
			where.addEventListener('pointerdown', () => (lastHere = here), true);
			where.addEventListener('focusin', () => (lastHere = here));
		}

		// Dragged: only the column's own width changes (not a property every element inherits), once a frame.
		divider.addEventListener('pointerdown', (event) => {
			if (event.button !== 0) return;
			event.preventDefault();
			divider.setPointerCapture(event.pointerId);
			columns.classList.add('is-resizing');
			let frame = 0;
			let x = event.clientX;
			const move = (moved: PointerEvent) => {
				x = moved.clientX;
				frame ||= requestAnimationFrame(() => {
					frame = 0;
					share = shareAt(x);
					placeWidth();
				});
			};
			const done = () => {
				cancelAnimationFrame(frame);
				share = shareAt(x);
				placeWidth();
				columns.classList.remove('is-resizing');
				divider.removeEventListener('pointermove', move);
				keep(KEPT, share);
			};
			divider.addEventListener('pointermove', move);
			divider.addEventListener('pointerup', done, { once: true });
			divider.addEventListener('pointercancel', done, { once: true });
		});
		divider.addEventListener('dblclick', () => {
			share = 0.5;
			placeWidth();
			keep(KEPT, share);
		});
		divider.addEventListener('keydown', (event) => {
			if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
			event.preventDefault();
			const box = columns.getBoundingClientRect();
			share = shareAt(box.right - (share + (event.key === 'ArrowLeft' ? 0.03 : -0.03)) * box.width);
			placeWidth();
			keep(KEPT, share);
		});

		return { divider, pane, bar, backdrop, name, title, icon, root, scroller, editor, outline, find, closeButton, expandButton, modeButton, prevButton, nextButton, navGroup, modeMenu };
	}

	/** The address says which article is beside (`?beside=`), to be there again when the page is loaded again. */
	function address(next: string | null): void {
		const url = new URL(window.location.href);
		if (next) url.searchParams.set('beside', next);
		else url.searchParams.delete('beside');
		history.replaceState(history.state, '', url);
	}

	/** The article's title, icon and what its formulas and pictures are drawn with, before its text is drawn. */
	function use(payload: ArticlePayload): void {
		const { root, name, title, icon } = made();
		article = payload;
		slug = payload.slug;
		root.dataset.articleSlug = payload.slug;
		useMacros(macrosFor(payload.macros), root);
		const words = payload.properties.title || t('无标题');
		name.textContent = words;
		name.title = words;
		title.textContent = words;
		icon.textContent = payload.properties.icon ?? '';
		icon.hidden = !payload.properties.icon;
		updateNav();
	}

	/** At a heading of the article shown (a link's `#…`), by the id the editor gave it. */
	function goTo(heading: string): void {
		const found = [...made().root.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')].find((element) => element.id === heading);
		found?.scrollIntoView({ block: 'start' });
	}

	/** The article `next` in the column (opened if it is not), at `heading` if given. */
	async function open(next: string, heading?: string, list?: string[]): Promise<void> {
		const round = ++asked;
		const { pane, divider, backdrop, scroller, editor } = made();
		// Put in the row (out of it while closed: the page as it is without it).
		if (!pane.isConnected) {
			columns.append(backdrop, divider, pane);
			columns.classList.add('is-split');
			placeWidth();
		}
		backdrop.hidden = peekMode !== 'center';
		lastHere = true;
		let payload: ArticlePayload;
		try {
			payload = await getArticle(next);
		} catch (error) {
			if (round !== asked) return;
			showToast(t('没能打开这一页：{error}', { error: error instanceof Error ? error.message : String(error) }), true);
			if (!article) close();
			return;
		}
		if (round !== asked) return;
		// The list ^v steps through: the one it was opened from, or the pages right under its page.
		sourceList = list?.length ? [...new Set(list)] : (parts.siblingsOf?.(next) ?? [next]);
		use(payload);
		address(payload.slug);
		const body = parseRetainNoteDocument(payload.source).body.raw;
		shownBody = body;
		scroller.scrollTop = 0;
		await editor.mount(body);
		if (round !== asked) return;
		if (heading) goTo(heading);
		parts.changed();
	}

	/** Changed on disk: shown as it is now, where it was (a book's window too); nothing, if its text is as shown. */
	let reloading = 0;
	async function reload(): Promise<void> {
		const round = asked;
		const shown = slug;
		if (!shown) return;
		let payload: ArticlePayload;
		try {
			payload = await getArticle(shown);
		} catch {
			return;
		}
		if (round !== asked || slug !== shown) return;
		const body = parseRetainNoteDocument(payload.source).body.raw;
		const before = article;
		const { editor } = made();
		use(payload);
		const same = body === shownBody && JSON.stringify(before?.macros ?? {}) === JSON.stringify(payload.macros ?? {}) && JSON.stringify(before?.pictures ?? {}) === JSON.stringify(payload.pictures ?? {});
		if (same) return;
		shownBody = body;
		// Not an edit (nothing to undo in a column only read): put in where it differs, the place read kept. (Its macros
		// changed alone: the formulas drawn from now on draw with them; those drawn stay as they are till it is opened again.)
		await editor.apply(body, { undoable: false });
	}
	function refreshFromDisk() {
		if (!slug) return;
		// Once the changes stop a moment (the article in the middle saved as it is typed in, an AI writing).
		window.clearTimeout(reloading);
		reloading = window.setTimeout(() => void reload(), 300);
	}
	watchDisk((changes) => {
		const change = changes.find((entry) => entry.slug === slug);
		if (change?.paths.some((path) => ARTICLE_TEXT_FILES.includes(path))) refreshFromDisk();
	}, refreshFromDisk);

	/** The column closed: the article open alone again, the address without it. */
	function close(): void {
		if (!column) return;
		sourceList = [];
		setMode('side');
		const { pane, divider, backdrop, root, editor, find } = column;
		backdrop.hidden = true;
		closeModeMenu();
		asked += 1;
		if (find.isOpen()) find.close();
		pane.remove();
		divider.remove();
		columns.classList.remove('is-split');
		slug = null;
		article = null;
		shownBody = null;
		delete root.dataset.articleSlug;
		lastHere = false;
		address(null);
		// What it held let go (a book's window and all).
		void editor.mount('');
		parts.changed();
	}

	/**
	 * 换成主编辑区: this article opened in the middle, to be written in; the one that was there comes here, to go on being
	 * read beside it (both stay in sight; × closes this one).
	 */
	async function toMain(): Promise<void> {
		const mine = slug;
		const theirs = parts.mainSlug();
		if (!mine) return;
		await parts.openMain(mine);
		if (parts.mainSlug() !== mine) return;
		if (theirs && theirs !== mine) await open(theirs, undefined, sourceList);
	}

	return {
		open,
		close,
		toMain,
		/** The article shown here; null when the column is closed. */
		slug: () => slug,
		/** The article being drawn in this column now (the plugins' `shown()` meanwhile); null otherwise. */
		drawing: () => drawingNow,
		/** The article shown where `at` is, when it is in this column. */
		slugAt: (at: Element) => (column?.root.contains(at) ? slug : null),
		/** Whether ⌘F is this column's: it is open, and the keys (a click) were last here. */
		wantsFind: () => Boolean(column?.pane.isConnected) && (lastHere || Boolean(column?.pane.contains(document.activeElement))),
		find: () => column?.find.open(),
	};
}
