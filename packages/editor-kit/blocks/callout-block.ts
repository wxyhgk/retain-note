// From Ramet: packages/web/src/editor/callout.ts (the head: icon to pick the kind, the title typed in place, the arrow of
// one that folds), packages/web/src/editor/fold-state.ts (folded on this screen only)
import type { Ctx, MilkdownPlugin } from '@milkdown/ctx';
import { SchemaReady, nodeViewCtx } from '@milkdown/kit/core';
import type { Node as ProseNode } from '@milkdown/prose/model';
import { Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction } from '@milkdown/prose/state';
import { Decoration, DecorationSet, type EditorView, type NodeView, type NodeViewConstructor, type ViewMutationRecord } from '@milkdown/prose/view';
import { $nodeSchema, $prose, $remark } from '@milkdown/utils';

import { CALLOUT_KINDS, CALLOUT_ORDER, calloutType, groupCallouts, writeCallout, type CalloutFold, type CalloutKind } from '@blog/markdown/callouts/callouts.mjs';
import { t } from '@blog/i18n/index.mjs';

import { registerContainer } from './containers.ts';

/** A callout's kind as the RetainNote names it (CALLOUT_KINDS' labels are the blog's, written into its pages). */
export function calloutName(kind: CalloutKind): string {
	return {
		note: t('说明'),
		tip: t('提示'),
		important: t('重要'),
		warning: t('警告'),
		caution: t('小心'),
		abstract: t('摘要'),
		info: t('信息'),
		todo: t('待办'),
		success: t('成功'),
		question: t('问题'),
		failure: t('失败'),
		danger: t('危险'),
		bug: t('缺陷'),
		example: t('示例'),
		quote: t('引述'),
	}[kind];
}

/**
 * Callouts as the blog shows them (`@blog/markdown/callouts/`): `> [!TIP]` opens as a tinted box with its icon, which
 * a click opens a menu on (its kind, a title, whether it folds), and is written back the same way. GitHub's five kinds
 * and Obsidian's, a title on the marker's line typed in place, and Obsidian's `+` / `-` (it folds: open or shut to
 * begin with). Their look is `@blog/markdown/callouts/callouts.css`, which the page loads.
 *
 * Folded or not on this screen is the reader's, as a heading folded is (heading-fold.ts): the file says only whether it
 * folds and how it starts (`+`, `-`); a fold the other way is kept by the page round the editor (`calloutFolds`,
 * `foldCallouts`: the RetainNote keeps them in this browser), never written into the article.
 */

export const CALLOUT_TYPE = 'callout';

// Holds blocks as a quote does; 转换成 wraps blocks in a 提示 (containers.ts).
registerContainer({ name: CALLOUT_TYPE, holds: 'stack', liftsAtStart: true, keepsEmptyLines: true, wraps: { label: t('提示块'), attrs: { kind: 'tip' } } });

type MdastNode = { type: string; kind?: string; written?: string; fold?: CalloutFold; title?: string; gap?: boolean; children?: MdastNode[] };
type RemarkPlugin = ReturnType<Parameters<typeof $remark>[1]>;

/** The kind a callout's `kind` attribute is drawn as (an alias as its kind, one not known as a note). */
const typeOf = (node: ProseNode): CalloutKind => calloutType(node.attrs.kind) ?? 'note';
const foldOf = (node: ProseNode): CalloutFold => (node.attrs.fold === '+' || node.attrs.fold === '-' ? node.attrs.fold : '');
const titleOf = (node: ProseNode): string => (typeof node.attrs.title === 'string' ? node.attrs.title : '');

export const calloutRemark = $remark('article-callouts', () => function (this: { data(): Record<string, unknown> }) {
	const data = this.data();
	const extensions = (data.toMarkdownExtensions ??= []) as unknown[];
	extensions.push({ handlers: { callout: writeCallout } });
	return (tree: MdastNode, file?: unknown) => groupCallouts(tree, file === undefined ? undefined : String(file));
} as unknown as RemarkPlugin);

export const calloutSchema = $nodeSchema(CALLOUT_TYPE, () => ({
	group: 'block',
	content: 'block+',
	defining: true,
	attrs: { kind: { default: 'note' }, written: { default: '' }, fold: { default: '' }, title: { default: '' }, gap: { default: false } },
	parseDOM: [
		{
			tag: 'aside.callout',
			contentElement: '.callout-body',
			getAttrs: (dom) => {
				const { kind, fold, title } = (dom as HTMLElement).dataset;
				return { kind: kind ?? 'note', fold: fold === '+' || fold === '-' ? fold : '', title: title ?? '' };
			},
		},
	],
	toDOM: (node) => {
		const kind = typeOf(node);
		const title = titleOf(node);
		return [
			'aside',
			{ class: `callout callout-${kind}`, 'data-kind': node.attrs.kind, 'data-fold': foldOf(node), 'data-title': title },
			['span', { class: 'callout-icon', contenteditable: 'false' }, CALLOUT_KINDS[kind].icon],
			['div', { class: 'callout-body' }, 0],
		];
	},
	parseMarkdown: {
		match: (node) => node.type === 'callout',
		runner: (state, node, type) => {
			const callout = node as MdastNode;
			state.openNode(type, { kind: callout.kind ?? 'note', written: callout.written ?? '', fold: callout.fold ?? '', title: callout.title ?? '', gap: Boolean(callout.gap) });
			state.next(node.children);
			state.closeNode();
		},
	},
	toMarkdown: {
		match: (node) => node.type.name === CALLOUT_TYPE,
		runner: (state, node) => {
			state.openNode('callout', undefined, { kind: node.attrs.kind, written: node.attrs.written, fold: foldOf(node), title: titleOf(node), gap: node.attrs.gap });
			state.next(node.content);
			state.closeNode();
		},
	},
}));

/* Folded on this screen: the callouts folded the other way than their mark says, as decorations that move with them. */

type FoldMeta = { flip?: number; clear?: number; flips?: number[] };
export const calloutFoldKey = new PluginKey<DecorationSet>('callout-fold');

function flipAt(set: DecorationSet, pos: number): Decoration | undefined {
	return set.find(pos, pos + 1, (spec) => spec.calloutFlip === true).find((deco) => deco.from === pos);
}

/** Whether the callout at `pos` is folded now: it folds, and is shut as its mark says (`-`) unless turned the other way. */
export function calloutFolded(state: EditorState, pos: number): boolean {
	const node = state.doc.nodeAt(pos);
	if (!node || node.type.name !== CALLOUT_TYPE || !foldOf(node)) return false;
	const flipped = Boolean(flipAt(calloutFoldKey.getState(state) ?? DecorationSet.empty, pos));
	return (foldOf(node) === '-') !== flipped;
}

/** The step that folds or unfolds the callout at `pos` (on this screen: nothing in the article changes). */
export function foldCallout(state: EditorState, pos: number): Transaction {
	return state.tr.setMeta(calloutFoldKey, { flip: pos } satisfies FoldMeta).setMeta('addToHistory', false);
}

function flipDeco(doc: ProseNode, pos: number): Decoration | null {
	const node = doc.nodeAt(pos);
	return node && node.type.name === CALLOUT_TYPE ? Decoration.node(pos, pos + node.nodeSize, {}, { calloutFlip: true }) : null;
}

const calloutFoldPlugin = new Plugin<DecorationSet>({
	key: calloutFoldKey,
	state: {
		init: () => DecorationSet.empty,
		apply(tr, set, _before, after) {
			let next = set.map(tr.mapping, tr.doc);
			const meta = tr.getMeta(calloutFoldKey) as FoldMeta | undefined;
			if (meta?.flips) {
				next = DecorationSet.create(tr.doc, meta.flips.map((pos) => flipDeco(tr.doc, pos)).filter((deco): deco is Decoration => deco !== null));
			}
			const at = meta?.flip ?? meta?.clear;
			if (at !== undefined) {
				const was = flipAt(next, at);
				if (was) next = next.remove([was]);
				const deco = meta?.flip !== undefined && !was ? flipDeco(tr.doc, at) : null;
				if (deco) next = next.add(tr.doc, [deco]);
			}
			// The caret gone in where it is folded away (a search, ↑↓): it is unfolded.
			if (tr.selectionSet || tr.docChanged) {
				const { $head } = after.selection;
				for (let depth = $head.depth; depth > 0; depth -= 1) {
					const node = $head.node(depth);
					if (node.type.name !== CALLOUT_TYPE || !foldOf(node)) continue;
					const pos = $head.before(depth);
					const flipped = flipAt(next, pos);
					if ((foldOf(node) === '-') === Boolean(flipped)) continue;
					if (flipped) next = next.remove([flipped]);
					else {
						const deco = flipDeco(tr.doc, pos);
						if (deco) next = next.add(tr.doc, [deco]);
					}
				}
			}
			return next;
		},
	},
	props: {
		// Besides the folds: the callouts the caret is in (`has-caret`), whose empty blocks are shown to be written in.
		decorations: (state) => {
			const folds = calloutFoldKey.getState(state) ?? DecorationSet.empty;
			const { $head } = state.selection;
			const holding: Decoration[] = [];
			for (let depth = $head.depth; depth > 0; depth -= 1) {
				const node = $head.node(depth);
				if (node.type.name === CALLOUT_TYPE) holding.push(Decoration.node($head.before(depth), $head.after(depth), { class: 'has-caret' }));
			}
			return holding.length ? folds.add(state.doc, holding) : folds;
		},
	},
});

/** What a callout is known by, to fold it again when the article is opened again: its kind and title, and which of those. */
function calloutKeys(doc: ProseNode): Array<{ pos: number; node: ProseNode; key: string }> {
	const seen = new Map<string, number>();
	const found: Array<{ pos: number; node: ProseNode; key: string }> = [];
	doc.descendants((node, pos) => {
		if (node.isTextblock) return false;
		if (node.type.name !== CALLOUT_TYPE) return true;
		const name = `${String(node.attrs.kind).toLowerCase()}:${titleOf(node)}`;
		const count = seen.get(name) ?? 0;
		seen.set(name, count + 1);
		found.push({ pos, node, key: `${name}#${count}` });
		return true;
	});
	return found;
}

/** The callouts folded the other way than their mark says, by what they are known by: folded (true) or open. */
export function calloutFolds(state: EditorState): Record<string, boolean> {
	const set = calloutFoldKey.getState(state);
	if (!set || set === DecorationSet.empty) return {};
	const kept: Record<string, boolean> = {};
	for (const { pos, node, key } of calloutKeys(state.doc)) {
		if (foldOf(node) && flipAt(set, pos)) kept[key] = calloutFolded(state, pos);
	}
	return kept;
}

/** The callouts kept folded (or open) on this screen, so again: those still there, that still fold. */
export function foldCallouts(view: EditorView, kept: Readonly<Record<string, boolean>>): void {
	const keys = Object.keys(kept);
	const set = calloutFoldKey.getState(view.state);
	if (!keys.length && (!set || set === DecorationSet.empty)) return;
	const flips = calloutKeys(view.state.doc)
		.filter(({ node, key }) => foldOf(node) && typeof kept[key] === 'boolean' && kept[key] !== (foldOf(node) === '-'))
		.map(({ pos }) => pos);
	view.dispatch(view.state.tr.setMeta(calloutFoldKey, { flips } satisfies FoldMeta).setMeta('addToHistory', false));
}

/* The menu of the icon: the kind, a title, whether it folds. */

let openMenu: { close(): void; owner: CalloutView } | null = null;

function menuButton(label: string, current: boolean, run: () => void, icon?: string): HTMLButtonElement {
	const button = document.createElement('button');
	button.type = 'button';
	button.className = 'callout-menu-item';
	button.setAttribute('aria-pressed', String(current));
	if (icon) {
		const face = document.createElement('span');
		face.className = 'callout-menu-icon';
		face.textContent = icon;
		button.append(face);
	}
	button.append(label);
	button.addEventListener('click', run);
	return button;
}

class CalloutView implements NodeView {
	readonly dom: HTMLElement;
	readonly contentDOM: HTMLElement;
	private node: ProseNode;
	private readonly view: EditorView;
	private readonly getPos: () => number | undefined;
	private readonly icon: HTMLElement;
	private readonly head: HTMLElement;
	private readonly title: HTMLInputElement;
	private readonly arrow: HTMLButtonElement;
	private flipped: boolean;
	/** The title shown though empty: asked for from the menu, or being typed. */
	private titleWanted = false;

	constructor(node: ProseNode, view: EditorView, getPos: () => number | undefined, decorations: readonly Decoration[]) {
		this.node = node;
		this.view = view;
		this.getPos = getPos;
		this.flipped = decorations.some((deco) => deco.spec.calloutFlip === true);
		this.dom = document.createElement('aside');
		this.icon = document.createElement('span');
		this.icon.className = 'callout-icon';
		this.icon.contentEditable = 'false';
		this.icon.setAttribute('role', 'button');
		this.icon.addEventListener('mousedown', (event) => {
			event.preventDefault();
			if (this.view.editable) this.toggleMenu();
		});
		const main = document.createElement('div');
		main.className = 'callout-main';
		this.head = document.createElement('div');
		this.head.className = 'callout-head';
		this.head.contentEditable = 'false';
		this.title = document.createElement('input');
		this.title.className = 'callout-title';
		this.title.spellcheck = false;
		this.title.setAttribute('aria-label', t('提示块的标题'));
		this.title.addEventListener('input', () => this.setAttrs({ title: this.title.value }));
		this.title.addEventListener('keydown', this.onTitleKey);
		this.title.addEventListener('blur', () => {
			this.titleWanted = false;
			// Spaces round it, or none typed: as it will be written.
			const trimmed = this.title.value.trim();
			if (trimmed !== titleOf(this.node)) this.setAttrs({ title: trimmed });
			this.draw();
		});
		this.arrow = document.createElement('button');
		this.arrow.type = 'button';
		this.arrow.className = 'callout-fold';
		// A chevron, turned down while open (blocks.css).
		this.arrow.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path fill="none" stroke-linecap="butt" stroke-linejoin="miter" d="M9 6 15 12 9 18"/></svg>';
		this.arrow.addEventListener('mousedown', (event) => event.preventDefault());
		this.arrow.addEventListener('click', () => {
			const pos = this.getPos();
			if (pos !== undefined) this.view.dispatch(foldCallout(this.view.state, pos));
		});
		this.head.append(this.title, this.arrow);
		this.contentDOM = document.createElement('div');
		this.contentDOM.className = 'callout-body';
		main.append(this.head, this.contentDOM);
		this.dom.append(this.icon, main);
		// A titled one with nothing in it yet shows its title only: a press on it, off the title, the icon and the
		// arrow (its edge, below the title), puts the caret in it to write.
		this.dom.addEventListener('mousedown', (event) => {
			const target = event.target as Element | null;
			if (!this.dom.classList.contains('is-empty-body') || this.dom.classList.contains('has-caret') || !this.view.editable) return;
			if (!target || target.closest('input, button, .callout-icon') || this.contentDOM.contains(target)) return;
			const pos = this.getPos();
			if (pos === undefined) return;
			event.preventDefault();
			const { state } = this.view;
			this.view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(pos + 1), 1)));
			this.view.focus();
		});
		this.draw();
	}

	update(node: ProseNode, decorations: readonly Decoration[]): boolean {
		if (node.type !== this.node.type) return false;
		this.node = node;
		this.flipped = decorations.some((deco) => deco.spec.calloutFlip === true);
		this.draw();
		return true;
	}

	/** The icon, the title and the arrow are the callout's own. */
	stopEvent(event: Event): boolean {
		const target = event.target as Node | null;
		return Boolean(target && (this.head.contains(target) || this.icon.contains(target)));
	}

	ignoreMutation(mutation: ViewMutationRecord): boolean {
		if (mutation.type === 'selection') return false;
		return !this.contentDOM.contains(mutation.target) || (mutation.target === this.contentDOM && mutation.type === 'attributes');
	}

	destroy(): void {
		if (openMenu?.owner === this) openMenu.close();
	}

	private get folded(): boolean {
		const fold = foldOf(this.node);
		return fold !== '' && (fold === '-') !== this.flipped;
	}

	private draw(): void {
		const kind = typeOf(this.node);
		const fold = foldOf(this.node);
		const title = titleOf(this.node);
		const name = calloutName(kind);
		// Classes the editor puts on it (a decoration's: blocks selected) are left as they are: only its kind's changed.
		for (const name of [...this.dom.classList]) if (name.startsWith('callout-') && name !== `callout-${kind}`) this.dom.classList.remove(name);
		this.dom.classList.add('callout', `callout-${kind}`);
		this.dom.classList.toggle('is-folded', this.folded);
		const first = this.node.firstChild;
		this.dom.classList.toggle('is-empty-body', this.node.childCount === 1 && Boolean(first?.isTextblock) && first!.content.size === 0);
		this.dom.classList.toggle('has-head', Boolean(title || fold || this.titleWanted || document.activeElement === this.title));
		this.dom.dataset.kind = String(this.node.attrs.kind);
		this.dom.dataset.fold = fold;
		this.icon.textContent = CALLOUT_KINDS[kind].icon;
		const tip = this.view.editable ? t('{label}：点击换类型、加标题、设折叠', { label: name }) : name;
		this.icon.title = tip;
		this.icon.setAttribute('aria-label', tip);
		this.title.placeholder = name;
		this.title.readOnly = !this.view.editable;
		if (document.activeElement !== this.title && this.title.value !== title) this.title.value = title;
		this.arrow.hidden = !fold;
		this.arrow.setAttribute('aria-expanded', String(!this.folded));
		this.arrow.setAttribute('aria-label', this.folded ? t('展开') : t('折叠'));
	}

	private setAttrs(patch: Record<string, unknown>): void {
		const pos = this.getPos();
		if (pos === undefined || !this.view.editable) return;
		const current = this.view.state.doc.nodeAt(pos);
		if (!current || current.type !== this.node.type) return;
		const tr = this.view.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, ...patch });
		// How it starts changed: folded as the new mark says, on this screen too.
		if ('fold' in patch) tr.setMeta(calloutFoldKey, { clear: pos } satisfies FoldMeta);
		this.view.dispatch(tr);
	}

	/** Shows the title, empty, and puts the caret in it. */
	focusTitle(): void {
		this.titleWanted = true;
		this.draw();
		this.title.focus();
	}

	private onTitleKey = (event: KeyboardEvent): void => {
		if (event.isComposing) return;
		const pos = this.getPos();
		if (pos === undefined) return;
		if (event.key === 'ArrowUp') {
			event.preventDefault();
			const { state } = this.view;
			this.view.dispatch(state.tr.setSelection(Selection.near(state.doc.resolve(pos), -1)).scrollIntoView());
			this.view.focus();
			return;
		}
		if (event.key === 'Escape') {
			event.preventDefault();
			this.view.focus();
			return;
		}
		if (event.key !== 'Enter' && event.key !== 'ArrowDown') return;
		event.preventDefault();
		if (this.folded) this.view.dispatch(foldCallout(this.view.state, pos));
		const { state } = this.view;
		this.view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(pos + 1), 1)).scrollIntoView());
		this.view.focus();
	};

	private toggleMenu(): void {
		if (openMenu) {
			const was = openMenu.owner;
			openMenu.close();
			if (was === this) return;
		}
		const menu = document.createElement('div');
		menu.className = 'callout-menu';
		menu.setAttribute('role', 'menu');
		menu.setAttribute('aria-label', t('提示块'));
		const current = typeOf(this.node);
		const done = (run: () => void) => () => {
			close();
			run();
		};
		const kinds = document.createElement('div');
		kinds.className = 'callout-menu-kinds';
		for (const kind of CALLOUT_ORDER) {
			const item = menuButton(calloutName(kind), kind === current, done(() => this.setAttrs({ kind })), CALLOUT_KINDS[kind].icon);
			item.dataset.kind = kind;
			kinds.append(item);
		}
		const heading = (words: string) => Object.assign(document.createElement('p'), { className: 'callout-menu-heading', textContent: words });
		const fold = foldOf(this.node);
		const folds = document.createElement('div');
		folds.className = 'callout-menu-folds';
		folds.append(
			menuButton(t('不折叠'), fold === '', done(() => this.setAttrs({ fold: '' }))),
			menuButton(t('默认展开'), fold === '+', done(() => this.setAttrs({ fold: '+' }))),
			menuButton(t('默认收起'), fold === '-', done(() => this.setAttrs({ fold: '-' }))),
		);
		folds.querySelectorAll('button').forEach((button, index) => (button.dataset.fold = ['none', '+', '-'][index]));
		menu.append(heading(t('类型')), kinds, heading(t('折叠（写进文件）')), folds);
		if (!titleOf(this.node)) {
			const add = menuButton(t('添加标题'), false, done(() => this.focusTitle()));
			add.classList.add('callout-menu-title');
			menu.append(add);
		}
		// Pressed in it, the editor keeps its selection.
		menu.addEventListener('mousedown', (event) => event.preventDefault());
		const away = (event: Event) => {
			if (event.target instanceof Node && (menu.contains(event.target) || this.icon.contains(event.target))) return;
			close();
		};
		const keys = (event: KeyboardEvent) => {
			if (event.key !== 'Escape') return;
			event.preventDefault();
			event.stopPropagation();
			close();
		};
		const close = () => {
			document.removeEventListener('mousedown', away, true);
			document.removeEventListener('keydown', keys, true);
			menu.remove();
			if (openMenu?.owner === this) openMenu = null;
		};
		document.body.append(menu);
		const at = this.icon.getBoundingClientRect();
		menu.style.left = `${Math.round(Math.max(8, Math.min(at.left, window.innerWidth - menu.offsetWidth - 8)))}px`;
		const below = at.bottom + 6 + menu.offsetHeight <= window.innerHeight - 8;
		menu.style.top = `${Math.round(below ? at.bottom + 6 : Math.max(8, at.top - 6 - menu.offsetHeight))}px`;
		document.addEventListener('mousedown', away, true);
		document.addEventListener('keydown', keys, true);
		openMenu = { close, owner: this };
	}
}

function calloutView(): MilkdownPlugin {
	return (ctx: Ctx) => async () => {
		await ctx.wait(SchemaReady);
		const entry: [string, NodeViewConstructor] = [CALLOUT_TYPE, (node, view, getPos, decorations) => new CalloutView(node, view, getPos, decorations)];
		ctx.update(nodeViewCtx, (all) => [...all.filter(([id]) => id !== CALLOUT_TYPE), entry]);
		return () => {
			ctx.update(nodeViewCtx, (all) => all.filter(([id]) => id !== CALLOUT_TYPE));
		};
	};
}

/** Wraps the block at the caret in a callout of `kind`. */
export function wrapInCallout(view: EditorView, kind: CalloutKind = 'tip'): boolean {
	const type = view.state.schema.nodes[CALLOUT_TYPE];
	const range = view.state.selection.$from.blockRange();
	if (!type || !range) return false;
	view.dispatch(view.state.tr.wrap(range, [{ type, attrs: { kind } }]).scrollIntoView());
	view.focus();
	return true;
}

export function calloutPlugins(): MilkdownPlugin[] {
	return [calloutRemark, ...calloutSchema, calloutView(), $prose(() => calloutFoldPlugin)].flat();
}
