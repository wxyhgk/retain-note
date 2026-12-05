// From Ramet: packages/web/src/editor/toc.ts (AGPL), adapted to the RetainNote's editor (its Markdown read by a remark
// plugin, headings in toggles and columns listed too, a folded section opened before it is gone to).
import type { Node as ProseNode } from '@milkdown/prose/model';
import { Plugin, PluginKey, TextSelection } from '@milkdown/prose/state';
import type { EditorView, NodeView } from '@milkdown/prose/view';
import { $nodeSchema, $prose, $remark, $view } from '@milkdown/utils';

import { t } from '@blog/i18n/index.mjs';
import { revealPos } from './heading-fold.ts';

/**
 * 目录 in the page: a block listing the article's headings, each taking the editor to its heading when clicked. Written
 * `[TOC]` on a line of its own, as Typora, GitLab and many Markdown editors read it; elsewhere it is the words `[TOC]`.
 * Not the outline at the editor's right edge (src/retainnote/pages/outline.ts), which is always there: this one is in
 * the article, where the author puts it.
 */

export const TOC_TYPE = 'toc';

const TOC_LINE = /^\s*\[toc\]\s*$/iu;

type Mdast = { type: string; value?: string; children?: Mdast[] };

/** A paragraph that is `[TOC]` and nothing else: the block. */
export function readToc(node: Mdast): void {
	if (!Array.isArray(node.children)) return;
	node.children = node.children.map((child) => {
		if (child.type !== 'paragraph' || !child.children?.length || !child.children.every((part) => part.type === 'text')) return child;
		return TOC_LINE.test(child.children.map((part) => part.value ?? '').join('')) ? { type: TOC_TYPE } : child;
	});
	for (const child of node.children) readToc(child);
}

export function remarkToc(this: { data(): Record<string, unknown[] | undefined> }) {
	const data = this.data();
	// A transform of the reading, as the inline marks are read (remark-inline-marks.mjs); written as it was, unescaped.
	(data.fromMarkdownExtensions ??= []).push({ transforms: [readToc] });
	(data.toMarkdownExtensions ??= []).push({ handlers: { [TOC_TYPE]: () => '[TOC]' } });
}

export const tocRemark = $remark('toc', () => remarkToc as unknown as ReturnType<Parameters<typeof $remark>[1]>);

export const tocSchema = $nodeSchema(TOC_TYPE, () => ({
	group: 'block',
	atom: true,
	selectable: true,
	draggable: false,
	parseDOM: [{ tag: 'div[data-toc]' }],
	toDOM: () => ['div', { 'data-toc': '', class: 'toc-block' }, t('目录')],
	parseMarkdown: {
		match: (node) => node.type === TOC_TYPE,
		runner: (state, _node, type) => {
			state.addNode(type);
		},
	},
	toMarkdown: {
		match: (node) => node.type.name === TOC_TYPE,
		runner: (state) => {
			state.addNode(TOC_TYPE);
		},
	},
}));

export type TocHeading = { pos: number; level: number; text: string };

/** The article's headings with words in them, in order: those in toggles and columns too (as the outline lists them). */
export function tocHeadings(doc: ProseNode): TocHeading[] {
	const found: TocHeading[] = [];
	doc.descendants((node, pos) => {
		if (node.type.name !== 'heading') return true;
		const text = node.textContent.trim();
		if (text) found.push({ pos, level: Number(node.attrs.level) || 1, text: text.slice(0, 200) });
		return false;
	});
	return found;
}

/** The views of the blocks in each editor: drawn again when its document changes. */
const drawers = new WeakMap<EditorView, Set<() => void>>();

/** Takes the editor to the heading at `pos`: its folded section opened first. */
function goTo(view: EditorView, pos: number): void {
	revealPos(view, pos);
	requestAnimationFrame(() => {
		const element = view.nodeDOM(pos);
		if (element instanceof HTMLElement) element.scrollIntoView({ block: 'start', behavior: 'smooth' });
		const caret = TextSelection.near(view.state.doc.resolve(Math.min(pos + 1, view.state.doc.content.size)));
		view.dispatch(view.state.tr.setSelection(caret));
		view.focus();
	});
}

export const tocView = $view(tocSchema.node, () => (_node: ProseNode, view: EditorView): NodeView => {
	const dom = document.createElement('div');
	dom.className = 'toc-block';
	dom.dataset.toc = '';
	dom.contentEditable = 'false';
	dom.setAttribute('role', 'navigation');
	dom.setAttribute('aria-label', t('目录'));
	/** What is listed now (each heading's level and words): drawn again only when that changes. */
	let drawn: string | null = null;
	let listed: TocHeading[] = [];
	const draw = () => {
		listed = tocHeadings(view.state.doc);
		const now = listed.map((heading) => `${heading.level}:${heading.text}`).join('\n');
		if (now === drawn) return;
		drawn = now;
		if (!listed.length) {
			const empty = document.createElement('p');
			empty.className = 'toc-empty';
			empty.textContent = t('目录：这一页还没有标题');
			dom.replaceChildren(empty);
			return;
		}
		const top = Math.min(...listed.map((heading) => heading.level));
		dom.replaceChildren(
			...listed.map((heading, index) => {
				const row = document.createElement('a');
				row.className = 'toc-row';
				row.href = '#';
				row.dataset.index = String(index);
				row.dataset.level = String(heading.level - top);
				row.textContent = heading.text;
				return row;
			}),
		);
	};
	// A press on a row is the row's: the caret stays where it is until the heading is gone to.
	dom.addEventListener('mousedown', (event) => {
		if ((event.target as Element).closest('.toc-row')) event.preventDefault();
	});
	dom.addEventListener('click', (event) => {
		const row = (event.target as Element).closest<HTMLElement>('.toc-row');
		if (!row) return;
		event.preventDefault();
		const heading = listed[Number(row.dataset.index)];
		if (heading) goTo(view, heading.pos);
	});
	let set = drawers.get(view);
	if (!set) drawers.set(view, (set = new Set()));
	set.add(draw);
	draw();
	return {
		dom,
		update: (next) => next.type.name === TOC_TYPE,
		selectNode: () => dom.classList.add('ProseMirror-selectednode'),
		deselectNode: () => dom.classList.remove('ProseMirror-selectednode'),
		stopEvent: (event) => event.type !== 'dragstart' && event.target instanceof Element && Boolean(event.target.closest('.toc-row')),
		ignoreMutation: () => true,
		destroy: () => drawers.get(view)?.delete(draw),
	};
});

/** The document changed: the blocks in this editor list its headings again (not drawn again if they are the same). */
const tocRefresh = $prose(
	() =>
		new Plugin({
			key: new PluginKey('RETAINNOTE_TOC'),
			view: () => ({
				update: (view, before) => {
					if (view.state.doc.eq(before.doc)) return;
					for (const draw of drawers.get(view) ?? []) draw();
				},
			}),
		}),
);

/** A 目录 where the caret's (empty) line is, the caret on the line after it. */
export function insertToc(view: EditorView): void {
	const { state } = view;
	const type = state.schema.nodes[TOC_TYPE];
	const paragraph = state.schema.nodes.paragraph;
	if (!type || !paragraph) return;
	const { $from } = state.selection;
	const empty = $from.parent.isTextblock && $from.parent.content.size === 0;
	const at = empty ? $from.before() : $from.after();
	const tr = empty ? state.tr.replaceWith(at, $from.after(), type.create()) : state.tr.insert(at, type.create());
	const after = at + 1;
	if (!tr.doc.resolve(after).nodeAfter?.isTextblock) tr.insert(after, paragraph.create());
	tr.setSelection(TextSelection.create(tr.doc, after + 1));
	view.dispatch(tr.scrollIntoView());
	view.focus();
}

/** The block: its reading and writing, its view, and its following the headings. */
export const tocPlugins = [tocRemark, tocSchema, tocView, tocRefresh].flat();
