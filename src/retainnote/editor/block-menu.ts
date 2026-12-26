import { blockMenuAPI } from '@milkdown/crepe/feature/block-edit';
import { editorViewCtx } from '@milkdown/kit/core';
import { showCopied } from '../ai/panel/copy-button';
import type { Ctx } from '@milkdown/kit/ctx';
import { keymap } from '@milkdown/prose/keymap';
import { TextSelection } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';
import type { Node as ProseNode } from 'prosemirror-model';

import { blockActionItems, headingEnter, keyHint, planBlockEdit, planTurn, type BlockAction, type BlockEdit } from '@blog/editor-kit/blocks/block-actions.ts';
import { blockEdgePlugin } from '@blog/editor-kit/blocks/block-edges.ts';
import { duplicateBlocks, moveBlocks } from '@blog/editor-kit/blocks/block-keys.ts';
import { BlockRangeSelection, blockRangeKey, coveredRange, selectBlockForHandle } from '@blog/editor-kit/blocks/block-range.ts';
import { blockRangePlugin, type BlockRangeOptions } from '@blog/editor-kit/blocks/block-range-drag.ts';
import { paragraphBreakPlugin } from '@blog/editor-kit/blocks/paragraph-breaks.ts';
import { FIGURE_TYPE } from './figure-block.ts';
import { copyBlock } from './paste-files.ts';
import { blockAddress, onlyLink, targetsFor, type LinkTarget } from './link-embeds.ts';
import type { BlockMenuEntry, RetainNoteBlock } from '@blog/kernel/retainnote.ts';
import { blockAt } from '@blog/editor-kit/blocks/block-at.ts';
import { t } from '@blog/i18n/index.mjs';
import { canColor, openBlockColors } from '@blog/editor-kit/color-marks.ts';
import { INLINE_MARK_NAMES } from '@blog/editor-kit/inline-marks.ts';
import { focusSection, toggleFold } from '@blog/editor-kit/blocks/heading-fold.ts';
import { evenWidths, hasWidths, transposeTable } from '@blog/editor-kit/blocks/table-actions.ts';

let focusTitle: (() => void) | null = null;

/** ArrowUp at the start of the document moves into the title field. */
export function bindTitleFocus(handler: () => void): void {
	focusTitle = handler;
}

function dispatchBlockEdit(view: EditorView, edit: BlockEdit): void {
	let tr = view.state.tr;
	tr = edit.nodes.length ? tr.replaceWith(edit.from, edit.to, edit.nodes) : tr.delete(edit.from, edit.to);
	const cursor = Math.max(0, Math.min(edit.cursor, tr.doc.content.size));
	tr = tr.setSelection(TextSelection.near(tr.doc.resolve(cursor))).scrollIntoView();
	view.dispatch(tr);
	view.focus();
}

export function dispatchBlockAction(view: EditorView, action: BlockAction): void {
	if (action.type === 'turn') {
		// What is selected turns: several blocks, or the items of a list.
		const { from, to } = view.state.selection;
		const edit = planTurn(view.state.doc, from, to, action.kind);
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
	// Several blocks selected: all of them are deleted or copied, not the first.
	const { selection } = view.state;
	if (selection instanceof BlockRangeSelection && coveredRange(view.state.doc, selection.from, selection.to).to > target.pos + target.node.nodeSize) {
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

type MenuEntry = BlockMenuEntry;


/** Crepe's block menu builder (the Milkdown fork), as much of it as is used here. */
export type BlockMenuBuilder = {
	addGroup: (
		key: string,
		label: string,
	) => {
		addItem: (
			key: string,
			item: { label: string; current?: boolean; danger?: boolean; hint?: string; onRun: (ctx: Ctx) => void },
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

function entriesFor(node: ProseNode, pos: number, host: BlockMenuHost): MenuEntry[] {
	const entries = blockActionItems(node).map((item): MenuEntry => ({
		key: item.id,
		label: item.label,
		current: item.current,
		danger: item.danger,
		turn: item.section === '转换成', // i18n-ignore: group key
		hint: item.shortcut ? keyHint(item.shortcut) : undefined,
		run: (view: EditorView) => dispatchBlockAction(view, item.action),
	}));
	const fold = node.type.name === 'heading' ? host.foldAt?.(pos) : null;
	if (fold) {
		entries.push({ key: 'fold', label: fold === 'folded' ? t('展开这一节') : t('折叠这一节'), current: false, danger: false, turn: false, run: (view) => toggleFold(view, pos) });
		entries.push({ key: 'focus-section', label: t('只看这一节'), current: false, danger: false, turn: false, run: (view) => focusSection(view, pos) });
	}
	if (node.type.name === 'table') {
		entries.push({ key: 'transpose', label: t('行列互换'), current: false, danger: false, turn: false, run: (view) => transposeTable(view, pos) });
		if (hasWidths(node)) entries.push({ key: 'even-widths', label: t('列宽平均分'), current: false, danger: false, turn: false, run: (view) => evenWidths(view, pos) });
	}
	const split = host.split;
	if (split && node.type.name === 'heading') {
		entries.push({ key: 'split', label: t('转成子页面'), current: false, danger: false, turn: false, run: (view) => split(view, pos) });
	}
	const moveTo = host.moveTo;
	if (moveTo) entries.push({ key: 'move-to', label: t('移到…'), current: false, danger: false, turn: false, run: () => moveTo() });
	if (canColor(node)) entries.push({ key: 'color', label: t('颜色…'), current: false, danger: false, turn: false, run: (view) => openBlockColors(view, pos) });
	const recognize = host.recognize;
	if (recognize && PICTURES.includes(node.type.name) && node.attrs.src) {
		entries.push({ key: 'recognize', label: t('识别…'), current: false, danger: false, turn: false, run: (view) => recognize(view, pos) });
	}
	const ocr = host.ocr;
	// A PDF of the article: a line that is only a link to it (as a PDF dropped in comes in).
	const pdf = /^\.\/(.+\.pdf)$/iu.exec(linkedAlone(node) ?? '')?.[1];
	if (ocr && pdf) entries.push({ key: 'ocr', label: t('OCR 成子页面（PaddleOCR）'), current: false, danger: false, turn: false, run: (view) => ocr(view, pos, decodeURI(pdf)) });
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

/**
 * What a block's menu holds, opened from the drag handle (or a plugin
 * block's ⋯ button): duplicate it, turn it into another kind, delete it;
 * save a code block as a file; a plugin's block holds its own.
 */
export function buildBlockMenu(builder: BlockMenuBuilder, { node, pos }: { node: ProseNode; pos: number }, host: BlockMenuHost = {}): void {
	const entries = entriesFor(node, pos, host);
	// As Notion orders it: what is done to the block first, then the long list of what it can become.
	const groups = [
		{ key: 'actions', label: '', entries: entries.filter((entry) => !entry.turn && !entry.danger) },
		{ key: 'remove', label: '', entries: entries.filter((entry) => entry.danger) },
		{ key: 'turn', label: t('转换成'), entries: entries.filter((entry) => entry.turn) },
	];
	for (const group of groups) {
		if (!group.entries.length) continue;
		const added = builder.addGroup(group.key, group.label);
		for (const entry of group.entries) {
			added.addItem(entry.key, {
				label: entry.label,
				current: entry.current,
				danger: entry.danger,
				hint: entry.hint,
				onRun: (ctx) => entry.run(ctx.get(editorViewCtx)),
			});
		}
	}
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
const TURN_ICON =
	`<svg ${TURN_MARK} xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M4 6h10v2h-4v11H8V8H4z"/><path d="M15 12h6l-3 3.5z"/></svg>`;

/** What the block the selection starts in is (正文, 标题 1, 引用…), as its menu's 转换成 marks it. */
function kindOfSelected(ctx: Ctx): string {
	const view = ctx.get(editorViewCtx);
	const target = blockAt(view.state.doc, view.state.selection.from);
	const current = target ? blockActionItems(target.node).find((item) => item.section === '转换成' && item.current) : undefined; // i18n-ignore: group key
	return current?.label ?? t('正文');
}

/**
 * Notion's「正文 ›」at the top of the toolbar over selected text: what the
 * block the selection starts in is; clicked, its block menu, next to it.
 */
export function buildToolbarTurn(builder: ToolbarBuilder): void {
	builder.addGroup('turn', t('转换成')).addItem('turn-into', {
		icon: TURN_ICON,
		label: t('转换成'),
		text: kindOfSelected,
		active: () => false,
		onRun: (ctx) => {
			const view = ctx.get(editorViewCtx);
			const target = blockAt(view.state.doc, view.state.selection.from);
			const button = document.querySelector(`.milkdown-toolbar [${TURN_MARK}]`)?.closest<HTMLElement>('button');
			if (target && button) ctx.get(blockMenuAPI.key).toggle(target.pos, button, 'below');
		},
	});
	const groups = builder.build();
	groups.unshift(...groups.splice(-1));
}

const ASK_ICON =
	'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M11 3l1.9 5.1L18 10l-5.1 1.9L11 17l-1.9-5.1L4 10l5.1-1.9z"/><path d="M18.5 14l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z"/></svg>';

const COPY_ICON =
	'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path style="fill: none" d="M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2z"/><path style="fill: none" d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>';

const CLEAR_ICON =
	'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7V4h16v3"/><path d="M5 20h6"/><path d="M13 4 8 20"/><path d="m15 15 5 5"/><path d="m20 15-5 5"/></svg>';
/** The marks 清除格式 takes off: how the words are set, not where they link to. */
const FORMATTING = ['strong', 'emphasis', 'strike_through', 'inlineCode', ...INLINE_MARK_NAMES];

/** 清除格式 after the toolbar's others (Notion's Tx): bold, italic, strikethrough, code, highlight and the rest taken off what is selected. */
export function buildToolbarClear(builder: ToolbarBuilder): void {
	builder.getGroup('function').addItem('clear-format', {
		icon: CLEAR_ICON,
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
		icon: COPY_ICON,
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
	builder.addGroup('ask', 'AI').addItem('ask-ai', { icon: ASK_ICON, label: t('AI 改写'), text: () => t('AI 改写'), active: () => false, onRun: () => ask() });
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
