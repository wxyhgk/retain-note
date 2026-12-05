// 在旁边打开: another article (or the same one) in a column beside the article open, to read and compare. This first
// version only reads it; the column is a column of its own (its editor, its scroller, its outline, its ⌘F), so that it
// can be given a session (state/article-session.ts) to be written in later, as the article in the middle is.
import { parseRetainNoteDocument } from '@blog/document/index.ts';
import { t } from '@blog/i18n/index.mjs';
import { macrosFor } from '@blog/math/macros.mjs';
import { useMacros } from '@blog/math/render.ts';
import { keepFormulasFitted } from '@blog/math/browser/fit-formulas.ts';
import { Columns2, FileText } from 'lucide-react';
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
	/** The plugins told which article is being drawn (`retainnote/article-showing`). */
	showing(slug: string): void;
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
		const toMainButton = button('side-article-to-main', t('换成主编辑区（左边那篇放到这里）'), SWAP_ICON, () => void toMain());
		const closeButton = button('side-article-close', t('关闭旁边的页面'), CLOSE_ICON, () => close());
		bar.append(badge, name, toMainButton, closeButton);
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

		return { divider, pane, name, title, icon, root, scroller, editor, outline, find };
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
	}

	/** At a heading of the article shown (a link's `#…`), by the id the editor gave it. */
	function goTo(heading: string): void {
		const found = [...made().root.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')].find((element) => element.id === heading);
		found?.scrollIntoView({ block: 'start' });
	}

	/** The article `next` in the column (opened if it is not), at `heading` if given. */
	async function open(next: string, heading?: string): Promise<void> {
		const round = ++asked;
		const { pane, divider, scroller, editor } = made();
		// Put in the row (out of it while closed: the page as it is without it).
		if (!pane.isConnected) {
			columns.append(divider, pane);
			columns.classList.add('is-split');
			placeWidth();
		}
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
		const { pane, divider, root, editor, find } = column;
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
		if (theirs && theirs !== mine) await open(theirs);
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
