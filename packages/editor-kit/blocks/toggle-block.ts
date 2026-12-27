import type { Ctx, MilkdownPlugin } from '@milkdown/ctx';
import { SchemaReady, nodeViewCtx } from '@milkdown/kit/core';
import type { Node as ProseNode } from '@milkdown/prose/model';
import { Plugin, Selection, TextSelection } from '@milkdown/prose/state';
import type { EditorView, NodeView, NodeViewConstructor, ViewMutationRecord } from '@milkdown/prose/view';
import { $nodeSchema, $prose, $remark } from '@milkdown/utils';
import { t } from '@blog/i18n/index.mjs';

import { registerContainer } from './containers.ts';

/**
 * Toggles, as Notion has them and GitHub writes them:
 *
 *     <details>
 *     <summary>推导过程</summary>
 *
 *     内容……
 *
 *     </details>
 *
 * The blog draws the HTML as it is; here the HTML around the blocks becomes
 * one block, its title typed in place, folded and unfolded with its
 * triangle (in the editor only: the file keeps whether it starts open).
 * A title with HTML in it (`<summary><b>推导</b></summary>`) is more than
 * the title field can hold: that `<details>` stays HTML, written as it was.
 * One without a title stays without one until a title is typed.
 */

export const TOGGLE_TYPE = 'toggle';

// Holds blocks one after another; 转换成 wraps blocks in one, untitled and shut (containers.ts).
registerContainer({ name: TOGGLE_TYPE, holds: 'stack', keepsEmptyLines: true, titleTakesCaret: true, wraps: { label: t('折叠块'), attrs: { summary: '', open: false } } });

type MdastNode = { type: string; value?: string; summary?: string; open?: boolean; titled?: boolean; children?: MdastNode[] };
type RemarkPlugin = ReturnType<Parameters<typeof $remark>[1]>;
type MarkdownState = { containerFlow(node: unknown, info: unknown): string };

const OPENING = /^<details(\s+open)?\s*>\s*(?:<summary>([\s\S]*?)<\/summary>)?\s*$/iu;
const CLOSING = /^<\/details>\s*$/iu;

function decodeHtml(text: string): string {
	return text.replace(/&lt;/gu, '<').replace(/&gt;/gu, '>').replace(/&quot;/gu, '"').replace(/&#39;/gu, "'").replace(/&amp;/gu, '&');
}

function encodeHtml(text: string): string {
	return text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;');
}

/**
 * The HTML a block is: an `html` node, or a paragraph holding only one,
 * as Milkdown wraps HTML in a paragraph before this runs.
 */
function htmlOf(node: MdastNode): string | null {
	if (node.type === 'html') return node.value ?? '';
	if (node.type === 'paragraph' && node.children?.length === 1 && node.children[0].type === 'html') return node.children[0].value ?? '';
	return null;
}

/** The blocks between `<details>` and its `</details>`, made one toggle; inner ones too. */
export function groupToggles(node: MdastNode): void {
	const children = node.children;
	if (!children) return;
	for (let index = 0; index < children.length; index += 1) {
		const child = children[index];
		const opening = OPENING.exec(htmlOf(child) ?? '');
		// A title with tags in it is kept as the HTML it is.
		if (!opening || opening[2]?.includes('<')) continue;
		let depth = 1;
		let end = index + 1;
		for (; end < children.length; end += 1) {
			const value = htmlOf(children[end]) ?? '';
			if (OPENING.test(value)) depth += 1;
			else if (CLOSING.test(value) && --depth === 0) break;
		}
		if (end >= children.length) continue;
		const inner = children.slice(index + 1, end);
		const toggle: MdastNode = {
			type: 'toggle',
			summary: decodeHtml((opening[2] ?? '').trim()),
			open: Boolean(opening[1]),
			titled: opening[2] !== undefined,
			children: inner.length ? inner : [{ type: 'paragraph', children: [] }],
		};
		children.splice(index, end - index + 1, toggle);
	}
	children.forEach(groupToggles);
}

function writeToggle(node: MdastNode, _parent: unknown, state: MarkdownState, info: unknown): string {
	const inner = state.containerFlow(node, info);
	// No title, and none was there: none is written.
	const title = node.titled === false && !node.summary ? '' : `\n<summary>${encodeHtml(node.summary ?? '')}</summary>`;
	const head = `<details${node.open ? ' open' : ''}>${title}`;
	return inner ? `${head}\n\n${inner}\n\n</details>` : `${head}\n\n</details>`;
}

export const toggleRemark = $remark('article-toggles', () => function (this: { data(): Record<string, unknown> }) {
	const data = this.data();
	const extensions = (data.toMarkdownExtensions ??= []) as unknown[];
	extensions.push({ handlers: { toggle: writeToggle } });
	return groupToggles;
} as unknown as RemarkPlugin);

export const toggleSchema = $nodeSchema(TOGGLE_TYPE, () => ({
	group: 'block',
	content: 'block+',
	defining: true,
	attrs: { summary: { default: '' }, open: { default: false }, titled: { default: true } },
	parseDOM: [
		{
			tag: 'details',
			getAttrs: (dom) => ({
				summary: (dom as HTMLElement).querySelector('summary')?.textContent ?? '',
				open: (dom as HTMLDetailsElement).open,
			}),
			contentElement: (dom) => (dom as HTMLElement).querySelector('.toggle-body') ?? dom,
		},
	],
	toDOM: (node) => [
		'details',
		{ class: 'toggle', open: node.attrs.open ? '' : null },
		['summary', node.attrs.summary],
		['div', { class: 'toggle-body' }, 0],
	],
	parseMarkdown: {
		match: (node) => node.type === 'toggle',
		runner: (state, node, type) => {
			const toggle = node as MdastNode;
			state.openNode(type, { summary: toggle.summary ?? '', open: Boolean(toggle.open), titled: toggle.titled !== false });
			state.next(node.children);
			state.closeNode();
		},
	},
	toMarkdown: {
		match: (node) => node.type.name === TOGGLE_TYPE,
		runner: (state, node) => {
			state.openNode('toggle', undefined, { summary: node.attrs.summary, open: node.attrs.open, titled: node.attrs.titled });
			state.next(node.content);
			state.closeNode();
		},
	},
}));

class ToggleView implements NodeView {
	readonly dom: HTMLElement;
	readonly contentDOM: HTMLElement;
	private node: ProseNode;
	private readonly view: EditorView;
	private readonly getPos: () => number | undefined;
	private readonly summary: HTMLInputElement;
	private readonly arrow: HTMLButtonElement;

	constructor(node: ProseNode, view: EditorView, getPos: () => number | undefined) {
		this.node = node;
		this.view = view;
		this.getPos = getPos;
		this.dom = document.createElement('div');
		this.dom.className = 'toggle-block';
		const head = document.createElement('div');
		head.className = 'toggle-head';
		head.contentEditable = 'false';
		this.arrow = document.createElement('button');
		this.arrow.type = 'button';
		this.arrow.className = 'toggle-arrow';
		this.arrow.textContent = '▸';
		this.arrow.addEventListener('mousedown', (event) => event.preventDefault());
		this.arrow.addEventListener('click', () => this.fold(!this.dom.classList.contains('is-folded')));
		this.summary = document.createElement('input');
		this.summary.className = 'toggle-summary';
		this.summary.placeholder = t('折叠块');
		this.summary.setAttribute('aria-label', t('折叠块的标题'));
		this.summary.addEventListener('input', () => this.setSummary(this.summary.value));
		this.summary.addEventListener('keydown', this.onSummaryKey);
		head.append(this.arrow, this.summary);
		this.contentDOM = document.createElement('div');
		this.contentDOM.className = 'toggle-body';
		this.dom.append(head, this.contentDOM);
		this.draw();
		this.fold(false);
	}

	update(node: ProseNode): boolean {
		if (node.type !== this.node.type) return false;
		this.node = node;
		this.draw();
		return true;
	}

	/** Typing in the title and clicking the triangle are the toggle's own. */
	stopEvent(event: Event): boolean {
		return Boolean((event.target as Element | null)?.closest?.('.toggle-head'));
	}

	ignoreMutation(mutation: ViewMutationRecord): boolean {
		return !this.contentDOM.contains(mutation.target);
	}

	/** Focuses the title, for a toggle just made. */
	focusSummary(at?: number): void {
		this.summary.focus();
		if (at !== undefined) this.summary.setSelectionRange(at, at);
	}

	/** The caret after the title's words. */
	focusSummaryEnd(): void {
		this.focusSummary(this.summary.value.length);
	}

	private draw(): void {
		if (document.activeElement !== this.summary && this.summary.value !== this.node.attrs.summary) this.summary.value = this.node.attrs.summary;
	}

	fold(folded: boolean): void {
		this.dom.classList.toggle('is-folded', folded);
		this.arrow.setAttribute('aria-expanded', String(!folded));
		this.arrow.setAttribute('aria-label', folded ? t('展开') : t('折叠'));
	}

	private setSummary(summary: string): void {
		const pos = this.getPos();
		if (pos === undefined) return;
		this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, undefined, { ...this.node.attrs, summary }));
	}

	/** Whether it is folded: its blocks hidden. */
	get folded(): boolean {
		return this.dom.classList.contains('is-folded');
	}

	/**
	 * ↩ in the title, what follows the caret taken along: opened, on a first line in it (the empty one there, or a new
	 * one); folded, in a new toggle under it, what it holds staying hidden in it. With nothing in it at all, it is a line.
	 */
	private enter(): void {
		const pos = this.getPos();
		if (pos === undefined) return;
		const { state } = this.view;
		const paragraph = state.schema.nodes.paragraph!;
		const first = this.node.firstChild!;
		const empty = first.type === paragraph && !first.content.size;
		if (!this.summary.value && this.node.childCount === 1 && empty) return this.unwrap();
		const from = this.summary.selectionStart ?? this.summary.value.length;
		const kept = this.summary.value.slice(0, from);
		const rest = this.summary.value.slice(this.summary.selectionEnd ?? from);
		const { tr } = state;
		if (rest || kept !== this.summary.value) tr.setNodeMarkup(pos, undefined, { ...this.node.attrs, summary: kept });
		this.summary.value = kept;
		if (this.folded) {
			const at = pos + this.node.nodeSize;
			this.view.dispatch(tr.insert(at, this.node.type.create({ summary: rest, open: false }, paragraph.create())).scrollIntoView());
			const made = views.get(this.view.nodeDOM(at) as HTMLElement);
			made?.fold(true);
			made?.focusSummary(0);
			return;
		}
		if (!empty) tr.insert(pos + 1, paragraph.create());
		if (rest) tr.insertText(rest, pos + 2);
		this.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 2)).scrollIntoView());
		this.view.focus();
	}

	/** ⌫ at the start of the title: the title a line, what the toggle held after it. */
	private unwrap(): void {
		const pos = this.getPos();
		if (pos === undefined) return;
		const { state } = this.view;
		const title = this.summary.value;
		const first = this.node.firstChild;
		const nothing = this.node.childCount === 1 && first?.type.name === 'paragraph' && !first.content.size;
		const line = state.schema.nodes.paragraph!.create(null, title ? state.schema.text(title) : null);
		const tr = state.tr.replaceWith(pos, pos + this.node.nodeSize, nothing ? [line] : [line, ...this.node.children]);
		this.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 1)).scrollIntoView());
		this.view.focus();
	}

	/** ↓ in the title: into the toggle, opening it. ↑: on to the line above the toggle. */
	private onSummaryKey = (event: KeyboardEvent): void => {
		if (event.key === 'ArrowUp' && !event.isComposing && !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey) {
			event.preventDefault();
			const pos = this.getPos();
			if (pos === undefined) return;
			const { state } = this.view;
			this.view.dispatch(state.tr.setSelection(Selection.near(state.doc.resolve(pos), -1)).scrollIntoView());
			this.view.focus();
			return;
		}
		if (event.isComposing) return;
		const held = event.shiftKey || event.altKey || event.metaKey || event.ctrlKey;
		if (event.key === 'Backspace' && !held && this.summary.selectionStart === 0 && this.summary.selectionEnd === 0) {
			event.preventDefault();
			this.unwrap();
			return;
		}
		if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			this.fold(!this.folded);
			return;
		}
		if (event.key === 'Enter') {
			event.preventDefault();
			this.enter();
			return;
		}
		if (event.key !== 'ArrowDown') return;
		event.preventDefault();
		const pos = this.getPos();
		if (pos === undefined) return;
		this.fold(false);
		const { state } = this.view;
		this.view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(pos + 1), 1)).scrollIntoView());
		this.view.focus();
	};
}

const views = new WeakMap<HTMLElement, ToggleView>();

function toggleView(): MilkdownPlugin {
	return (ctx: Ctx) => async () => {
		await ctx.wait(SchemaReady);
		const entry: [string, NodeViewConstructor] = [
			TOGGLE_TYPE,
			(node, view, getPos) => {
				const toggle = new ToggleView(node, view, getPos);
				views.set(toggle.dom, toggle);
				return toggle;
			},
		];
		ctx.update(nodeViewCtx, (all) => [...all.filter(([id]) => id !== TOGGLE_TYPE), entry]);
		return () => {
			ctx.update(nodeViewCtx, (all) => all.filter(([id]) => id !== TOGGLE_TYPE));
		};
	};
}

/** Turns the block at the caret into a toggle's first block, and puts the caret in the toggle's title. */
export function wrapInToggle(view: EditorView): boolean {
	const type = view.state.schema.nodes[TOGGLE_TYPE];
	const range = view.state.selection.$from.blockRange();
	if (!type || !range) return false;
	const start = range.start;
	view.dispatch(view.state.tr.wrap(range, [{ type, attrs: { summary: '', open: false } }]).scrollIntoView());
	const dom = view.nodeDOM(start);
	const toggle = dom instanceof HTMLElement ? views.get(dom) : undefined;
	toggle?.focusSummary();
	return true;
}

/** ⌥⌘T, as Notion's: every toggle opened; all open already, every one folded. */
function foldAll(view: EditorView): boolean {
	const all = [...view.dom.querySelectorAll<HTMLElement>('.toggle-block')].flatMap((dom) => views.get(dom) ?? []);
	if (!all.length) return false;
	const folded = !all.some((toggle) => toggle.folded);
	for (const toggle of all) toggle.fold(folded);
	return true;
}

/**
 * ⌫ at the start of a toggle's first line, or of the line under a folded one, and ⌦ at the end of the line over one: to
 * its title, an empty line gone. The toggle is not taken apart (its title was lost with it), nor words put in where they
 * are not seen.
 */
function besideTitle(view: EditorView, back: boolean): boolean {
	const { selection, doc } = view.state;
	if (!(selection instanceof TextSelection) || !selection.empty) return false;
	const { $from } = selection;
	if ($from.depth < 1 || $from.parent.type.spec.code || $from.parentOffset !== (back ? 0 : $from.parent.content.size)) return false;
	const toggleAt = (pos: number) => views.get(view.nodeDOM(pos) as HTMLElement);
	const holder = $from.node(-1);
	let target: ToggleView | undefined;
	let alone = false;
	if (back && holder.type.name === TOGGLE_TYPE && $from.index(-1) === 0) {
		target = toggleAt($from.before(-1));
		alone = holder.childCount === 1;
	} else {
		const $edge = doc.resolve(back ? $from.before() : $from.after());
		const beside = back ? $edge.nodeBefore : $edge.nodeAfter;
		if (beside?.type.name !== TOGGLE_TYPE) return false;
		target = toggleAt(back ? $edge.pos - beside.nodeSize : $edge.pos);
		if (back && !target?.folded) return false;
	}
	if (!target) return false;
	if (!$from.parent.content.size && !alone) view.dispatch(view.state.tr.delete($from.before(), $from.after()));
	if (back) target.focusSummaryEnd();
	else target.focusSummary(0);
	return true;
}

/**
 * The arrows through a toggle's title (as SiYuan takes titles in): ↓ from the
 * line above goes into it, ↑ from the toggle's first line too, and ↑ from the
 * line under a folded toggle (its blocks hidden).
 */
const toggleArrows = $prose(
	() =>
		new Plugin({
			// A line put in a folded toggle (Tab under it), the caret with it: opened, for what is typed to be seen.
			view: () => ({
				update(view, before) {
					const { selection, doc } = view.state;
					if (doc === before.doc || !(selection instanceof TextSelection) || !selection.empty) return;
					const { $from } = selection;
					for (let depth = $from.depth - 1; depth > 0; depth -= 1) {
						if ($from.node(depth).type.name !== TOGGLE_TYPE) continue;
						const toggle = views.get(view.nodeDOM($from.before(depth)) as HTMLElement);
						if (toggle?.folded) toggle.fold(false);
					}
				},
			}),
			props: {
				handleKeyDown(view, event) {
					if (event.code === 'KeyT' && event.altKey && !event.shiftKey && (event.metaKey || event.ctrlKey) && !event.isComposing) return foldAll(view);
					if (event.key === 'Backspace' || event.key === 'Delete') return !event.isComposing && besideTitle(view, event.key === 'Backspace');
					if ((event.key !== 'ArrowUp' && event.key !== 'ArrowDown') || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey || event.isComposing) return false;
					const { selection, doc } = view.state;
					if (!(selection instanceof TextSelection) || !selection.empty || selection.$from.depth < 1) return false;
					const up = event.key === 'ArrowUp';
					if (!view.endOfTextblock(up ? 'up' : 'down')) return false;
					const { $from } = selection;
					const toggleAt = (pos: number) => views.get(view.nodeDOM(pos) as HTMLElement);
					let target: ToggleView | undefined;
					if (up) {
						// The toggle's first line: the toggle's title above it.
						for (let depth = $from.depth - 1; depth >= 1 && $from.index(depth) === 0; depth -= 1) {
							if ($from.node(depth).type.name === TOGGLE_TYPE) {
								target = toggleAt($from.before(depth));
								break;
							}
						}
						const $before = doc.resolve($from.before());
						if (!target && $before.nodeBefore?.type.name === TOGGLE_TYPE) {
							const folded = toggleAt($before.pos - $before.nodeBefore.nodeSize);
							if (folded?.folded) target = folded;
						}
					} else {
						const $after = doc.resolve($from.after());
						if ($after.nodeAfter?.type.name === TOGGLE_TYPE) target = toggleAt($after.pos);
					}
					if (!target) return false;
					target.focusSummary();
					return true;
				},
			},
		}),
);

export function togglePlugins(): MilkdownPlugin[] {
	return [toggleRemark, ...toggleSchema, toggleView(), toggleArrows].flat();
}
