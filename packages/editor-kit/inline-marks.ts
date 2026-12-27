import type { Ctx } from '@milkdown/kit/ctx';
import { editorViewCtx } from '@milkdown/kit/core';
import { toggleMark } from '@milkdown/prose/commands';
import { keymap } from '@milkdown/prose/keymap';
import type { MarkType } from '@milkdown/prose/model';
import { $markSchema, $prose, $remark } from '@milkdown/utils';
import remarkInlineMarks from '@blog/markdown/plugins/remark-inline-marks.mjs';
import { colorIn, isColorName } from '@blog/markdown/plugins/note-colors.mjs';
import { t } from '@blog/i18n/index.mjs';
import { keyHint } from './key-hint.ts';
import { applyLastColor, colorToolbarItem, rememberColor } from './color-marks.ts';

/**
 * Highlight, underline, superscript, subscript and keys (SiYuan's and Notion's), each a mark
 * written as its HTML tag (remark-inline-marks.mjs): `H<sub>2</sub>O`, `<mark>重点</mark>`.
 * Pasted from a web page, the same tags come in as the same marks.
 */
/**
 * `closed`: what is typed right after it is not in it (a superscript's, a key's end is where they stop), as code.
 * `colored`: it has a colour of note-colors.mjs (`data-color`), '' for none (a highlight's as it always was).
 * `button: false`: no button of its own in the toolbar (a colour is chosen in 颜色's panel: color-marks.ts).
 */
type InlineMark = { name: string; tag: string; label: string; shortcut?: string; icon: string; excludes?: string; closed?: boolean; colored?: boolean; button?: false };

/** Solids, drawn as the RetainNote's own icons are (its src/retainnote/icons/blocks.ts). */
const svg = (body: string) =>
	`<svg data-stroke xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">${body}</svg>`;

export const INLINE_MARKS: InlineMark[] = [
	{ name: 'underline', tag: 'u', label: t('下划线'), shortcut: 'Mod-u', icon: svg('<path d="M4.8 2L4.8 12.32L8.62 16.45L15.38 16.45L19.2 12.32L19.2 2L16.3 2L16.3 11.18L14.12 13.55L9.88 13.55L7.7 11.18L7.7 2zM3.5 19.15L20.5 19.15L20.5 22.05L3.5 22.05z" fill="currentColor" stroke="none" fill-rule="evenodd"/>') },
	{
		name: 'highlight',
		tag: 'mark',
		colored: true,
		label: t('高亮'),
		shortcut: 'Mod-Shift-h',
		icon: svg('<path d="M10.25 8.75L17 2L22 7L15.25 13.75zM8.75 10.25L13.75 15.25L11.25 17.75L4 17.75L7.25 14.5zM2 20L22 20L22 22.5L2 22.5z" fill="currentColor" stroke="none" fill-rule="evenodd"/>'),
	},
	{
		name: 'superscript',
		tag: 'sup',
		label: t('上标'),
		shortcut: 'Mod-Shift-.',
		excludes: 'superscript subscript',
		closed: true,
		icon: svg('<path d="M12.2 8.24L14.26 10.3L9.8 14.75L14.26 19.2L12.2 21.26L7.75 16.8L3.3 21.26L1.24 19.2L5.7 14.75L1.24 10.3L3.3 8.24L7.75 12.7zM16.25 3.75L19.9 3.75L19.9 5.5L16.35 5.5L16.35 11.25L22 11.25L22 9.25L18.35 9.25L18.35 7.5L21.9 7.5L21.9 1.75L16.25 1.75z" fill="currentColor" stroke="none" fill-rule="evenodd"/>'),
	},
	{
		name: 'subscript',
		tag: 'sub',
		label: t('下标'),
		shortcut: 'Mod-Shift-,',
		excludes: 'superscript subscript',
		closed: true,
		icon: svg('<path d="M12.2 2.74L14.26 4.8L9.8 9.25L14.26 13.7L12.2 15.76L7.75 11.3L3.3 15.76L1.24 13.7L5.7 9.25L1.24 4.8L3.3 2.74L7.75 7.2zM16.25 14.75L19.9 14.75L19.9 16.5L16.35 16.5L16.35 22.25L22 22.25L22 20.25L18.35 20.25L18.35 18.5L21.9 18.5L21.9 12.75L16.25 12.75z" fill="currentColor" stroke="none" fill-rule="evenodd"/>'),
	},
	{
		name: 'keyboard',
		tag: 'kbd',
		closed: true,
		label: t('按键'),
		icon: svg('<path d="M1.25 5L22.75 5L22.75 19L1.25 19zM4.15 7.9L6.65 7.9L6.65 10.4L4.15 10.4zM8.55 7.9L11.05 7.9L11.05 10.4L8.55 10.4zM12.95 7.9L15.45 7.9L15.45 10.4L12.95 10.4zM17.35 7.9L19.85 7.9L19.85 10.4L17.35 10.4zM7 13.28L17 13.28L17 15.53L7 15.53z" fill="currentColor" stroke="none" fill-rule="evenodd"/>'),
	},
	// Words in a colour: `<span data-color="red" style="…">` (From Ramet: packages/web/src/editor/color-marks.ts `textColorSchema`).
	{ name: 'text_color', tag: 'span', colored: true, button: false, label: t('文字颜色'), icon: '' },
];

/** The names of these marks, for 清除格式 to take off too. */
export const INLINE_MARK_NAMES = INLINE_MARKS.map((mark) => mark.name);

/** A mark's colour, as kept in the editor: a name of note-colors.mjs, or ''. */
const colorOf = (attrs: Record<string, unknown>): string => (isColorName(attrs.color) ? attrs.color : '');

const schemas = INLINE_MARKS.map((mark) =>
	$markSchema(mark.name, () => ({
		...(mark.excludes ? { excludes: mark.excludes } : {}),
		...(mark.closed ? { inclusive: false } : {}),
		// A highlight read or typed as `==…==` (`marker`) is written so again (remark-inline-marks.mjs).
		...(mark.colored ? { attrs: { color: { default: '' }, ...(mark.tag === 'mark' ? { marker: { default: '' } } : {}) } } : {}),
		parseDOM: [
			mark.colored
				? {
						// A span only with a colour this knows (someone else's span is not one); a mark with or without.
						tag: mark.tag === 'span' ? 'span[data-color]' : mark.tag,
						getAttrs: (dom: HTMLElement | string) => {
							const color = typeof dom === 'string' ? '' : colorIn(`data-color="${dom.getAttribute('data-color') ?? ''}"`);
							return mark.tag === 'span' && !color ? false : { color };
						},
					}
				: { tag: mark.tag },
		],
		toDOM: (found) => {
			const color = mark.colored ? colorOf(found.attrs) : '';
			return color ? [mark.tag, { 'data-color': color }, 0] : [mark.tag, 0];
		},
		parseMarkdown: {
			match: (node) => node.type === 'inlineMark' && node.tag === mark.tag,
			runner: (state, node, markType) => {
				state.openMark(markType, mark.colored ? { color: isColorName(node.color) ? node.color : '', ...(mark.tag === 'mark' ? { marker: node.marker ? '==' : '' } : {}) } : undefined);
				state.next(node.children);
				state.closeMark(markType);
			},
		},
		toMarkdown: {
			match: (found) => found.type.name === mark.name,
			runner: (state, found) => {
				const color = mark.colored ? colorOf(found.attrs) : '';
				state.withMark(found, 'inlineMark', undefined, { tag: mark.tag, ...(color ? { color } : {}), ...(found.attrs.marker ? { marker: '==' } : {}) });
			},
		},
	})),
);

function markType(ctx: Ctx, name: string): MarkType | undefined {
	return ctx.get(editorViewCtx).state.schema.marks[name];
}

const keys = $prose((ctx) =>
	keymap(
		Object.fromEntries(
			INLINE_MARKS.filter((mark) => mark.shortcut).map((mark) => [
				mark.shortcut!,
				// 高亮's: the colour last used, as Notion's (color-marks.ts).
				mark.name === 'highlight' ? applyLastColor : (state, dispatch) => {
					const type = state.schema.marks[mark.name];
					return type ? toggleMark(type)(state, dispatch) : false;
				},
			]),
		),
	),
);

/** The marks themselves, their reading and writing, and their keys. */
export const inlineMarkPlugins = [$remark('inline-marks', () => remarkInlineMarks as unknown as ReturnType<Parameters<typeof $remark>[1]>), ...schemas, keys].flat();

type ToolbarItem = { icon: string; label?: string; shortcut?: string; active: (ctx: Ctx) => boolean; onRun?: (ctx: Ctx) => void };
type ToolbarBuilder = { getGroup: (key: string) => { addItem: (key: string, item: ToolbarItem) => unknown } };

/** Their buttons in the toolbar over selected words, after 删除线; 颜色 (color-marks.ts) after 高亮. */
export function buildToolbarMarks(builder: ToolbarBuilder): void {
	const group = builder.getGroup('formatting');
	for (const mark of INLINE_MARKS) {
		if (mark.button === false) continue;
		group.addItem(mark.name, {
			icon: mark.icon,
			label: mark.label,
			...(mark.shortcut ? { shortcut: keyHint(mark.shortcut) } : {}),
			active: (ctx) => {
				const type = markType(ctx, mark.name);
				const { state } = ctx.get(editorViewCtx);
				const { from, to, empty, $from } = state.selection;
				if (!type) return false;
				return empty ? Boolean(type.isInSet(state.storedMarks ?? $from.marks())) : state.doc.rangeHasMark(from, to, type);
			},
			onRun: (ctx) => {
				const view = ctx.get(editorViewCtx);
				const type = markType(ctx, mark.name);
				if (type) toggleMark(type)(view.state, view.dispatch);
				if (mark.name === 'highlight') rememberColor('highlight', '');
				view.focus();
			},
		});
		// 颜色 (the words' colour, the one they are on) next to 高亮.
		if (mark.name === 'highlight') group.addItem('color', colorToolbarItem());
	}
}
