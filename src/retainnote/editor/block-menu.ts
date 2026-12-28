import { blockMenuAPI } from '@milkdown/crepe/feature/block-edit';
import { editorViewCtx } from '@milkdown/kit/core';
import { showCopied } from '../ai/panel/copy-button';
import type { Ctx } from '@milkdown/kit/ctx';
import { keymap } from '@milkdown/prose/keymap';
import { TextSelection, type EditorState } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';
import { Fragment, type Node as ProseNode } from 'prosemirror-model';

import { blockActionItems, blockKind, headingEnter, keyHint, planBlockEdit, planTurn, type BlockAction, type BlockEdit, type BlockMenuItem } from '@blog/editor-kit/blocks/block-actions.ts';
import { blockEdgePlugin } from '@blog/editor-kit/blocks/block-edges.ts';
import { duplicateBlocks, moveBlocks } from '@blog/editor-kit/blocks/block-keys.ts';
import { BlockRangeSelection, blockRangeKey, coveredRange, pickedEnd, selectBlockForHandle } from '@blog/editor-kit/blocks/block-range.ts';
import { blockRangePlugin, pointerAnchor, type BlockRangeOptions } from '@blog/editor-kit/blocks/block-range-drag.ts';
import { paragraphBreakPlugin } from '@blog/editor-kit/blocks/paragraph-breaks.ts';
import { FIGURE_TYPE, figureActions } from './figure-block.ts';
import type { BlockSubmenus, SubmenuGroup } from './block-submenus.ts';
import { markup, type Drawing } from '@blog/icons/draw.ts';
import * as actions from '@blog/icons/actions.ts';
import * as objects from '@blog/icons/objects.ts';
import * as icons from '@blog/icons/blocks.ts';
import { captionable, writeCaption } from './code-captions.ts';
import { codeCaption } from '@blog/markdown/code-files/captions.mjs';
import { copyBlock } from './paste-files.ts';
import { pdfLined, showPdf } from './pdf-view.ts';
import { blockAddress, onlyLink, targetsFor, type LinkTarget } from './link-embeds.ts';
import type { BlockMenuEntry, RetainNoteBlock } from '@blog/kernel/retainnote.ts';
import { blockAt } from '@blog/editor-kit/blocks/block-at.ts';
import { undoBoundary } from '@blog/editor-kit/undo-boundary.ts';
import { t } from '@blog/i18n/index.mjs';
import { canColor, colorInSelection, colorLabel, rememberColor, setColor, type ColorMark } from '@blog/editor-kit/color-marks.ts';
import { COLOR_NAMES } from '@blog/markdown/plugins/note-colors.mjs';
import { INLINE_MARK_NAMES } from '@blog/editor-kit/inline-marks.ts';
import { focusSection, toggleFold } from '@blog/editor-kit/blocks/heading-fold.ts';
import { CALLOUT_TYPE, openCalloutMenu } from '@blog/editor-kit/blocks/callout-block.ts';
import { columnBlocks, COLUMNS_TYPE } from '@blog/editor-kit/blocks/columns-block.ts';
import { fitColumns } from '@blog/editor-kit/blocks/table-widths.ts';
import { toggleHeadColumn } from '@blog/editor-kit/blocks/table-head-column.ts';
import { evenWidths, hasWidths, transposeTable } from '@blog/editor-kit/blocks/table-actions.ts';

let focusTitle: (() => void) | null = null;

/** ArrowUp at the start of the document moves into the title field. */
export function bindTitleFocus(handler: () => void): void {
	focusTitle = handler;
}

/** What the menu does is a step of its own to undo, however soon after what was done before it. */
function dispatchBlockEdit(view: EditorView, edit: BlockEdit): void {
	let tr = undoBoundary(view.state, view.state.tr);
	tr = edit.nodes.length ? tr.replaceWith(edit.from, edit.to, edit.nodes) : tr.delete(edit.from, edit.to);
	const cursor = Math.max(0, Math.min(edit.cursor, tr.doc.content.size));
	tr = tr.setSelection(TextSelection.near(tr.doc.resolve(cursor))).scrollIntoView();
	view.dispatch(tr);
	view.focus();
}

export function dispatchBlockAction(view: EditorView, action: BlockAction): void {
	if (action.type === 'turn') {
		// What is selected turns: several blocks, or the items of a list.
		const { selection } = view.state;
		const edit = planTurn(view.state.doc, selection.from, pickedEnd(selection), action.kind);
		if (edit) dispatchBlockEdit(view, edit);
		return;
	}
	if (action.type === 'move') {
		// The block the menu is open for is selected; it moves as ⌘⇧↑↓ would move it.
		moveBlocks(view.state, action.direction, (tr) => view.dispatch(tr));
		view.focus();
		return;
	}
	const target = blockAt(view.state.doc, view.state.selection.from);
	if (!target) return;
	// Several blocks selected: all of them are deleted or copied, not the first. One deleted as ⌫ deletes it (the last of a
	// column goes with the column).
	const { selection } = view.state;
	if (selection instanceof BlockRangeSelection && (action.type === 'delete' || coveredRange(view.state.doc, selection.from, selection.to).to > target.pos + target.node.nodeSize)) {
		const dispatch = (tr: EditorView['state']['tr']) => view.dispatch(tr);
		if (action.type === 'delete') blockRangeKey(view.state, { key: 'Backspace' }, dispatch);
		else duplicateBlocks(view.state, dispatch);
		view.focus();
		return;
	}
	const edit = planBlockEdit(view.state.doc, target.pos, action);
	if (!edit) return;
	dispatchBlockEdit(view, edit);
}

/** An entry with its icon (markup); a plugin's has its by its key (`ENTRY_ICONS`), or none. */
type MenuEntry = BlockMenuEntry & { icon?: string };

const icon = (drawing: Drawing) => markup(drawing, { size: 16 });

/** An entry's icon: its own, else its key's. */
const iconOf = (entry: MenuEntry) => entry.icon ?? (ENTRY_ICONS[entry.key] ? icon(ENTRY_ICONS[entry.key]!) : undefined);

/** Each entry's icon, by its key. */
const ENTRY_ICONS: Record<string, Drawing> = {
	'copy-block': actions.copy,
	duplicate: icons.duplicate,
	'move-up': actions.arrowUp,
	'move-down': actions.arrowDown,
	'move-to': actions.forward,
	delete: actions.trash2,
	'ask-ai': objects.sparkles,
	'focus-section': icons.focusOn,
	split: objects.filePlus,
	'head-column': icons.columnLeft,
	transpose: icons.transpose,
	'fit-widths': icons.fitWidths,
	'even-widths': icons.evenWidths,
	recognize: objects.scanText,
	ocr: objects.scanText,
	'save-file': objects.fileDown,
	link: actions.link,
	// The plugins': a chemistry block's source, a code block run.
	edit: actions.pencil,
	'run-block': actions.play,
	'turn-paragraph': icons.text,
	'turn-h1': icons.heading1,
	'turn-h2': icons.heading2,
	'turn-h3': icons.heading3,
	'turn-h4': icons.heading4,
	'turn-toggle-h1': icons.toggleHeading1,
	'turn-toggle-h2': icons.toggleHeading2,
	'turn-toggle-h3': icons.toggleHeading3,
	'turn-toggle-h4': icons.toggleHeading4,
	'turn-bullet': actions.list,
	'turn-ordered': actions.listOrdered,
	'turn-task': actions.listTodo,
	'turn-quote': objects.textQuote,
	'turn-code': icons.codeBlock,
	'turn-callout': icons.callout,
	'turn-toggle': actions.listCollapse,
	'turn-columns': actions.columns2,
	'free-columns': actions.alignLeft,
	'callout-look': objects.palette,
	'code-caption': icons.caption,
};

/** Crepe's block menu builder (the Milkdown fork), as much of it as is used here. */
export type BlockMenuBuilder = {
	addGroup: (
		key: string,
		label: string,
	) => {
		addItem: (
			key: string,
			item: { label: string; icon?: string; current?: boolean; danger?: boolean; hint?: string; onRun: (ctx: Ctx) => void },
		) => unknown;
	};
};

/** What the menu offers beyond the editor itself: saving a code block as a file of the article. */
export type BlockMenuHost = {
	page?: () => string | null;
	saveAsFile?: { can: (node: ProseNode) => boolean; run: (view: EditorView, pos: number) => void };
	/** 「问 AI」 about the block (it is selected when its menu runs an entry). */
	ask?: () => void;
	/** 转成子页面: the heading at `pos` and its section made a page under the article. */
	split?: (view: EditorView, pos: number) => void;
	/** 移到…: the block (or the blocks selected with it) moved to another page, asked which (move-blocks.ts). */
	moveTo?: () => void;
	/** Whether the heading at `pos` can be folded (heading-fold.ts), and is; null: it cannot. */
	foldAt?: (pos: number) => 'folded' | 'open' | null;
	/** 识别…: the picture at `pos` read by a large model (a formula, text, a table…), what is read put under it. */
	recognize?: (view: EditorView, pos: number) => void;
	/** OCR 成子页面: the PDF the line at `pos` links to (`path` in the article) read into a page under the article. */
	ocr?: (view: EditorView, pos: number, path: string) => void;
	/** Where the lists beside 转换成 and 颜色 are put (block-submenus.ts); without it, 转换成's are in the menu itself. */
	submenus?: BlockSubmenus;
	/** The plugins' blocks: one may hold its own node's menu (a chemistry block's). */
	blocks?: RetainNoteBlock[];
	/**
	 * What the plugins make of links (link-embeds.ts): a line that is only a link turns into them,
	 * and they back into the link (转换成).
	 */
	links?: {
		targets: readonly LinkTarget[];
		turn: (view: EditorView, pos: number, markdown: string) => void;
		back: (view: EditorView, pos: number, url: string) => void;
	};
};

/** Where a paragraph that is one link and nothing else points, whatever the address (a file of the article too). */
function linkedAlone(node: ProseNode): string | null {
	if (node.type.name !== 'paragraph' || !node.childCount) return null;
	const hrefs = new Set<string>();
	node.forEach((child) => hrefs.add(String(child.marks.find((mark) => mark.type.name === 'link')?.attrs.href ?? '')));
	const [href] = hrefs;
	return hrefs.size === 1 && href ? href : null;
}

/** The blocks that are a picture: what 识别 reads. */
const PICTURES = ['image-block', FIGURE_TYPE];

/** The menu's 「问 AI…」, when the RetainNote offers it. */
function askEntry(host: BlockMenuHost): MenuEntry[] {
	const ask = host.ask;
	return ask ? [{ key: 'ask-ai', label: t('AI 改写…'), current: false, danger: false, turn: false, hint: keyHint('Mod-j'), run: () => ask() }] : [];
}

/** What a block is, as 转换成 has it: an item of a list is what its list is (the handle's block is the item). */
function kindOf(node: ProseNode): string {
	if (node.type.name !== 'list_item') return blockKind(node);
	if (node.attrs.checked != null) return 'task';
	return node.attrs.listType === 'ordered' ? 'ordered' : 'bullet';
}

/** What the menu says it is for, over its first entries, as Notion's: the block's kind, or how many are selected. */
function nameOf(view: EditorView, node: ProseNode, pos: number): string {
	const { doc, selection } = view.state;
	const end = pickedEnd(selection);
	if (selection instanceof BlockRangeSelection && (selection.from < pos || end > pos + node.nodeSize)) {
		let count = 0;
		doc.nodesBetween(selection.from, end, (inner, at) => {
			if (!inner.isBlock || at < selection.from || at + inner.nodeSize > end) return true;
			if (inner.type.name === 'bullet_list' || inner.type.name === 'ordered_list') return true;
			count += 1;
			return false;
		});
		if (count > 1) return t('{count} 个块', { count });
	}
	const kind = kindOf(node);
	const turn = blockActionItems(node).find((item) => item.id === `turn-${kind}`);
	if (turn) return turn.label;
	const names: Record<string, string> = { table: t('表格'), [FIGURE_TYPE]: t('图片'), 'image-block': t('图片'), hr: t('分割线'), database: t('数据库'), [COLUMNS_TYPE]: t('分栏') };
	return names[node.type.name] ?? '';
}

/** Whether 转换成 `kind` would change what is selected: a table or a picture is wrapped (a callout, a toggle), never made a heading. */
function turnsTo(view: EditorView, kind: string): boolean {
	const { doc, selection } = view.state;
	const edit = planTurn(doc, selection.from, pickedEnd(selection), kind);
	return edit !== null && !doc.slice(edit.from, edit.to).content.eq(Fragment.from(edit.nodes));
}

function entriesFor(view: EditorView, node: ProseNode, pos: number, host: BlockMenuHost): MenuEntry[] {
	const kind = kindOf(node);
	const becomes = ({ action }: BlockMenuItem) => action.type !== 'turn' || action.kind === kind || turnsTo(view, action.kind);
	const entries = blockActionItems(node).filter(becomes).map((item): MenuEntry => ({
		key: item.id,
		label: item.label,
		current: item.action.type === 'turn' && item.action.kind === kind,
		danger: item.danger,
		turn: item.section === '转换成', // i18n-ignore: group key
		hint: item.shortcut ? keyHint(item.shortcut) : undefined,
		run: (view: EditorView) => dispatchBlockAction(view, item.action),
	}));
	const fold = node.type.name === 'heading' ? host.foldAt?.(pos) : null;
	if (fold) {
		entries.push({ key: 'fold', icon: icon(fold === 'folded' ? actions.chevronsUpDown : actions.chevronsDownUp), label: fold === 'folded' ? t('展开这一节') : t('折叠这一节'), current: false, danger: false, turn: false, run: (view) => toggleFold(view, pos) });
		entries.push({ key: 'focus-section', label: t('只看这一节'), current: false, danger: false, turn: false, run: (view) => focusSection(view, pos) });
	}
	if (node.type.name === 'table') {
		entries.push({ key: 'head-column', label: t('标题列'), current: Boolean(node.attrs.headColumn), danger: false, turn: false, run: (view) => toggleHeadColumn(view, pos) });
		entries.push({ key: 'transpose', label: t('行列互换'), current: false, danger: false, turn: false, run: (view) => transposeTable(view, pos) });
		entries.push({ key: 'fit-widths', label: t('按内容定宽'), current: false, danger: false, turn: false, run: (view) => { fitColumns(view, pos); view.focus(); } });
		if (hasWidths(node)) entries.push({ key: 'even-widths', label: t('列宽平均分'), current: false, danger: false, turn: false, run: (view) => evenWidths(view, pos) });
	}
	if (node.type.name === COLUMNS_TYPE) {
		entries.push({ key: 'free-columns', label: t('取消分栏'), current: false, danger: false, turn: false, run: (view) => dispatchBlockEdit(view, { from: pos, to: pos + node.nodeSize, nodes: columnBlocks(node), cursor: pos + 1 }) });
	}
	// The callout's, or that of the callout a line is in: a line is what the keys select in one.
	const $pos = view.state.doc.resolve(pos);
	const callout = node.type.name === CALLOUT_TYPE ? pos : $pos.parent.type.name === CALLOUT_TYPE ? $pos.before() : null;
	if (callout !== null) {
		entries.push({ key: 'callout-look', label: t('提示块的图标和底色…'), current: false, danger: false, turn: false, run: (view) => openCalloutMenu(view, callout) });
	}
	if (captionable(view, node)) {
		entries.push({ key: 'code-caption', label: codeCaption(node.attrs.meta) ? t('改图注') : t('写图注'), current: false, danger: false, turn: false, run: (view) => writeCaption(view, pos) });
	}
	const split = host.split;
	if (split && node.type.name === 'heading') {
		entries.push({ key: 'split', label: t('转成子页面'), current: false, danger: false, turn: false, run: (view) => split(view, pos) });
	}
	const moveTo = host.moveTo;
	if (moveTo) entries.push({ key: 'move-to', label: t('移到…'), current: false, danger: false, turn: false, run: () => moveTo() });
	// The picture's own (its tools over it have the ones used most).
	for (const act of node.type.name === FIGURE_TYPE ? figureActions(view, pos) : []) {
		entries.push({ key: act.key, icon: icon(act.icon), label: act.label, current: false, danger: false, turn: false, run: () => act.run() });
	}
	const recognize = host.recognize;
	if (recognize && PICTURES.includes(node.type.name) && node.attrs.src) {
		entries.push({ key: 'recognize', label: t('识别…'), current: false, danger: false, turn: false, run: (view) => recognize(view, pos) });
	}
	const ocr = host.ocr;
	// A PDF of the article: a line that is only a link to it (as a PDF dropped in comes in).
	const pdf = /^\.\/(.+\.pdf)$/iu.exec(linkedAlone(node) ?? '')?.[1];
	if (ocr && pdf) entries.push({ key: 'ocr', label: t('OCR 成子页面（PaddleOCR）'), current: false, danger: false, turn: false, run: (view) => ocr(view, pos, decodeURI(pdf)) });
	const shown = pdfLined(node);
	if (shown) {
		entries.push({ key: 'pdf-view', icon: icon(shown.view ? actions.eyeOff : actions.eye), label: shown.view ? t('只显示文件名') : t('直接看 PDF'), current: false, danger: false, turn: false, run: (view) => { showPdf(view, pos, shown.view ? null : { height: null, width: null }); view.focus(); } });
	}
	const links = host.links;
	if (links) {
		const url = onlyLink(node);
		for (const target of url ? targetsFor(url, links.targets) : []) {
			entries.push({ key: `link-${target.node}`, label: target.label, current: false, danger: false, turn: true, run: (view) => links.turn(view, pos, target.markdown(url!)) });
		}
		const made = links.targets.find((target) => target.node === node.type.name);
		const address = made ? blockAddress(node) : null;
		if (made && address) {
			for (const target of targetsFor(address, links.targets)) {
				const current = target.node === node.type.name;
				entries.push({ key: `link-${target.node}`, label: target.label, current, danger: false, turn: true, run: (view) => !current && links.turn(view, pos, target.markdown(address)) });
			}
			entries.push({ key: 'link', label: t('链接'), current: false, danger: false, turn: true, run: (view) => links.back(view, pos, address) });
		}
	}
	const save = host.saveAsFile;
	if (save?.can(node)) {
		entries.push({ key: 'save-file', label: t('另存为文件'), current: false, danger: false, turn: false, run: (view) => save.run(view, pos) });
	}
	// The plugins' blocks may make the menu their own, each given what those before it left (a chemistry block's own
	// menu; 运行 added to code blocks).
	const own = (host.blocks ?? []).flatMap((block) => (block.blockMenu?.nodes.includes(node.type.name) ? [block.blockMenu] : []));
	// A plugin can replace the menu, but copying still belongs to the editor.
	const copy: MenuEntry = {
		key: 'copy-block', label: t('复制块'), current: false, danger: false, turn: false, hint: keyHint('Mod-c'),
		run: (view) => void copyBlock(view, node, pos, host.page?.() ?? null),
	};
	return [copy, ...own.reduce((held, menu) => menu.entries(node, pos, held), entries), ...askEntry(host)];
}

/**
 * The block a menu opens for, selected as a whole when only the caret is in it: the fork's menu leaves a caret there as
 * it is, and what the menu does to the selected blocks (颜色…, 移到…) had none. Words selected stay so (the toolbar's 转换成).
 */
export function selectMenuBlock(view: EditorView, pos: number): void {
	if (!view.state.selection.empty) return;
	const selection = selectBlockForHandle(view.state, pos);
	if (selection) view.dispatch(view.state.tr.setSelection(selection).setMeta('addToHistory', false));
}

/** What a colour looks like, before its name: an A in it, or on it. */
function swatch(name: ColorMark, color: string | null): string {
	const look = color === null ? '' : name === 'text_color' ? `color: var(--note-${color})` : `background: var(--note-${color}-wash)`;
	return `<span class="block-submenu-swatch" style="${look}">A</span>`;
}

/** The editor with the words selected that a colour is for: the blocks picked, a toggle heading's own words and not its section's. */
function coloured(state: EditorState): EditorState {
	const { selection } = state;
	const end = pickedEnd(selection);
	return end === selection.to ? state : state.apply(state.tr.setSelection(TextSelection.between(state.doc.resolve(selection.from), state.doc.resolve(end))));
}

/** 颜色 ›: the words' colour, then what is under them, for all of the selected blocks' words, which stay selected. */
function colorLists(view: EditorView): SubmenuGroup[] {
	const list = (name: ColorMark, label: string, none: string): SubmenuGroup => {
		const chosen = colorInSelection(coloured(view.state), name);
		return {
			label,
			entries: [null, ...COLOR_NAMES].map((color) => ({
				key: `${name}-${color ?? 'none'}`,
				label: color === null ? none : name === 'text_color' ? colorLabel(color) : t('{color}背景', { color: colorLabel(color) }),
				icon: swatch(name, color),
				current: color === null ? !chosen : chosen === color,
				run: (at) => {
					const { selection } = at.state;
					const made = setColor(coloured(at.state), name, color);
					rememberColor(name, color);
					if (!made) return;
					const tr = at.state.tr;
					for (const step of made.steps) tr.step(step);
					at.dispatch(tr.setSelection(selection.map(tr.doc, tr.mapping)));
				},
			})),
		};
	};
	return [list('text_color', t('文字颜色'), t('默认颜色')), list('highlight', t('背景颜色'), t('无背景'))];
}

/** The keys of what is done with a block whatever it is, in the menu's order; the others, the block's own, before them. */
const COMMON = ['copy-block', 'duplicate', 'move-to', 'move-up', 'move-down'];

/** Asked for by the toolbar's 「正文 ⌄」: the menu now built holds what the block can become and nothing else. */
let onlyTurns = false;

/**
 * What a block's menu holds, opened from the drag handle, a right click on the block or a plugin block's ⋯ button; a
 * plugin's block holds its own. As Notion orders it: what the block is, 转换成 and 颜色 (their lists beside them), what
 * only its kind has, what is done with any block (复制, 移到…, 删除), then the AI.
 */
export function buildBlockMenu(builder: BlockMenuBuilder, { view, node, pos }: { view: EditorView; node: ProseNode; pos: number }, host: BlockMenuHost = {}): void {
	const entries = entriesFor(view, node, pos, host);
	const turns = entries.filter((entry) => entry.turn);
	const put = (key: string, label: string, held: MenuEntry[]) => {
		if (!held.length) return;
		const added = builder.addGroup(key, label);
		for (const entry of held) {
			added.addItem(entry.key, {
				label: entry.label,
				icon: iconOf(entry),
				current: entry.current,
				danger: entry.danger,
				hint: entry.hint,
				onRun: (ctx) => entry.run(ctx.get(editorViewCtx)),
			});
		}
	};
	const submenus = host.submenus;
	if (onlyTurns || !submenus) {
		submenus?.set({});
		put('turn', t('转换成'), turns);
		if (onlyTurns) return;
	} else {
		const lists: Record<string, SubmenuGroup[]> = {};
		if (turns.length) lists['turn-into'] = [{ label: '', entries: turns.map((entry) => ({ ...entry, current: entry.current ?? false, icon: iconOf(entry) })) }];
		if (canColor(node)) lists.color = colorLists(view);
		submenus.set(lists);
		const opens = (key: string, label: string, drawn: Drawing): MenuEntry[] => (lists[key] ? [{ key, label, icon: icon(drawn), run: () => {} }] : []);
		put('kind', nameOf(view, node, pos), [...opens('turn-into', t('转换成'), icons.turnInto), ...opens('color', t('颜色'), icons.colour)]);
	}
	const rest = entries.filter((entry) => !entry.turn && !entry.danger && entry.key !== 'ask-ai');
	put('own', '', rest.filter((entry) => !COMMON.includes(entry.key)));
	put('actions', '', [...COMMON.flatMap((key) => rest.find((entry) => entry.key === key) ?? []), ...entries.filter((entry) => entry.danger)]);
	put('ask', '', entries.filter((entry) => entry.key === 'ask-ai'));
}

/** Crepe's toolbar builder, as much of it as is used here (`text`: words after the icon, the fork's). */
type ToolbarGroup = { addItem: (key: string, item: { icon: string; label?: string; text?: (ctx: Ctx) => string; active: (ctx: Ctx) => boolean; onRun?: (ctx: Ctx) => void }) => unknown };
type ToolbarBuilder = {
	addGroup: (key: string, label: string) => ToolbarGroup;
	getGroup: (key: string) => ToolbarGroup;
	build: () => unknown[];
};

/** Marks the icon, so its button is found by it, whatever the button is labelled. */
const TURN_MARK = 'data-retainnote-turn';

/** What the block the selection starts in is (正文, 标题 1, 引用…), as its menu's 转换成 marks it. */
function kindOfSelected(ctx: Ctx): string {
	const view = ctx.get(editorViewCtx);
	const target = blockAt(view.state.doc, view.state.selection.from);
	const current = target ? blockActionItems(target.node).find((item) => item.section === '转换成' && item.current) : undefined; // i18n-ignore: group key
	return current?.label ?? t('正文');
}

/**
 * Notion's「正文 ›」at the top of the toolbar over selected text: what the
 * block the selection starts in is; clicked, what it can become, under it.
 */
export function buildToolbarTurn(builder: ToolbarBuilder): void {
	builder.addGroup('turn', t('转换成')).addItem('turn-into', {
		icon: markup(icons.text, { attrs: TURN_MARK }),
		label: t('转换成'),
		text: kindOfSelected,
		active: () => false,
		onRun: (ctx) => {
			const view = ctx.get(editorViewCtx);
			const target = blockAt(view.state.doc, view.state.selection.from);
			const button = document.querySelector(`.milkdown-toolbar [${TURN_MARK}]`)?.closest<HTMLElement>('button');
			if (!target || !button) return;
			// Where the button is now: the toolbar goes as the menu takes the keys, before the menu is placed.
			const { left, top, width, height } = button.getBoundingClientRect();
			const anchor = pointerAnchor(left, top);
			Object.assign(anchor.style, { width: `${width}px`, height: `${height}px` });
			onlyTurns = true;
			ctx.get(blockMenuAPI.key).toggle(target.pos, anchor, 'below');
			onlyTurns = false;
		},
	});
	const groups = builder.build();
	groups.unshift(...groups.splice(-1));
}

/** The marks 清除格式 takes off: how the words are set, not where they link to. */
const FORMATTING = ['strong', 'emphasis', 'strike_through', 'inlineCode', ...INLINE_MARK_NAMES];

/** 清除格式 after the toolbar's others (Notion's Tx): bold, italic, strikethrough, code, highlight and the rest taken off what is selected. */
export function buildToolbarClear(builder: ToolbarBuilder): void {
	builder.getGroup('function').addItem('clear-format', {
		icon: markup(icons.clearFormat),
		label: t('清除格式'),
		active: () => false,
		onRun: (ctx) => {
			const view = ctx.get(editorViewCtx);
			const { from, to } = view.state.selection;
			const tr = view.state.tr;
			for (const name of FORMATTING) {
				const type = view.state.schema.marks[name];
				if (type) tr.removeMark(from, to, type);
			}
			if (tr.docChanged) view.dispatch(tr);
		},
	});
}

/**
 * 复制 in the toolbar over selected text: copied as ⌘C copies it (its Markdown, HTML with formulas as MathML, the
 * RetainNote's own kind: clipboard/serializer.ts, paste-files.ts), the button a check and 已复制 a moment, no toast.
 */
export function buildToolbarCopy(builder: ToolbarBuilder): void {
	builder.getGroup('function').addItem('copy', {
		icon: markup(actions.copy),
		label: t('复制'),
		active: () => false,
		onRun: (ctx) => {
			const view = ctx.get(editorViewCtx);
			if (view.state.selection.empty) return;
			view.focus();
			let copied = false;
			try {
				copied = document.execCommand('copy');
			} catch {
				copied = false;
			}
			const button = document.querySelector<HTMLElement>('.milkdown-toolbar [data-toolbar-item="copy"]');
			if (copied && button) showCopied(button);
		},
	});
}

/** 「AI 改写」 at the foot of the toolbar over selected text, in words, as Notion's 「Edit with AI」. */
export function buildToolbarAsk(builder: ToolbarBuilder, ask: () => void): void {
	builder.addGroup('ask', 'AI').addItem('ask-ai', { icon: markup(objects.sparkles), label: t('AI 改写'), text: () => t('AI 改写'), active: () => false, onRun: () => ask() });
}

export const writingKeymap = $prose(() =>
	keymap({
		Enter: headingEnter,
		// ↑ on the first line of the first block (anywhere on it, not only at its start): the title.
		ArrowUp: (state, _dispatch, view) => {
			if (!focusTitle) return false;
			const selection = state.selection;
			if (!(selection instanceof TextSelection) || !selection.empty) return false;
			if (selection.$from.start() !== TextSelection.atStart(state.doc).$from.start()) return false;
			if (selection.from !== TextSelection.atStart(state.doc).from && !view?.endOfTextblock('up')) return false;
			focusTitle();
			return true;
		},
	}),
);

/** How blocks are selected, written in and left: the margin's drag (in the box that scrolls the editor: `range`), keys. */
export const blockFeelPlugins = (range: BlockRangeOptions) => [blockRangePlugin(range), writingKeymap, paragraphBreakPlugin, blockEdgePlugin];
