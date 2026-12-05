// From Ramet: packages/web/src/editor/color-marks.ts (AGPL; `setColorMark`, `colorInSelection`), its panel written anew
// after the RetainNote's 手绘标注 panel (src/retainnote/reading/annotations/annotation-menu.ts).
import type { Ctx } from '@milkdown/kit/ctx';
import { editorViewCtx } from '@milkdown/kit/core';
import type { EditorState, Transaction } from '@milkdown/prose/state';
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

/** What is selected given `color` (a name; null takes the mark off), in one step; null when nothing is selected. */
export function setColor(state: EditorState, name: ColorMark, color: string | null): Transaction | null {
	const type = state.schema.marks[name];
	const { from, to, empty } = state.selection;
	if (!type || empty) return null;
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
	let found: string | null = null;
	state.doc.nodesBetween(from, to, (node) => {
		if (found !== null) return false;
		const mark = node.isInline ? type.isInSet(node.marks) : undefined;
		if (mark) found = String(mark.attrs.color ?? '');
		return true;
	});
	return found;
}

const ICON_MARK = 'data-color-icon';
/** Lucide's baseline: an A over a line. */
const ICON = `<svg ${ICON_MARK} data-stroke xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h16"/><path d="m6 16 6-12 6 12"/><path d="M8 12h8"/></svg>`;

let open: { close(): void } | null = null;

/** The panel under the toolbar's 颜色 button, for the selection in `view`. */
function openPanel(view: EditorView, anchor: HTMLElement): void {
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
					const tr = setColor(view.state, name, color);
					if (tr) view.dispatch(tr);
					draw();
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
		if (event.target instanceof Node && (panel.contains(event.target) || anchor.contains(event.target))) return;
		close();
	};
	const keys = (event: KeyboardEvent) => {
		if (event.key !== 'Escape') return;
		event.preventDefault();
		event.stopPropagation();
		close();
	};
	/** The words no longer selected (the toolbar gone): it goes too. */
	const follow = window.setInterval(() => {
		if (view.state.selection.empty || !anchor.isConnected || anchor.closest('[data-show="false"]')) close();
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
	const at = anchor.getBoundingClientRect();
	panel.style.left = `${Math.round(Math.max(8, Math.min(at.left, window.innerWidth - panel.offsetWidth - 8)))}px`;
	// Under the toolbar, or over it where there is no room under it.
	const height = panel.offsetHeight;
	const below = at.bottom + 8 + height <= window.innerHeight - 8;
	panel.style.top = `${Math.round(below ? at.bottom + 8 : Math.max(8, at.top - 8 - height))}px`;
	document.addEventListener('mousedown', away, true);
	document.addEventListener('keydown', keys, true);
	open = { close };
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
			if (button && !view.state.selection.empty) openPanel(view, button);
		},
	};
}
