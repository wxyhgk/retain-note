import type { Ctx, MilkdownPlugin } from '@milkdown/ctx';
import { SchemaReady, nodeViewCtx } from '@milkdown/kit/core';
import type { Node as ProseNode } from '@milkdown/prose/model';
import { Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction } from '@milkdown/prose/state';
import { Decoration, DecorationSet, type EditorView, type NodeView, type NodeViewConstructor, type ViewMutationRecord } from '@milkdown/prose/view';
import { $nodeSchema, $prose, $remark } from '@milkdown/utils';
import { groupToggles } from '@blog/document/html-blocks.ts';
import { writeTitle, writeToggleHead, type TitleNode } from '@blog/document/toggle-title.ts';
import { t } from '@blog/i18n/index.mjs';

import { changedRange } from '../changed-range.ts';
import { undoBoundary } from '../undo-boundary.ts';
import { literalDollarMarkName, liveMathKey, mathPendingMarkName } from '../math/inline/state.ts';
import { registerContainer } from './containers.ts';
import { foldToggleHeadings, toggleHeadings } from './heading-fold.ts';

/**
 * Toggles, as Notion has them and GitHub writes them:
 *
 *     <details>
 *     <summary>推导<strong>过程</strong></summary>
 *
 *     内容……
 *
 *     </details>
 *
 * The blog draws the HTML as it is; here the HTML around the blocks becomes one block, its title a line of its own at the
 * top of it (`toggle_title`), written in as any other: bold, code, links, formulas, written as HTML
 * (@blog/document/toggle-title.ts). A title with more than that in it stays HTML, the whole `<details>` as it was; one
 * without a title stays without until one is typed.
 *
 * Folded or not on this screen is the reader's, as a heading folded is (heading-fold.ts): the triangle changes nothing in
 * the file, whose `open` says how the blog shows it to begin with. The page round the editor keeps which are folded
 * (`foldedToggles`, `foldToggles`: the RetainNote keeps them in this browser).
 */

export const TOGGLE_TYPE = 'toggle';
export const TOGGLE_TITLE_TYPE = 'toggle_title';

// Holds blocks one after another; 转换成 wraps blocks in one, untitled and shut (containers.ts).
registerContainer({ name: TOGGLE_TYPE, holds: 'stack', keepsEmptyLines: true, title: TOGGLE_TITLE_TYPE, titleTakesCaret: true, wraps: { label: t('折叠块'), attrs: { open: false } } });

type MdastNode = { type: string; value?: string; titleNodes?: TitleNode[]; head?: string; open?: boolean; titled?: boolean; children?: MdastNode[] };
type RemarkPlugin = ReturnType<Parameters<typeof $remark>[1]>;
type MarkdownState = { containerFlow(node: unknown, info: unknown): string };

/** A toggle as Markdown: its title is the `toggleTitle` among its blocks. */
function writeToggle(node: MdastNode, _parent: unknown, state: MarkdownState, info: unknown): string {
	const nodes = (node.children ?? []).filter((child) => child.type === 'toggleTitle').flatMap((child) => (child.children ?? []) as TitleNode[]);
	const inner = state.containerFlow({ ...node, children: (node.children ?? []).filter((child) => child.type !== 'toggleTitle') }, info);
	// No title, and none was there: none is written.
	const head = writeToggleHead({ open: Boolean(node.open), nodes: node.titled === false && !writeTitle(nodes) ? null : nodes }, node.head);
	return inner ? `${head}\n\n${inner}\n\n</details>` : `${head}\n\n</details>`;
}

export const toggleRemark = $remark('article-toggles', () => function (this: { data(): Record<string, unknown> }) {
	const data = this.data();
	const extensions = (data.toMarkdownExtensions ??= []) as unknown[];
	// A title written alone (copied by itself) is its words.
	const writeAlone = (node: unknown, _parent: unknown, state: { containerPhrasing(node: unknown, info: unknown): string }, info: unknown) => state.containerPhrasing(node, info);
	extensions.push({ handlers: { toggle: writeToggle, toggleTitle: writeAlone } });
	return groupToggles;
} as unknown as RemarkPlugin);

/** The formats a title may have: those with an HTML of their own (toggle-title.ts), and the two a formula being typed needs. */
const TITLE_MARKS = ['strong', 'emphasis', 'strike_through', 'inlineCode', 'link', 'underline', 'highlight', 'superscript', 'subscript', 'keyboard', 'text_color', literalDollarMarkName, mathPendingMarkName].join(' ');

export const toggleTitleSchema = $nodeSchema(TOGGLE_TITLE_TYPE, () => ({
	content: '(text | math_inline | hardbreak)*',
	marks: TITLE_MARKS,
	defining: true,
	selectable: false,
	parseDOM: [{ tag: 'summary', context: `${TOGGLE_TYPE}/` }],
	toDOM: () => ['summary', 0],
	// Read with its toggle (below).
	parseMarkdown: { match: () => false, runner: () => undefined },
	toMarkdown: {
		match: (node) => node.type.name === TOGGLE_TITLE_TYPE,
		runner: (state, node) => {
			state.openNode('toggleTitle');
			state.next(node.content);
			state.closeNode();
		},
	},
}));

/**
 * The title first, then its blocks. The schema asks for neither (`toggleShape` keeps them so): a shared page's document
 * from before titles were a line, or put together from two people's edits, may be without, and what the schema refuses
 * y-prosemirror deletes. `summary` is what such a document has the title in: made a line when it is met, and emptied.
 */
export const toggleSchema = $nodeSchema(TOGGLE_TYPE, () => ({
	group: 'block',
	content: `(block | ${TOGGLE_TITLE_TYPE})+`,
	defining: true,
	attrs: { summary: { default: '' }, open: { default: false }, titled: { default: true }, head: { default: '' } },
	parseDOM: [{ tag: 'details', getAttrs: (dom) => ({ open: (dom as HTMLDetailsElement).open }) }],
	toDOM: (node) => ['details', { class: 'toggle', open: node.attrs.open ? '' : null }, 0],
	parseMarkdown: {
		match: (node) => node.type === 'toggle',
		runner: (state, node, type) => {
			const toggle = node as MdastNode;
			state.openNode(type, { open: Boolean(toggle.open), titled: toggle.titled !== false, head: toggle.head ?? '' });
			state.openNode(type.schema.nodes[TOGGLE_TITLE_TYPE]!);
			state.next(toggle.titleNodes as never);
			state.closeNode();
			state.next(node.children);
			state.closeNode();
		},
	},
	toMarkdown: {
		match: (node) => node.type.name === TOGGLE_TYPE,
		runner: (state, node) => {
			state.openNode('toggle', undefined, { open: node.attrs.open, titled: node.attrs.titled, head: node.attrs.head });
			state.next(node.content);
			state.closeNode();
		},
	},
}));

const isToggle = (node: ProseNode | null | undefined): boolean => node?.type.name === TOGGLE_TYPE;
const isTitle = (node: ProseNode | null | undefined): boolean => node?.type.name === TOGGLE_TITLE_TYPE;
const isEmptyLine = (node: ProseNode | null | undefined): boolean => node?.type.name === 'paragraph' && !node.content.size;

/** A toggle's blocks, its title not among them. */
const blocksOf = (toggle: ProseNode): ProseNode[] => toggle.children.filter((child) => !isTitle(child));

/** The end of the words of the title of the toggle at `pos`. */
const titleEnd = (doc: ProseNode, pos: number): number => pos + 2 + (isTitle(doc.nodeAt(pos + 1)) ? doc.nodeAt(pos + 1)!.content.size : 0);

/* Folded on this screen: the places of the folded toggles, which move with them. */

type Folds = { folded: readonly number[]; shown: DecorationSet };
/** `fold`, `unfold`: these too, or not any more; `folds`: these and no others. */
type FoldMeta = { fold?: number[]; unfold?: number[]; folds?: number[] };
export const toggleFoldKey = new PluginKey<Folds>('toggle-fold');

const foldsAt = (doc: ProseNode, places: Iterable<number>): Folds => {
	const folded = [...new Set(places)].filter((pos) => pos < doc.content.size && isToggle(doc.nodeAt(pos))).sort((a, b) => a - b);
	return {
		folded,
		shown: folded.length ? DecorationSet.create(doc, folded.map((pos) => Decoration.node(pos, pos + doc.nodeAt(pos)!.nodeSize, { class: 'is-folded' }, { toggleFolded: true }))) : DecorationSet.empty,
	};
};

const foldedPlaces = (state: EditorState): readonly number[] => toggleFoldKey.getState(state)?.folded ?? [];

/** Whether the toggle at `pos` is folded: its blocks hidden. */
export const toggleFolded = (state: EditorState, pos: number): boolean => foldedPlaces(state).includes(pos);

/**
 * Where the folded toggles are after `tr`: moved with what is around them; one taken out and put in elsewhere, there.
 * What another window wrote in a shared page comes as the whole document anew (y-prosemirror): where they are is told
 * then by what is different in it.
 */
export function movedFolds(tr: Transaction, before: ProseNode, folded: readonly number[]): number[] {
	const others = tr.getMeta('y-sync$') ? changedRange(before, tr.doc) : null;
	const lost = new Set<ProseNode>();
	const places = folded.flatMap((pos) => {
		const node = before.nodeAt(pos)!;
		let at: number | null = tr.mapping.map(pos, 1);
		if (others) at = pos < others.from ? pos : pos >= others.toBefore ? pos + others.toAfter - others.toBefore : null;
		else if (tr.mapping.map(pos + node.nodeSize, -1) <= at + 1) at = null;
		if (at !== null && isToggle(tr.doc.nodeAt(at))) return [at];
		lost.add(node);
		return [];
	});
	if (lost.size) {
		tr.doc.descendants((node, pos) => {
			if (lost.has(node)) places.push(pos);
			return !node.isTextblock;
		});
	}
	return places;
}

/** The toggles the caret is in the blocks of (not in the title of), outermost first. */
function around(selection: Selection): number[] {
	const { $head } = selection;
	const places: number[] = [];
	for (let depth = 1; depth < $head.depth; depth += 1) if (isToggle($head.node(depth)) && !isTitle($head.node(depth + 1))) places.push($head.before(depth));
	return places;
}

const toggleFoldPlugin = new Plugin<Folds>({
	key: toggleFoldKey,
	state: {
		init: () => ({ folded: [], shown: DecorationSet.empty }),
		apply(tr, folds, before, after) {
			const meta = tr.getMeta(toggleFoldKey) as FoldMeta | undefined;
			if (!meta && !folds.folded.length) return folds;
			let places = tr.docChanged ? movedFolds(tr, before.doc, folds.folded) : [...folds.folded];
			if (meta) places = [...(meta.folds ?? places), ...(meta.fold ?? [])].filter((pos) => !meta.unfold?.includes(pos));
			// The caret gone in where it is folded away (a search, a line put in it with Tab): unfolded.
			else if ((tr.selectionSet || tr.docChanged) && after.selection instanceof TextSelection && after.selection.empty) {
				const holding = around(after.selection);
				places = places.filter((pos) => !holding.includes(pos));
			}
			if (!tr.docChanged && places.length === folds.folded.length && places.every((pos) => folds.folded.includes(pos))) return folds;
			return foldsAt(tr.doc, places);
		},
	},
	props: { decorations: (state) => toggleFoldKey.getState(state)?.shown },
});

/** The step that folds and unfolds toggles, nothing in the article changed; the caret, if hidden by it, in the title. */
function folding(tr: Transaction, meta: FoldMeta): Transaction {
	tr.setMeta(toggleFoldKey, meta).setMeta('addToHistory', false);
	const hidden = tr.selection instanceof TextSelection ? around(tr.selection).find((pos) => (meta.folds ?? meta.fold)?.includes(pos)) : undefined;
	return hidden === undefined ? tr : tr.setSelection(TextSelection.create(tr.doc, titleEnd(tr.doc, hidden)));
}

export function foldToggle(state: EditorState, pos: number): Transaction {
	return folding(state.tr, toggleFolded(state, pos) ? { unfold: [pos] } : { fold: [pos] });
}

/** What each toggle is known by, to fold it again when the article is opened again: its title's words, and which of those. */
function toggleKeys(doc: ProseNode): Array<{ pos: number; key: string }> {
	const seen = new Map<string, number>();
	const found: Array<{ pos: number; key: string }> = [];
	doc.descendants((node, pos) => {
		if (node.isTextblock) return false;
		if (!isToggle(node)) return true;
		const title = isTitle(node.firstChild) ? node.firstChild! : null;
		const name = title ? title.textBetween(0, title.content.size, '', (leaf) => String(leaf.attrs.value ?? ' ')).trim() : '';
		const count = seen.get(name) ?? 0;
		seen.set(name, count + 1);
		found.push({ pos, key: `${name}#${count}` });
		return true;
	});
	return found;
}

/** The toggles folded on this screen, by what they are known by. */
export function foldedToggles(state: EditorState): string[] {
	const folded = foldedPlaces(state);
	return folded.length ? toggleKeys(state.doc).filter(({ pos }) => folded.includes(pos)).map(({ key }) => key) : [];
}

/** The toggles kept folded on this screen, folded again: those still there. */
export function foldToggles(view: EditorView, kept: readonly string[]): void {
	if (!kept.length && !foldedPlaces(view.state).length) return;
	view.dispatch(folding(view.state.tr, { folds: toggleKeys(view.state.doc).filter(({ key }) => kept.includes(key)).map(({ pos }) => pos) }));
}

/* Each toggle whole: its title first, then its blocks. */

/** The toggle as it should be, or null when it is: one title, before the blocks, and a line to write on when there are none. */
export function shapedToggle(toggle: ProseNode): ProseNode | null {
	const { schema } = toggle.type;
	const titleType = schema.nodes[TOGGLE_TITLE_TYPE];
	const paragraph = schema.nodes.paragraph;
	if (!titleType || !paragraph) return null;
	const legacy = String(toggle.attrs.summary ?? '').trim();
	const titles = toggle.children.filter(isTitle);
	const blocks = blocksOf(toggle);
	if (!legacy && titles.length === 1 && isTitle(toggle.firstChild) && blocks.length) return null;
	// The first with words in it is the title: another's words (two put together by a paste, or by two people) are a line.
	let title = titles.find((each) => each.content.size) ?? titles[0] ?? titleType.create();
	const same = (each: ProseNode) => !each.content.size || each === title || each.content.eq(title.content);
	if (legacy && !title.content.size) title = titleType.create(null, schema.text(legacy));
	const rest = toggle.children.flatMap((child) => (!isTitle(child) ? [child] : same(child) ? [] : [paragraph.create(null, child.content)]));
	return toggle.type.create({ ...toggle.attrs, summary: '' }, [title, ...(rest.length ? rest : [paragraph.create()])]);
}

/** The toggles between `from` and `to` that are not as they should be, put right, inner ones first. */
export function shapeToggles(tr: Transaction, from: number, to: number): Transaction {
	const found: number[] = [];
	tr.doc.nodesBetween(Math.max(0, from), Math.min(to, tr.doc.content.size), (node, pos) => {
		if (isToggle(node) && shapedToggle(node)) found.push(pos);
		return !node.isTextblock;
	});
	for (const pos of found.reverse()) {
		const toggle = tr.doc.nodeAt(pos)!;
		const { schema } = toggle.type;
		// The common ones by what is missing only, so that the caret and what others write in it stay where they are.
		const plain = !toggle.attrs.summary && toggle.children.filter(isTitle).length <= 1;
		if (plain && !blocksOf(toggle).length) tr.insert(pos + toggle.nodeSize - 1, schema.nodes.paragraph!.create());
		else if (plain && !toggle.children.some(isTitle)) tr.insert(pos + 1, schema.nodes[TOGGLE_TITLE_TYPE]!.create());
		else {
			const shaped = shapedToggle(toggle)!;
			const { from: caret } = tr.selection;
			tr.replaceWith(pos, pos + toggle.nodeSize, shaped);
			if (caret > pos && caret < pos + toggle.nodeSize) tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(caret, pos + shaped.nodeSize - 1)), -1));
		}
	}
	return tr;
}

/** Where `transactions` changed the document they end with; null when they did not. */
function changedBy(transactions: readonly Transaction[]): { from: number; to: number } | null {
	let from = Infinity;
	let to = -1;
	for (const tr of transactions) {
		if (to >= 0) {
			from = tr.mapping.map(from, -1);
			to = tr.mapping.map(to, 1);
		}
		tr.mapping.maps.forEach((map, index) => {
			const rest = tr.mapping.slice(index + 1);
			map.forEach((_from, _to, start, end) => {
				from = Math.min(from, rest.map(start, -1));
				to = Math.max(to, rest.map(end, 1));
			});
		});
	}
	return to < 0 ? null : { from, to };
}

const toggleShape = new Plugin({
	appendTransaction(transactions, _before, state) {
		const changed = transactions.some((tr) => tr.docChanged) ? changedBy(transactions) : null;
		if (!changed) return null;
		// A step's own edges may be a toggle's: what is on either side of them is looked at too.
		const tr = shapeToggles(state.tr, changed.from - 1, changed.to + 1);
		if (!tr.docChanged) return null;
		if (transactions.some((each) => each.getMeta('addToHistory') === false || each.getMeta('y-sync$'))) tr.setMeta('addToHistory', false);
		return tr;
	},
});

class ToggleView implements NodeView {
	readonly dom: HTMLElement;
	readonly contentDOM: HTMLElement;
	private node: ProseNode;
	private readonly arrow: HTMLButtonElement;

	constructor(node: ProseNode, view: EditorView, getPos: () => number | undefined, decorations: readonly Decoration[]) {
		this.node = node;
		this.dom = document.createElement('div');
		this.dom.className = 'toggle-block';
		this.arrow = document.createElement('button');
		this.arrow.type = 'button';
		this.arrow.className = 'toggle-arrow';
		this.arrow.contentEditable = 'false';
		this.arrow.textContent = '▸';
		this.arrow.addEventListener('mousedown', (event) => event.preventDefault());
		this.arrow.addEventListener('click', () => {
			const pos = getPos();
			if (pos !== undefined) view.dispatch(foldToggle(view.state, pos));
		});
		this.contentDOM = document.createElement('div');
		this.contentDOM.className = 'toggle-body';
		this.dom.append(this.arrow, this.contentDOM);
		this.draw(decorations);
	}

	update(node: ProseNode, decorations: readonly Decoration[]): boolean {
		if (node.type !== this.node.type) return false;
		this.node = node;
		this.draw(decorations);
		return true;
	}

	/** The triangle is the toggle's own. */
	stopEvent(event: Event): boolean {
		return event.target instanceof Node && this.arrow.contains(event.target);
	}

	ignoreMutation(mutation: ViewMutationRecord): boolean {
		if (mutation.type === 'selection') return false;
		return !this.contentDOM.contains(mutation.target) || (mutation.target === this.contentDOM && mutation.type === 'attributes');
	}

	/** `is-folded` itself is the decoration's class. */
	private draw(decorations: readonly Decoration[]): void {
		const folded = decorations.some((deco) => deco.spec.toggleFolded === true);
		this.arrow.setAttribute('aria-expanded', String(!folded));
		this.arrow.setAttribute('aria-label', folded ? t('展开') : t('折叠'));
	}
}

/** The title's line. */
function titleView(): NodeView {
	const dom = document.createElement('div');
	dom.className = 'toggle-summary';
	return { dom, contentDOM: dom, ignoreMutation: (mutation) => mutation.type === 'attributes' && mutation.target === dom };
}

function toggleView(): MilkdownPlugin {
	return (ctx: Ctx) => async () => {
		await ctx.wait(SchemaReady);
		const own = [TOGGLE_TYPE, TOGGLE_TITLE_TYPE];
		const entries: [string, NodeViewConstructor][] = [
			[TOGGLE_TYPE, (node, view, getPos, decorations) => new ToggleView(node, view, getPos, decorations)],
			[TOGGLE_TITLE_TYPE, titleView],
		];
		ctx.update(nodeViewCtx, (all) => [...all.filter(([id]) => !own.includes(id)), ...entries]);
		return () => {
			ctx.update(nodeViewCtx, (all) => all.filter(([id]) => !own.includes(id)));
		};
	};
}

/** Turns the block at the caret into a toggle's first block, and puts the caret in the toggle's title. */
export function wrapInToggle(view: EditorView): boolean {
	const type = view.state.schema.nodes[TOGGLE_TYPE];
	const range = view.state.selection.$from.blockRange();
	if (!type || !range) return false;
	const start = range.start;
	const tr = view.state.tr.wrap(range, [{ type, attrs: { open: false } }]).insert(start + 1, view.state.schema.nodes[TOGGLE_TITLE_TYPE]!.create());
	view.dispatch(tr.setSelection(TextSelection.create(tr.doc, start + 2)).scrollIntoView());
	view.focus();
	return true;
}

/** ⌥⌘T, as Notion's: every toggle and toggle heading opened; all open already, every one folded. */
function foldAll(view: EditorView): boolean {
	const { state } = view;
	const all = toggleKeys(state.doc).map(({ pos }) => pos);
	const headings = toggleHeadings(state);
	if (!all.length && !headings.length) return false;
	const shut = !foldedPlaces(state).length && !headings.some(({ folded }) => folded);
	view.dispatch(foldToggleHeadings(state, folding(state.tr, { folds: shut ? all : [] }), shut));
	return true;
}

type Dispatch = (tr: Transaction) => void;

/** The title the selection is in, in its toggle. */
function titleAt(state: EditorState): { pos: number; toggle: ProseNode; title: ProseNode } | null {
	const { selection } = state;
	if (!(selection instanceof TextSelection) || !selection.$from.sameParent(selection.$to) || !isTitle(selection.$from.parent)) return null;
	return { pos: selection.$from.before(-1), toggle: selection.$from.node(-1), title: selection.$from.parent };
}

/**
 * ↩ in the title, what follows the caret taken along: opened, on a first line in it (the empty one there, or a new
 * one); folded, in a new toggle under it, what it holds staying hidden in it. With nothing in it at all, it is a line.
 */
export function enterInTitle(state: EditorState, dispatch?: Dispatch): boolean {
	const at = titleAt(state);
	const paragraph = state.schema.nodes.paragraph;
	if (!at || !paragraph) return false;
	const { pos, toggle, title } = at;
	const blocks = blocksOf(toggle);
	const empty = isEmptyLine(blocks[0]);
	if (!title.content.size && blocks.length === 1 && empty) return unwrapAtStart(state, dispatch);
	if (!dispatch) return true;
	const { $from, $to } = state.selection;
	const rest = title.content.cut($to.parentOffset);
	const tr = undoBoundary(state, state.tr);
	if ($from.pos < $to.end()) tr.delete($from.pos, $to.end());
	if (toggleFolded(state, pos)) {
		const under = pos + tr.doc.nodeAt(pos)!.nodeSize;
		tr.insert(under, toggle.type.create({ open: false }, [title.type.create(null, rest), paragraph.create()]));
		tr.setMeta(toggleFoldKey, { fold: [under] } satisfies FoldMeta);
		dispatch(tr.setSelection(TextSelection.create(tr.doc, under + 2)).scrollIntoView());
		return true;
	}
	const line = titleEnd(tr.doc, pos) + 1;
	if (!empty) tr.insert(line, paragraph.create(null, rest));
	else if (rest.size) tr.insert(line + 1, rest);
	dispatch(tr.setSelection(TextSelection.create(tr.doc, line + 1)).scrollIntoView());
	return true;
}

/** ⌫ at the start of the title: the title a line, what the toggle held after it. */
export function unwrapAtStart(state: EditorState, dispatch?: Dispatch): boolean {
	const at = titleAt(state);
	if (!at || !state.selection.empty || state.selection.$from.parentOffset) return false;
	const { pos, toggle, title } = at;
	const blocks = blocksOf(toggle);
	const line = state.schema.nodes.paragraph!.create(null, title.content);
	if (!dispatch) return true;
	const tr = undoBoundary(state, state.tr).replaceWith(pos, pos + toggle.nodeSize, [line, ...(blocks.length === 1 && isEmptyLine(blocks[0]) ? [] : blocks)]);
	dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 1)).scrollIntoView());
	return true;
}

/** The last toggle shown at the end of what is before `pos`, if that is folded (its title is the line over `pos`). */
function foldedOver(state: EditorState, pos: number): number | null {
	let end = pos;
	let node = state.doc.resolve(pos).nodeBefore;
	while (node && !node.isTextblock && !node.isAtom) {
		if (isToggle(node) && toggleFolded(state, end - node.nodeSize)) return end - node.nodeSize;
		end -= 1;
		node = node.lastChild;
	}
	return null;
}

/**
 * ⌫ at the start of a toggle's first line, or of the line under a folded one, and ⌦ at the end of the line over one: to
 * its title, an empty line gone. The toggle is not taken apart (its title was lost with it), nor words put in where they
 * are not seen.
 */
export function besideTitle(state: EditorState, back: boolean, dispatch?: Dispatch): boolean {
	const { selection, doc } = state;
	if (!(selection instanceof TextSelection) || !selection.empty) return false;
	const { $from } = selection;
	if ($from.depth < 1 || isTitle($from.parent) || $from.parent.type.spec.code || $from.parentOffset !== (back ? 0 : $from.parent.content.size)) return false;
	const holder = $from.node(-1);
	const $edge = doc.resolve(back ? $from.before() : $from.after());
	let target: number | null = null;
	let alone = false;
	if (back && isToggle(holder) && isTitle($edge.nodeBefore)) {
		target = $from.before(-1);
		alone = blocksOf(holder).length === 1;
	} else if (back) target = isToggle($edge.nodeBefore) ? foldedOver(state, $edge.pos) : null;
	else target = isToggle($edge.nodeAfter) ? $edge.pos : null;
	if (target === null) return false;
	if (!dispatch) return true;
	const { tr } = state;
	if (!$from.parent.content.size && !alone) tr.delete($from.before(), $from.after());
	const at = tr.mapping.map(target, 1);
	dispatch(tr.setSelection(TextSelection.create(tr.doc, back ? titleEnd(tr.doc, at) : at + 2)).scrollIntoView());
	return true;
}

/** The keys of a title, and of the lines beside one. Whether it was taken. */
function toggleKeyDown(view: EditorView, event: KeyboardEvent): boolean {
	if (event.isComposing) return false;
	const { state } = view;
	const dispatch = (tr: Transaction) => view.dispatch(tr);
	const held = event.shiftKey || event.altKey || event.metaKey || event.ctrlKey;
	if (event.code === 'KeyT' && event.altKey && !event.shiftKey && (event.metaKey || event.ctrlKey)) return foldAll(view);
	const at = titleAt(state);
	const { selection, doc } = state;
	if (event.key === 'Enter') {
		if (!at) return false;
		if (event.metaKey || event.ctrlKey) {
			dispatch(foldToggle(state, at.pos));
			return true;
		}
		if (!view.editable) return false;
		// A formula being written takes it first (it closes).
		return !liveMathKey.getState(state)?.live && enterInTitle(state, dispatch);
	}
	if (event.key === 'Backspace' && !held) return unwrapAtStart(state, dispatch) || besideTitle(state, true, dispatch);
	if (event.key === 'Delete' && !held) {
		// At a title's end: what is under it stays in the toggle.
		if (at && selection.empty && selection.$from.parentOffset === at.title.content.size) return true;
		return besideTitle(state, false, dispatch);
	}
	if (held || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') || !(selection instanceof TextSelection) || !selection.empty) return false;
	const up = event.key === 'ArrowUp';
	const { $from } = selection;
	if ($from.depth < 1 || $from.parent.type.spec.code || !view.endOfTextblock(up ? 'up' : 'down')) return false;
	if (up) {
		// Over it is a folded toggle: its title, not a block hidden in it.
		const over = foldedOver(state, at ? at.pos : $from.before());
		if (over === null) return false;
		dispatch(state.tr.setSelection(TextSelection.create(doc, titleEnd(doc, over))).scrollIntoView());
		return true;
	}
	if (!at || !toggleFolded(state, at.pos)) return false;
	// ↓ in the title of a folded one: into it, opened.
	const tr = folding(state.tr, { unfold: [at.pos] });
	dispatch(tr.setSelection(Selection.near(doc.resolve($from.after()), 1)).scrollIntoView());
	return true;
}

/** While what is typed in a title is offered to the typing rules: whether one of them would have made another block of it. */
let guarding: { refused: boolean } | null = null;

/** How many titles, and toggles, there are. */
function titlesIn(doc: ProseNode): number {
	let count = 0;
	doc.descendants((node) => {
		if (isTitle(node)) count += 1;
		return !node.isTextblock;
	});
	return count;
}

/**
 * A title stays one line of words: `# `, `- `, `> `, ``` and `$$` typed in it are what is typed, not a heading, a list or
 * a code block in the title's place; `**…**` and the other formats work as in any line.
 */
const toggleTyping = new Plugin({
	filterTransaction(tr, state) {
		if (!guarding || !tr.docChanged) return true;
		const at = titleAt(state);
		const { $from } = tr.selection;
		if (!at || (isTitle($from.parent) && $from.before(-1) === at.pos && titlesIn(tr.doc) === titlesIn(state.doc))) return true;
		guarding.refused = true;
		return false;
	},
	props: {
		handleTextInput(view, from, to, text, deflt) {
			if (guarding || !titleAt(view.state)) return false;
			const guard = { refused: false };
			guarding = guard;
			let taken = false;
			try {
				taken = Boolean(view.someProp('handleTextInput', (handle) => handle(view, from, to, text, deflt)));
			} finally {
				guarding = null;
			}
			if (guard.refused) view.dispatch(view.state.tr.insertText(text, from, to).scrollIntoView());
			return guard.refused || taken;
		},
		handleKeyDown: toggleKeyDown,
	},
});

export function togglePlugins(): MilkdownPlugin[] {
	return [toggleRemark, ...toggleTitleSchema, ...toggleSchema, toggleView(), $prose(() => toggleFoldPlugin), $prose(() => toggleShape), $prose(() => toggleTyping)].flat();
}
