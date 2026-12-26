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

const svg = (body: string) =>
	`<svg data-stroke xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const INLINE_MARKS: InlineMark[] = [
	{ name: 'underline', tag: 'u', label: t('下划线'), shortcut: 'Mod-u', icon: svg('<path d="M6 4v6a6 6 0 0 0 12 0V4"/><path d="M4 20h16"/>') },
	{
		name: 'highlight',
		tag: 'mark',
		colored: true,
		label: t('高亮'),
		shortcut: 'Mod-Shift-h',
		icon: svg('<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>'),
	},
	{
		name: 'superscript',
		tag: 'sup',
		label: t('上标'),
		shortcut: 'Mod-Shift-.',
		excludes: 'superscript subscript',
		closed: true,
		icon: svg('<path d="m4 19 8-8"/><path d="m12 19-8-8"/><path d="M20 12h-4c0-1.5.44-2 1.5-2.5S20 8.33 20 7c0-.47-.17-.93-.48-1.29a2.11 2.11 0 0 0-2.62-.44c-.42.24-.74.62-.9 1.07"/>'),
	},
	{
		name: 'subscript',
		tag: 'sub',
		label: t('下标'),
		shortcut: 'Mod-Shift-,',
		excludes: 'superscript subscript',
		closed: true,
		icon: svg('<path d="m4 5 8 8"/><path d="m12 5-8 8"/><path d="M20 19h-4c0-1.5.44-2 1.5-2.5S20 15.33 20 14c0-.47-.17-.93-.48-1.29a2.11 2.11 0 0 0-2.62-.44c-.42.24-.74.62-.9 1.07"/>'),
	},
	{
		name: 'keyboard',
		tag: 'kbd',
		closed: true,
		label: t('按键'),
		icon: svg('<rect width="20" height="16" x="2" y="4" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10"/>'),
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
