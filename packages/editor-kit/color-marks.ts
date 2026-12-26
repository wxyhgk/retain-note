// From Ramet: packages/web/src/editor/color-marks.ts (AGPL; `setColorMark`, `colorInSelection`), its panel written anew
// after the RetainNote's 手绘标注 panel (src/retainnote/reading/annotations/annotation-menu.ts).
import type { Ctx } from '@milkdown/kit/ctx';
import { editorViewCtx } from '@milkdown/kit/core';
import type { Node as ProseNode } from '@milkdown/prose/model';
import type { EditorState, Selection, Transaction } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';

import { COLOR_NAMES, isColorName } from '@blog/markdown/plugins/note-colors.mjs';
import { t } from '@blog/i18n/index.mjs';

/**
 * 颜色 in the toolbar over selected words: a panel of the nine colours the words may be written in (`text_color`), and
 * the nine they may be on (`highlight` with a colour). The marks themselves are inline-marks.ts's; the colours are drawn
 * from the page's (`--note-red`, `--note-red-wash`: @blog/ui/global.css), a dark page's too.
 */

export type ColorMark = 'text_color' | 'highlight';

/** The colours' names, as the panel says them. */
export function colorLabel(name: string): string {
	const labels: Record<string, string> = {
		gray: t('灰色'),
		brown: t('棕色'),
		orange: t('橙色'),
		yellow: t('黄色'),
		green: t('绿色'),
		blue: t('蓝色'),
		purple: t('紫色'),
		pink: t('粉色'),
		red: t('红色'),
	};
	return labels[name] ?? name;
}

/** What is selected (or `range`) given `color` (a name; null takes the mark off), in one step; null when nothing is selected. */
export function setColor(state: EditorState, name: ColorMark, color: string | null, range: { from: number; to: number } = state.selection): Transaction | null {
	const type = state.schema.marks[name];
	const { from, to } = range;
	if (!type || from === to) return null;
	const tr = state.tr.removeMark(from, to, type);
	if (color !== null) tr.addMark(from, to, type.create({ color: isColorName(color) ? color : '' }));
	return tr.docChanged ? tr : null;
}

/**
 * The colour of the selected words' first marked run: a name, '' for a highlight without one, null for none. What the
 * panel shows as chosen.
 */
export function colorInSelection(state: EditorState, name: ColorMark): string | null {
	const type = state.schema.marks[name];
	if (!type) return null;
	const { from, to, empty, $from } = state.selection;
	if (empty) {
		const mark = type.isInSet(state.storedMarks ?? $from.marks());
		return mark ? String(mark.attrs.color ?? '') : null;
	}
	return colorBetween(state.doc, from, to, name);
}

/** The colour of the first marked run between `from` and `to`. */
function colorBetween(doc: ProseNode, from: number, to: number, name: ColorMark): string | null {
	const type = doc.type.schema.marks[name];
	if (!type) return null;
	let found: string | null = null;
	doc.nodesBetween(from, to, (node) => {
		if (found !== null) return false;
		const mark = node.isInline ? type.isInSet(node.marks) : undefined;
		if (mark) found = String(mark.attrs.color ?? '');
		return true;
	});
	return found;
}

/** The colour last given, which ⇧⌘H gives again (as Notion's): a plain highlight till one is chosen. */
let last: { name: ColorMark; color: string } = { name: 'highlight', color: '' };

export function rememberColor(name: ColorMark, color: string | null): void {
	if (color !== null) last = { name, color };
}

/** ⇧⌘H: what is selected in the colour last used, or out of it when it is in it already; with nothing selected, what is typed next. */
export function applyLastColor(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
	const type = state.schema.marks[last.name];
	if (!type) return false;
	const on = colorInSelection(state, last.name) === last.color;
	if (state.selection.empty) {
		if (!state.selection.$from.parent.type.allowsMarkType(type)) return false;
		dispatch?.(on ? state.tr.removeStoredMark(type) : state.tr.addStoredMark(type.create({ color: last.color })));
		return true;
	}
	const tr = setColor(state, last.name, on ? null : last.color);
	if (tr) dispatch?.(tr);
	return Boolean(tr);
}

/** Whether a block has words a colour can be given to (not code, nor a picture; an empty line has none to write it on). */
export function canColor(node: ProseNode): boolean {
	const type = node.type.schema.marks.text_color;
	let words = false;
	const look = (inner: ProseNode) => {
		if (inner.isTextblock && inner.content.size && type && inner.type.allowsMarkType(type)) words = true;
		return !words;
	};
	if (look(node)) node.descendants(look);
	return words;
}

/** The whole line the caret is in given a colour (null: back to none), from the slash menu; an empty one, what is typed next in it. */
export function colorLine(view: EditorView, name: ColorMark | null, color: string | null): void {
	const { state } = view;
	const { $from } = state.selection;
	const names: ColorMark[] = name ? [name] : ['text_color', 'highlight'];
	const tr = state.tr;
	for (const each of names) {
		const type = state.schema.marks[each];
		if (!type) continue;
		tr.removeMark($from.start(), $from.end(), type);
		if (color !== null) tr.addMark($from.start(), $from.end(), type.create({ color }));
		if (color === null) tr.removeStoredMark(type);
		else if ($from.start() === $from.end()) tr.addStoredMark(type.create({ color }));
	}
	if (name) rememberColor(name, color);
	view.dispatch(tr);
}

const ICON_MARK = 'data-color-icon';
/** Lucide's baseline: an A over a line. */
const ICON = `<svg ${ICON_MARK} data-stroke xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h16"/><path d="m6 16 6-12 6 12"/><path d="M8 12h8"/></svg>`;

let open: { close(): void } | null = null;

type PanelOf = {
	/** What it is opened under (or over). */
	at: { left: number; top: number; bottom: number };
	/** The button that opened it, whose own press is not one away from it. */
	button?: HTMLElement;
	/** Whether what it colours is still there to be coloured. */
	stays(): boolean;
	/** The blocks it colours, for one colour, the keys in it meanwhile (the editor, without them, may lose what was selected). */
	blocks?: Selection;
};

/** 颜色… in the block menu: the panel under the block, for all its words (it is selected). */
export function openBlockColors(view: EditorView, pos: number): void {
	const dom = view.nodeDOM(pos);
	const box = (dom instanceof Element ? dom : view.dom).getBoundingClientRect();
	const { doc, selection } = view.state;
	openPanel(view, { at: box, blocks: selection, stays: () => !view.isDestroyed && view.state.doc === doc });
}

/** The panel of colours, for the selection in `view`. */
function openPanel(view: EditorView, { at, button: anchor, stays, blocks }: PanelOf): void {
	if (open) {
		open.close();
		return;
	}
	const panel = document.createElement('div');
	panel.className = 'note-color-panel';
	panel.setAttribute('role', 'dialog');
	panel.setAttribute('aria-label', t('颜色'));
	const draw = () => {
		const text = colorInSelection(view.state, 'text_color');
		const wash = colorInSelection(view.state, 'highlight');
		const row = (name: ColorMark, title: string, chosen: string | null) => {
			const heading = document.createElement('p');
			heading.className = 'note-color-title';
			heading.textContent = title;
			const swatches = document.createElement('div');
			swatches.className = 'note-color-swatches';
			swatches.dataset.colorMark = name;
			const swatch = (color: string | null, label: string) => {
				const button = document.createElement('button');
				button.type = 'button';
				button.className = 'note-color-swatch';
				button.dataset.color = color ?? 'none';
				button.title = label;
				button.setAttribute('aria-label', label);
				// The default (no colour) is chosen when nothing is: for a highlight, when there is none either.
				const pressed = color === null ? chosen === null || (name === 'text_color' && chosen === '') : chosen === color;
				button.setAttribute('aria-pressed', String(pressed));
				const face = document.createElement('span');
				face.className = 'note-color-face';
				face.textContent = 'A';
				button.append(face);
				button.addEventListener('click', () => {
					const tr = setColor(view.state, name, color, blocks);
					rememberColor(name, color);
					if (tr) view.dispatch(blocks ? tr.setSelection(blocks.map(tr.doc, tr.mapping)) : tr);
					if (blocks) {
						close();
						view.focus();
					} else draw();
				});
				return button;
			};
			swatches.append(swatch(null, name === 'text_color' ? t('默认颜色') : t('无背景')), ...COLOR_NAMES.map((color) => swatch(color, colorLabel(color))));
			return [heading, swatches];
		};
		panel.replaceChildren(...row('text_color', t('文字颜色'), text), ...row('highlight', t('背景颜色'), wash));
	};
	// Pressed in it, the words stay selected and the editor keeps the keys.
	panel.addEventListener('mousedown', (event) => event.preventDefault());
	const away = (event: Event) => {
		if (event.target instanceof Node && (panel.contains(event.target) || anchor?.contains(event.target))) return;
		close();
	};
	const keys = (event: KeyboardEvent) => {
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			close();
			if (blocks) view.focus();
			return;
		}
		// The arrows from colour to colour, once the keys are in it.
		const swatches = [...panel.querySelectorAll<HTMLElement>('.note-color-swatch')];
		const here = swatches.indexOf(document.activeElement as HTMLElement);
		if (here < 0) return;
		const row = getComputedStyle(swatches[0]!.parentElement!).gridTemplateColumns.split(' ').length;
		const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -row, ArrowDown: row }[event.key];
		if (step === undefined) return;
		event.preventDefault();
		event.stopPropagation();
		swatches[Math.max(0, Math.min(swatches.length - 1, here + step))]!.focus();
	};
	/** The words no longer selected (the toolbar gone): it goes too. */
	const follow = window.setInterval(() => {
		if (!stays()) close();
	}, 200);
	function close(): void {
		window.clearInterval(follow);
		document.removeEventListener('mousedown', away, true);
		document.removeEventListener('keydown', keys, true);
		panel.remove();
		open = null;
	}
	draw();
	document.body.append(panel);
	panel.style.left = `${Math.round(Math.max(8, Math.min(at.left, window.innerWidth - panel.offsetWidth - 8)))}px`;
	// Under the toolbar, or over it where there is no room under it.
	const height = panel.offsetHeight;
	const below = at.bottom + 8 + height <= window.innerHeight - 8;
	panel.style.top = `${Math.round(below ? at.bottom + 8 : Math.max(8, at.top - 8 - height))}px`;
	document.addEventListener('mousedown', away, true);
	document.addEventListener('keydown', keys, true);
	open = { close };
	if (blocks) (panel.querySelector<HTMLElement>('[aria-pressed="true"]:not([data-color="none"])') ?? panel.querySelector<HTMLElement>('.note-color-swatch'))?.focus();
}

type ToolbarItem = { icon: string; label?: string; active: (ctx: Ctx) => boolean; onRun?: (ctx: Ctx) => void };

/** 颜色 in the toolbar: put after 高亮 by `buildToolbarMarks`. */
export function colorToolbarItem(): ToolbarItem {
	return {
		icon: ICON,
		label: t('颜色'),
		active: (ctx) => {
			const { state } = ctx.get(editorViewCtx);
			return Boolean(colorInSelection(state, 'text_color')) || Boolean(colorInSelection(state, 'highlight'));
		},
		onRun: (ctx) => {
			const view = ctx.get(editorViewCtx);
			const button = document.querySelector(`.milkdown-toolbar [${ICON_MARK}]`)?.closest<HTMLElement>('button');
			if (button && !view.state.selection.empty) openPanel(view, { at: button.getBoundingClientRect(), button, stays: () => !view.state.selection.empty && button.isConnected && !button.closest('[data-show="false"]') });
		},
	};
}
