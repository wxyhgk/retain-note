import type { Node as ProseNode } from '@milkdown/prose/model';
import { NodeSelection, Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@milkdown/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';
import { t } from '@blog/i18n/index.mjs';
import { blockExcerpt, reattach, stepTo, type ReadingBookmark } from './bookmark-model.ts';
import { glideTo, gliding, reducedMotion } from './glide.ts';

/**
 * 书签 in the margin, after ArcMD's (internal/editor/bookmarks.go `bookmarkMarks`, `RevealBlock`, `paintFlash`;
 * internal/app/bookmarks.go; MIT, Copyright (c) 2026 ArcMD contributors): the reader marks a top-level block to come
 * back to. The block under the pointer shows a hollow bookmark in the right margin (as its handle shows in the left);
 * a click, or ⇧⌘D at the caret, marks it, and a marked block keeps a filled one there. Kept out of the article
 * (server/articles/reading-bookmarks.mjs) as the block's index and its excerpt, found again when the article is opened
 * (bookmark-model.ts `reattach`), followed through the edits while it is open (the editor's mapping), written back a
 * moment after they settle.
 *
 * Drawn without reading the page: a class on each marked block (its mark is the CSS's), the hollow one placed once
 * per block the pointer comes to.
 */

/** How long a block gone to stays lit (ArcMD's flashHold), and how long it then takes to fade (flashFade). */
export const FLASH_HOLD = 400;
export const FLASH_FADE = 800;
/** How long after the last change the bookmarks are written back. */
const SAVE_AFTER = 800;
/** Where a block gone to is put: this far below the top of the page. */
const REVEAL_TOP = 96;

/** A bookmark in the article open: where its block starts now (null: its block was deleted), as last written. */
type Live = ReadingBookmark & { pos: number | null };
type Marks = { live: Live[]; flash: number | null; decorations: DecorationSet };
type Meta = { set: Live[] } | { flash: number | null } | { live: Live[] };

const key = new PluginKey<Marks>('retainnote-reading-bookmarks');

/** The top-level block a position is in (its start), or null. */
function blockStart(doc: ProseNode, pos: number): number | null {
	if (pos < 0 || pos > doc.content.size) return null;
	const $pos = doc.resolve(pos);
	if ($pos.depth === 0) return $pos.nodeAfter ? pos : null;
	return $pos.before(1);
}

function decorate(doc: ProseNode, live: Live[], flash: number | null): DecorationSet {
	const decorations: Decoration[] = [];
	for (const mark of live) {
		const node = mark.pos === null ? null : doc.nodeAt(mark.pos);
		if (node && mark.pos !== null) decorations.push(Decoration.node(mark.pos, mark.pos + node.nodeSize, { class: 'has-bookmark' }));
	}
	const lit = flash === null ? null : doc.nodeAt(flash);
	if (lit && flash !== null) decorations.push(Decoration.node(flash, flash + lit.nodeSize, { class: 'is-bookmark-flash' }));
	return DecorationSet.create(doc, decorations);
}

/** The bookmarks through a change of the text: each where its block went; one whose block was deleted, lost. */
function mapLive(live: Live[], tr: Transaction): Live[] {
	const taken = new Set<number>();
	return live.map((mark) => {
		if (mark.pos === null) return mark;
		const mapped = tr.mapping.mapResult(mark.pos, 1);
		let pos = mapped.deletedAfter ? null : blockStart(tr.doc, mapped.pos);
		// ↩ at the start of the block: an empty one made before it, where its start was; the bookmark goes on with the words.
		const there = pos === null ? null : tr.doc.nodeAt(pos);
		if (pos !== null && there?.isTextblock && !there.content.size && mark.excerpt) {
			const after = tr.doc.nodeAt(pos + there.nodeSize);
			if (after && blockExcerpt(after) === mark.excerpt) pos += there.nodeSize;
		}
		// Two blocks made one: the one bookmark there kept.
		if (pos === null || taken.has(pos)) return { ...mark, pos: null };
		taken.add(pos);
		return pos === mark.pos ? mark : { ...mark, pos };
	});
}

/** The index among the top-level blocks of the one starting at `pos`. */
const indexAt = (doc: ProseNode, pos: number): number => doc.resolve(pos).index(0);

/** Where each top-level block starts, by index. */
function starts(doc: ProseNode): number[] {
	const out: number[] = [];
	doc.forEach((_node, offset) => out.push(offset));
	return out;
}

/** What the bookmarks are written as: each block's index and excerpt as the text is now. */
function written(doc: ProseNode, live: Live[]): ReadingBookmark[] {
	return live.map(({ pos, ...mark }) => {
		const node = pos === null ? null : doc.nodeAt(pos);
		return node && pos !== null ? { ...mark, block: indexAt(doc, pos), excerpt: blockExcerpt(node) } : mark;
	});
}

/** An entry of the outline's 书签 list. */
export type BookmarkEntry = { created: string; title: string; label: string; excerpt: string; formula: string | null; lost: boolean };

export type BookmarksOptions = {
	/** The box that scrolls the editor. */
	scroller(): HTMLElement | null;
	/** The bookmarks kept for every article. */
	load(): Promise<ReadingBookmark[]>;
	/** An article's, written back. */
	save(slug: string, bookmarks: ReadingBookmark[]): Promise<unknown>;
	/** The article's bookmarks changed (added, removed, named, moved): the outline's list drawn again. */
	changed(): void;
	/** Something to say (the article has none to go to). */
	say(message: string): void;
	/** The keys that mark the caret's block, as shown (⇧⌘D). */
	keys: string;
};

const BOOKMARK_ICON =
	'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg>';

/** The editor's bookmarks: its plugin, and what the rest of the RetainNote does with them. */
export function createBookmarks(options: BookmarksOptions) {
	let view: EditorView | null = null;
	/** The article open (null: none, or one without bookmarks, a book's window). */
	let slug: string | null = null;
	/** What was written last for the article open, to write only what changed. */
	let savedText = '';
	let saving = 0;
	/** A bookmark to go to once its article is open (⌘K's 搜索书签 opened another). */
	let pending: { slug: string; created: string } | null = null;
	let flashTimer = 0;

	const marks = (state: EditorState) => key.getState(state);

	function dispatch(meta: Meta, change?: (tr: Transaction) => void): void {
		if (!view) return;
		const tr = view.state.tr.setMeta(key, meta).setMeta('addToHistory', false);
		change?.(tr);
		view.dispatch(tr);
	}

	/** Written back a moment after the last change, if it changed what is kept. */
	function saveSoon(): void {
		if (!view || !slug) return;
		window.clearTimeout(saving);
		saving = window.setTimeout(flush, SAVE_AFTER);
	}

	function flush(): void {
		window.clearTimeout(saving);
		saving = 0;
		if (!view || !slug) return;
		const state = marks(view.state);
		if (!state) return;
		const list = written(view.state.doc, state.live);
		const text = JSON.stringify(list);
		if (text === savedText) return;
		savedText = text;
		void options.save(slug, list).catch(() => options.say(t('书签没能保存')));
	}

	/** The block the caret is in (its start), the one a key marks. */
	function caretBlock(state: EditorState): number | null {
		const { selection } = state;
		if (selection instanceof NodeSelection && selection.$from.depth === 0) return selection.from;
		return blockStart(state.doc, selection.from);
	}

	function toggle(pos: number): void {
		if (!view || !slug) return;
		const state = marks(view.state);
		const node = view.state.doc.nodeAt(pos);
		if (!state || !node) return;
		const there = state.live.find((mark) => mark.pos === pos);
		const live = there
			? state.live.filter((mark) => mark !== there)
			: [...state.live, { slug, block: indexAt(view.state.doc, pos), excerpt: blockExcerpt(node), label: '', created: new Date().toISOString(), pos }];
		dispatch({ live });
	}

	/** The block of the bookmark lit up for a moment (held, then faded: the CSS's). */
	function flash(pos: number): void {
		window.clearTimeout(flashTimer);
		dispatch({ flash: null });
		requestAnimationFrame(() => {
			dispatch({ flash: pos });
			flashTimer = window.setTimeout(() => dispatch({ flash: null }), FLASH_HOLD + FLASH_FADE);
		});
	}

	/** The caret put at the start of the block at `pos`, the page glided there, the block lit up. */
	function reveal(pos: number): void {
		if (!view) return;
		const { doc } = view.state;
		const node = doc.nodeAt(pos);
		if (!node) return;
		// Words: the caret at their start. A block drawn as a whole (a formula, code, a picture): selected, not opened.
		const words = node.isTextblock && !node.type.spec.code;
		const whole = !words && (node.isTextblock || node.isAtom || node.isLeaf) && NodeSelection.isSelectable(node);
		const selection = words ? TextSelection.create(doc, pos + 1) : whole ? NodeSelection.create(doc, pos) : TextSelection.near(doc.resolve(pos + 1), 1);
		view.dispatch(view.state.tr.setSelection(selection).setMeta('addToHistory', false));
		view.focus();
		const scroller = options.scroller();
		const element = view.nodeDOM(pos);
		if (scroller && element instanceof HTMLElement) {
			const there = () => element.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - REVEAL_TOP;
			glideTo(scroller, there(), 0.055);
			// What is drawn on the way (a long article's formulas, as they come near) moves it: gone after it, unless the
			// page was scrolled by something else meanwhile (the author: theirs).
			let tries = 0;
			let seen = -1;
			const settle = () => {
				if (++tries > 8 || !element.isConnected) return;
				if (gliding(scroller)) {
					window.setTimeout(settle, 160);
					return;
				}
				if (seen >= 0 && Math.abs(scroller.scrollTop - seen) > 2) return;
				const off = there() - scroller.scrollTop;
				if (Math.abs(off) > 4 && scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 1) glideTo(scroller, there(), 0.04);
				seen = gliding(scroller) ? -1 : scroller.scrollTop;
				window.setTimeout(settle, 160);
			};
			window.setTimeout(settle, reducedMotion() ? 0 : 220);
		}
		flash(pos);
	}

	/** The hollow bookmark beside the block under the pointer (filled on a marked one): a click marks it, or unmarks. */
	function hover(editorView: EditorView): () => void {
		const area = editorView.dom.parentElement ?? editorView.dom;
		const ghost = document.createElement('button');
		ghost.type = 'button';
		ghost.className = 'bookmark-ghost';
		ghost.tabIndex = -1;
		ghost.hidden = true;
		ghost.innerHTML = BOOKMARK_ICON;
		area.append(ghost);
		/** The block shown beside, and where it was (to know the pointer is still on it without reading again). */
		let shown: { pos: number; element: HTMLElement; top: number; bottom: number } | null = null;
		let frame = 0;
		let last: PointerEvent | null = null;
		let leaving = 0;

		const label = () => {
			if (!shown) return;
			const marked = marks(editorView.state)?.live.some((mark) => mark.pos === shown!.pos) ?? false;
			ghost.toggleAttribute('data-marked', marked);
			const text = marked ? t('移除书签') : t('添加书签');
			ghost.setAttribute('aria-label', text);
			ghost.title = `${text}（${options.keys}）`;
		};
		const hide = () => {
			shown = null;
			ghost.hidden = true;
		};
		/** The top-level block at the height `y` (the pointer may be in the margin, beside it). */
		const blockAt = (target: EventTarget | null, y: number): HTMLElement | null => {
			let element = target instanceof Element ? target : null;
			while (element && element.parentElement !== editorView.dom) element = element.parentElement;
			if (element instanceof HTMLElement) return element;
			const blocks = editorView.dom.children;
			let low = 0;
			let high = blocks.length - 1;
			while (low <= high) {
				const middle = (low + high) >> 1;
				const box = blocks[middle]!.getBoundingClientRect();
				if (y < box.top) high = middle - 1;
				else if (y > box.bottom) low = middle + 1;
				else return blocks[middle] as HTMLElement;
			}
			return null;
		};
		const place = () => {
			frame = 0;
			const event = last;
			if (!event || !slug || editorView.dom.closest('.is-dragging')) return;
			if (shown && shown.element.isConnected && event.clientY >= shown.top && event.clientY <= shown.bottom) return;
			const element = blockAt(event.target, event.clientY);
			let pos: number | null = null;
			try {
				pos = element ? blockStart(editorView.state.doc, editorView.posAtDOM(element, 0)) : null;
			} catch {
				pos = null;
			}
			if (!element || pos === null) return hide();
			const box = element.getBoundingClientRect();
			const from = (ghost.offsetParent ?? area).getBoundingClientRect();
			const column = editorView.dom.getBoundingClientRect();
			const padding = parseFloat(getComputedStyle(editorView.dom).paddingRight) || 0;
			const lineHeight = Math.min(box.height, 28);
			shown = { pos, element, top: box.top, bottom: box.bottom };
			// A block with its own button at its top right (the columns' ＋): the mark below it, not over it.
			const below = element.querySelector(':scope > .columns-add') ? 28 : 0;
			ghost.style.transform = `translate(${Math.round(Math.max(box.right, column.right - padding) - from.left + 10)}px, ${Math.round(box.top - from.top + (lineHeight - 22) / 2 + below)}px)`;
			ghost.hidden = false;
			label();
		};
		const move = (event: PointerEvent) => {
			window.clearTimeout(leaving);
			if (event.target === ghost || ghost.contains(event.target as Node)) return;
			last = event;
			frame ||= requestAnimationFrame(place);
		};
		const leave = (event: PointerEvent) => {
			if (event.relatedTarget instanceof Node && (ghost.contains(event.relatedTarget) || area.contains(event.relatedTarget))) return;
			leaving = window.setTimeout(hide, 120);
		};
		const press = (event: MouseEvent) => {
			event.preventDefault();
			event.stopPropagation();
			if (!shown) return;
			// Where the block is now (typed into meanwhile).
			let pos: number | null = null;
			try {
				pos = shown.element.isConnected ? blockStart(editorView.state.doc, editorView.posAtDOM(shown.element, 0)) : null;
			} catch {
				pos = null;
			}
			if (pos !== null) toggle(pos);
			label();
		};
		area.addEventListener('pointermove', move, { passive: true });
		area.addEventListener('pointerleave', leave);
		ghost.addEventListener('mousedown', press);
		return () => {
			area.removeEventListener('pointermove', move);
			area.removeEventListener('pointerleave', leave);
			ghost.remove();
			cancelAnimationFrame(frame);
		};
	}

	const plugin = $prose(
		() =>
			new Plugin<Marks>({
				key,
				state: {
					init: (_, state) => ({ live: [], flash: null, decorations: DecorationSet.create(state.doc, []) }),
					apply(tr, value, _old, state) {
						const meta = tr.getMeta(key) as Meta | undefined;
						let { live, flash } = value;
						if (tr.docChanged) {
							live = mapLive(live, tr);
							if (flash !== null) flash = blockStart(state.doc, tr.mapping.map(flash, 1));
						}
						if (meta && 'set' in meta) live = meta.set;
						if (meta && 'live' in meta) live = meta.live;
						if (meta && 'flash' in meta) flash = meta.flash;
						if (live === value.live && flash === value.flash && !tr.docChanged) return value;
						const decorations = !tr.docChanged && live === value.live && flash === value.flash ? value.decorations : decorate(state.doc, live, flash);
						return { live, flash, decorations };
					},
				},
				props: {
					decorations: (state) => key.getState(state)?.decorations,
				},
				view(editorView) {
					view = editorView;
					const unhover = hover(editorView);
					return {
						update(next, before) {
							view = next;
							const now = marks(next.state);
							const was = marks(before);
							if (!now || now === was) return;
							if (now.live !== was?.live) {
								options.changed();
								saveSoon();
							}
						},
						destroy() {
							unhover();
							if (view === editorView) view = null;
						},
					};
				},
			}),
	);

	/** The bookmarks of the article open, as the page has them (each where its block is now, or lost). */
	const live = (): Live[] => (view && slug ? (marks(view.state)?.live ?? []) : []);

	return {
		plugin,
		/** Another article is about to be shown: what was changed in this one's bookmarks written first. */
		leave(): void {
			flush();
			slug = null;
			savedText = '';
			options.changed();
		},
		/**
		 * `next` is shown, all of it (null: none, or one they are not kept for, a book's window): its bookmarks found
		 * again, and one asked for gone to.
		 */
		async opened(next: string | null): Promise<void> {
			if (slug && slug !== next) flush();
			slug = next;
			savedText = '';
			if (!next || !view) {
				options.changed();
				return;
			}
			const kept = (await options.load().catch(() => [] as ReadingBookmark[])).filter((bookmark) => bookmark.slug === next);
			if (slug !== next || !view) return;
			if (!kept.length && !live().length) {
				savedText = '[]';
				options.changed();
				return;
			}
			const { doc } = view.state;
			const at = starts(doc);
			// Found by their excerpts, with the empty line the editor keeps last left out; the excerpts of all the blocks
			// worked out only when one is not where it was (a long article's are a lot of text).
			const excerptAt = (index: number) => blockExcerpt(doc.child(index));
			const count = doc.childCount - (doc.lastChild?.type.name === 'paragraph' && !doc.lastChild.content.size ? 1 : 0);
			const still = kept.every((bookmark) => bookmark.block < count && excerptAt(bookmark.block) === bookmark.excerpt);
			const found = still && new Set(kept.map((bookmark) => bookmark.block)).size === kept.length
				? kept.map((bookmark) => bookmark.block)
				: reattach(kept, Array.from({ length: count }, (_, index) => excerptAt(index)));
			const set: Live[] = kept.map((bookmark, index) => ({ ...bookmark, pos: found[index] === null ? null : at[found[index]!]! }));
			savedText = JSON.stringify(kept);
			dispatch({ set });
			// Found elsewhere than kept: written back.
			saveSoon();
			const wanted = pending?.slug === next ? pending : null;
			pending = null;
			if (wanted) this.reveal(wanted.created);
		},
		/** ⇧⌘D: the caret's block marked, or unmarked. */
		toggleAtCaret(): boolean {
			if (!view || !slug) return false;
			const pos = caretBlock(view.state);
			if (pos === null) return false;
			toggle(pos);
			return true;
		},
		/** ⌃⌘↓ (1) or ⌃⌘↑ (-1): to the next bookmark after the caret's block, or before it, round the article. */
		step(by: 1 | -1): boolean {
			if (!view || !slug) return false;
			const there = live().filter((mark) => mark.pos !== null).map((mark) => mark.pos!);
			if (!there.length) {
				options.say(t('这篇还没有书签：按 {keys} 标记光标所在的段落', { keys: options.keys }));
				return true;
			}
			const at = caretBlock(view.state) ?? 0;
			const next = stepTo(there, at, by);
			if (next !== null) reveal(next);
			return true;
		},
		/** To a bookmark of the article open; one lost says so. */
		reveal(created: string): void {
			const mark = live().find((entry) => entry.created === created);
			if (!mark) return;
			if (mark.pos === null) options.say(t('书签「{title}」的位置找不到了：那段内容可能已被删除或改写', { title: mark.label || mark.excerpt }));
			else reveal(mark.pos);
		},
		/** To a bookmark once its article is shown (⌘K, another article). */
		revealWhenOpened(target: { slug: string; created: string }): void {
			if (target.slug === slug) return this.reveal(target.created);
			pending = target;
		},
		/** A bookmark named (empty: called by its excerpt again). */
		rename(created: string, label: string): void {
			const state = view && marks(view.state);
			if (!state) return;
			dispatch({ live: state.live.map((mark) => (mark.created === created ? { ...mark, label: label.trim() } : mark)) });
		},
		remove(created: string): void {
			const state = view && marks(view.state);
			if (!state) return;
			dispatch({ live: state.live.filter((mark) => mark.created !== created) });
		},
		/** The article's bookmarks for the outline, in the order of the article, those lost after. */
		entries(): BookmarkEntry[] {
			if (!view) return [];
			const { doc } = view.state;
			const sorted = [...live()].sort((a, b) => (a.pos ?? Infinity) - (b.pos ?? Infinity));
			return sorted.map((mark) => {
				const node = mark.pos === null ? null : doc.nodeAt(mark.pos);
				const excerpt = node ? blockExcerpt(node) : mark.excerpt;
				const formula = node && node.type.name === 'code_block' && /^(math|latex)$/iu.test(String(node.attrs.language ?? '')) && node.textContent.trim() ? node.textContent.trim() : null;
				return { created: mark.created, title: mark.label || excerpt, label: mark.label, excerpt, formula, lost: !node };
			});
		},
		/** The article open, if it keeps bookmarks. */
		slug: () => slug,
		/** Writes what is waiting now (the page is left). */
		flush,
	};
}

export type Bookmarks = ReturnType<typeof createBookmarks>;
