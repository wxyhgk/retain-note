import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { retainnoteRoot } from '../common/page-errors';
import type { EditorView } from '@milkdown/prose/view';

import { t } from '@blog/i18n/index.mjs';
import { revealPos } from '@blog/editor-kit/blocks/heading-fold.ts';
import { moveSection, planOutlineDrop, type OutlineEntry } from '@blog/editor-kit/blocks/heading-sections.ts';
import { showContextMenu } from '../common/context-menu';
import { IndentDecrease, IndentIncrease } from '@blog/icons/index.ts';
import { OutlineTree, type OutlineMove } from './OutlineTree.tsx';

/**
 * The outline at the editor's right edge, as the blog has it: a mark per
 * heading, the current one darker, and their titles on hover, each taking
 * the editor to its heading. It follows the article as it is edited.
 *
 * A heading dragged in it takes its section with it, and goes a level higher or lower (OutlineTree.tsx,
 * heading-sections.ts); its menu makes it a level higher or lower where it is. One undo puts it back.
 *
 * A book's (a window of it in the editor, book-window.ts): all its headings, not the window's; one outside the window
 * taken to by the window opened there first (`book.reveal`).
 */
export type OutlineBook = {
	/** The book's headings, all of them; null for an article held whole. */
	headings(): Array<{ level: number; text: string; at: number }> | null;
	/** Where its window starts (characters before it). */
	start(): number | null;
	/** Its window opened at `at`. */
	reveal(at: number): Promise<void>;
};

type OutlineHeading = OutlineEntry & { element: HTMLElement; nested: boolean };

/** `edit.readOnly`: the article is only read (beside the one open): its headings gone to, not moved nor changed. */
export function createOutline(scroller: HTMLElement, rail: HTMLElement, book?: OutlineBook, edit?: { view(): EditorView | null; readOnly?: boolean }) {
	const list = rail.querySelector<HTMLElement>('.outline-list')!;
	const root = retainnoteRoot(list, '.outline-list');
	const marks = rail.querySelector<HTMLElement>('.outline-marks')!;
	let headings: HTMLElement[] = [];
	let timer = 0;
	/** What the outline lists now (each heading's level and text): drawn again only when that changes. */
	let drawn = '';

	/** The heading the reader is in: the last one above the top of the view (found by halving: a book has hundreds). */
	function current(): HTMLElement | undefined {
		const limit = scroller.getBoundingClientRect().top + 88;
		let low = 0;
		let high = headings.length;
		while (low < high) {
			const middle = (low + high) >> 1;
			if (headings[middle]!.getBoundingClientRect().top <= limit) low = middle + 1;
			else high = middle;
		}
		return headings[low - 1] ?? headings[0];
	}

	/**
	 * Takes the editor to `heading`: smoothly, in an article drawn whole. A long one draws its formulas as they come
	 * near the screen (near-screen.ts), and one just opened is still drawing those far from it, which changes the
	 * heights round the heading, so a smooth scroll's end, worked out at the start, is off: there it goes at once,
	 * then again, as long as what is drawn round it moves it.
	 */
	function reach(heading: HTMLElement): void {
		if (!heading.closest('.is-long') && !heading.parentElement?.querySelector('.is-waiting')) {
			heading.scrollIntoView({ block: 'start', behavior: 'smooth' });
			return;
		}
		let tries = 0;
		const go = () => {
			heading.scrollIntoView({ block: 'start' });
			const top = heading.getBoundingClientRect().top;
			requestAnimationFrame(() => {
				if (Math.abs(heading.getBoundingClientRect().top - top) > 1 && ++tries < 10) go();
			});
		};
		go();
	}

	/** Opens folded headings and toggle containers around a target before scrolling to it. */
	function reveal(heading: HTMLElement): void {
		const view = edit?.view();
		if (view) {
			const pos = view.posAtDOM(heading, 0) - 1;
			if (pos >= 0) revealPos(view, pos);
			const toggles: HTMLElement[] = [];
			for (let parent = heading.parentElement; parent; parent = parent.parentElement) {
				if (parent.classList.contains('toggle-block')) toggles.push(parent);
			}
			for (const toggle of toggles.reverse()) {
				const arrow = toggle.querySelector<HTMLButtonElement>(':scope > .toggle-head > .toggle-arrow');
				if (arrow?.getAttribute('aria-expanded') === 'false') arrow.click();
			}
		}
		requestAnimationFrame(() => reach(heading));
	}

	/** A book's headings, all of them (null: an article's, those in the editor), and how many are before its window. */
	let all: Array<{ level: number; text: string; at: number }> | null = null;
	let before = 0;

	function mark(): void {
		const here = current();
		const index = here ? headings.indexOf(here) + (all ? before : 0) : -1;
		[...list.querySelectorAll('a.outline-item')].forEach((item, at) => item.toggleAttribute('aria-current', at === index));
		[...marks.children].forEach((line, at) => line.toggleAttribute('data-current', at === index));
	}

	/** Headings in the editor document, including those inside toggles and columns. */
	function entries(view: EditorView): OutlineHeading[] {
		const found: OutlineHeading[] = [];
		view.state.doc.descendants((node, pos) => {
			if (node.type.name !== 'heading' || !node.textContent.trim()) return;
			const element = view.nodeDOM(pos);
			if (!(element instanceof HTMLElement)) return;
			found.push({ pos, level: Number(node.attrs.level) || 1, element, nested: view.state.doc.resolve(pos).depth > 0 });
		});
		return found;
	}

	function listedHeadings(): HTMLElement[] {
		const view = edit?.view();
		if (view) return entries(view).map((heading) => heading.element);
		return [...scroller.querySelectorAll<HTMLElement>('.ProseMirror > h1, .ProseMirror > h2, .ProseMirror > h3')].filter((heading) => heading.textContent?.trim());
	}

	function draw(): void {
		const view = edit?.view();
		const documentHeadings = view ? entries(view) : [];
		const found = view ? documentHeadings.map((heading) => heading.element) : listedHeadings();
		headings = found;
		all = book?.headings() ?? null;
		const start = book?.start() ?? 0;
		before = all ? all.filter((heading) => heading.at < start).length : 0;
		const listed = all ?? found.map((heading) => ({ level: Number(heading.tagName[1]), text: heading.textContent!.trim(), at: -1 }));
		// The body's highest heading is the outline's first level.
		const top = Math.min(...listed.map((heading) => heading.level));
		// Shown for its 书签 too (reading/bookmark-list.ts), headings or not.
		rail.hidden = listed.length < 2 && !rail.hasAttribute('data-bookmarks');
		// The same headings (a word typed in a paragraph, another part of a long article come in): only which is current.
		const listing = JSON.stringify(listed.map((heading) => [heading.level, heading.text]));
		if (listing === drawn) {
			mark();
			return;
		}
		drawn = listing;
		const items = listed.map((heading) => ({ level: heading.level, text: heading.text, child: heading.level > top }));
		flushSync(() =>
			root.render(
				createElement(OutlineTree, {
					items,
					// A book's is a window of it in the editor: its headings are not moved from here.
					movable: !all && Boolean(view) && !edit?.readOnly && !documentHeadings.some((heading) => heading.nested),
					go: (index: number) => void go(index),
					canMove: (move: OutlineMove) => planned(move) !== null,
					move: (move: OutlineMove) => moved(move),
					menu: (index: number, at: { x: number; y: number }) => menu(index, at),
					dragging: (on: boolean) => rail.classList.toggle('is-dragging', on),
				}),
			),
		);
		marks.replaceChildren(...listed.map((heading) => {
			const line = document.createElement('i');
			line.classList.toggle('child', heading.level > top);
			return line;
		}));
		mark();
	}

	/** Where a heading dragged so goes, and at what level; null for nowhere it can. */
	function planned(move: OutlineMove): { view: EditorView; pos: number; before: number; level: number } | null {
		const view = edit?.view();
		const found = view ? entries(view) : null;
		if (!view || !found?.[move.dragged] || found.some((heading) => heading.nested)) return null;
		const plan = planOutlineDrop(view.state.doc, found, move.dragged, move.parent, move.childIndex);
		return plan ? { view, pos: found[move.dragged]!.pos, ...plan } : null;
	}

	/** When a heading was last dropped: the focus the tree gives its line just after goes back to the article. */
	let backToArticle = 0;
	list.addEventListener('focusin', () => {
		if (performance.now() - backToArticle > 1000) return;
		backToArticle = 0;
		requestAnimationFrame(() => edit?.view()?.focus());
	});

	/** A heading dropped: its section moved, at its new level (one step, one undo). */
	function moved(move: OutlineMove): void {
		const plan = planned(move);
		const tr = plan ? moveSection(plan.view.state, plan.pos, plan.before, plan.level) : null;
		if (!plan || !tr) return;
		plan.view.dispatch(tr);
		// Back in the article, to undo with ⌘Z or go on writing; the tree focuses the line dropped a moment later: taken back.
		backToArticle = performance.now();
		requestAnimationFrame(() => plan.view.focus());
	}

	/** A heading's menu: a level higher or lower where it is, its sub-headings too. */
	function menu(index: number, at: { x: number; y: number }): void {
		const view = edit?.view();
		const entry = view ? entries(view)?.[index] : null;
		if (!view || !entry || entry.nested || edit?.readOnly) return;
		const relevel = (level: number) => {
			const tr = moveSection(view.state, entry.pos, entry.pos, level);
			if (tr) view.dispatch(tr);
		};
		showContextMenu(
			[
				...(entry.level > 1 ? [{ label: t('升一级'), icon: IndentDecrease, hint: t('连同下面的小标题'), action: () => relevel(entry.level - 1) }] : []),
				...(entry.level < 6 ? [{ label: t('降一级'), icon: IndentIncrease, hint: t('连同下面的小标题'), action: () => relevel(entry.level + 1) }] : []),
			],
			at,
		);
	}

	/** To the `index`th heading listed: in the editor, or (a book's, outside its window) once the window is there. */
	async function go(index: number): Promise<void> {
		if (!all) {
			if (headings[index]) reveal(headings[index]!);
			return;
		}
		const shown = headings[index - before];
		const wanted = all[index]!;
		if (shown && shown.textContent?.trim() === wanted.text) {
			reveal(shown);
			return;
		}
		await book!.reveal(wanted.at);
		draw();
		const there = headings.find((heading) => heading.textContent?.trim() === wanted.text);
		if (there) reveal(there);
	}

	/** When the article began to change, since it was last drawn. */
	let since = 0;
	// Drawn a moment after the article last changed, or each second while it goes on changing (a long one comes in a
	// part at a time).
	new MutationObserver(() => {
		if (!timer) since = performance.now();
		window.clearTimeout(timer);
		timer = window.setTimeout(() => {
			timer = 0;
			draw();
		}, Math.min(250, Math.max(0, since + 1000 - performance.now())));
	}).observe(scroller, { childList: true, subtree: true, characterData: true });
	// Once a frame, however many times it is scrolled in it.
	let marking = 0;
	scroller.addEventListener('scroll', () => {
		marking ||= requestAnimationFrame(() => {
			marking = 0;
			mark();
		});
	}, { passive: true });
	draw();
	return {
		/** Draws the outline now, not a moment after the article last changed. */
		draw,
	};
}
