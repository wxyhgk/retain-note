import type { Node as ProseNode } from '@milkdown/prose/model';
import { NodeSelection, Plugin, PluginKey, TextSelection, type EditorState } from '@milkdown/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';
import { t } from '@blog/i18n/index.mjs';
import { changedRange } from '@blog/editor-kit/changed-range.ts';
import { codeCaption, takesCaption, withCodeCaption } from '@blog/markdown/code-files/captions.mjs';

/**
 * A caption under a code block or a Mermaid diagram, typed in place as a picture's is (figure-block.ts); kept on the
 * fence's line (`caption="…"`: @blog/markdown/code-files/captions.mjs). A field after the block, not in it: the block's
 * view is Crepe's, put away when it is far off the screen, and its caption stays. One without a caption shows none; 写图注
 * in its block menu puts the field there, gone again when it is left empty.
 */

/** How long after a key the words are written in the article: a stretch of typing is one step to undo. */
const PAUSE = 400;

type Shown = { set: DecorationSet; /** The block whose field is there though it says nothing. */ open: number | null };
const key = new PluginKey<Shown>('code-captions');
const claimedBy = new WeakMap<Element, readonly string[]>();
const syncs = new WeakMap<Element, () => void>();

/** Whether the block at `pos` takes a caption in this editor. */
export function captionable(view: EditorView, node: ProseNode): boolean {
	return claimedBy.has(view.dom) && node.type.name === 'code_block' && takesCaption(node.attrs.language, claimedBy.get(view.dom));
}

/** Shows the caption's field under the code block at `pos`, the caret in it. */
export function writeCaption(view: EditorView, pos: number): void {
	const node = view.state.doc.nodeAt(pos);
	if (!node || !captionable(view, node)) return;
	view.dispatch(view.state.tr.setMeta(key, { open: pos }).setMeta('addToHistory', false));
	const field = [...view.dom.querySelectorAll<HTMLInputElement>('.code-caption-field')].find((each) => blockBefore(view, each)?.pos === pos);
	field?.focus();
	field?.scrollIntoView({ block: 'nearest' });
}

const positions = new WeakMap<Element, () => number | undefined>();

/** The code block a field is under. */
function blockBefore(view: EditorView, field: Element): { pos: number; node: ProseNode } | null {
	const at = positions.get(field)?.();
	if (at === undefined || at > view.state.doc.content.size) return null;
	const node = view.state.doc.resolve(at).nodeBefore;
	return node?.type.name === 'code_block' ? { pos: at - node.nodeSize, node } : null;
}

function drawCaption(view: EditorView, getPos: () => number | undefined): HTMLElement {
	const caption = document.createElement('div');
	caption.className = 'code-caption';
	caption.contentEditable = 'false';
	const field = document.createElement('input');
	field.className = 'code-caption-field';
	field.placeholder = t('添加图注');
	field.setAttribute('aria-label', t('图注'));
	positions.set(field, getPos);
	caption.append(field);

	let timer = 0;
	const write = () => {
		if (!timer) return;
		window.clearTimeout(timer);
		timer = 0;
		const block = blockBefore(view, field);
		if (!block || !view.editable) return;
		const meta = withCodeCaption(block.node.attrs.meta, field.value);
		if (meta === String(block.node.attrs.meta ?? '')) return;
		// A fence's first word is its language: one without has to have one before the caption.
		const language = meta && !String(block.node.attrs.language ?? '').trim() ? 'text' : block.node.attrs.language;
		view.dispatch(view.state.tr.setNodeMarkup(block.pos, undefined, { ...block.node.attrs, language, meta }));
	};
	const later = () => {
		window.clearTimeout(timer);
		timer = window.setTimeout(write, PAUSE);
	};
	const leave = (selection: (state: EditorState, block: { pos: number; node: ProseNode }) => NodeSelection | ReturnType<typeof TextSelection.near>) => {
		write();
		const block = blockBefore(view, field);
		if (block) view.dispatch(view.state.tr.setSelection(selection(view.state, block)).scrollIntoView());
		view.focus();
	};
	field.addEventListener('input', later);
	field.addEventListener('focus', () => {
		const block = blockBefore(view, field);
		if (block && view.editable) view.dispatch(view.state.tr.setMeta(key, { open: block.pos }).setMeta('addToHistory', false));
	});
	field.addEventListener('blur', () => {
		// Not at once: it may be the editor itself taking the field away.
		window.setTimeout(() => {
			if (view.isDestroyed || document.activeElement === field) return;
			write();
			const block = blockBefore(view, field);
			if (block && key.getState(view.state)?.open === block.pos) view.dispatch(view.state.tr.setMeta(key, { open: null }).setMeta('addToHistory', false));
		});
	});
	field.addEventListener('keydown', (event) => {
		if (event.isComposing) return;
		// ⌘S and the page's other keys: with the words as they are now.
		if (event.metaKey || event.ctrlKey) return write();
		if (event.shiftKey || event.altKey) return;
		if (event.key === 'ArrowUp') {
			event.preventDefault();
			leave((state, { pos }) => NodeSelection.create(state.doc, pos));
		} else if (['Enter', 'Escape', 'ArrowDown'].includes(event.key)) {
			event.preventDefault();
			leave((state, { pos, node }) => TextSelection.near(state.doc.resolve(pos + node.nodeSize), 1) as TextSelection);
		}
	});
	const sync = () => {
		const said = codeCaption(blockBefore(view, field)?.node.attrs.meta);
		field.readOnly = !view.editable;
		if (!timer && document.activeElement !== field && field.value !== said) field.value = said;
	};
	syncs.set(caption, sync);
	// Its place is known once it is in the page.
	queueMicrotask(sync);
	return caption;
}

const fieldAt = (at: number) => Decoration.widget(at, drawCaption, { side: -1, key: 'code-caption', stopEvent: () => true, ignoreSelection: true });

/** The fields of the code blocks with a caption that end between `from` and `to`. */
function captioned(doc: ProseNode, from: number, to: number, claimed: readonly string[]): Decoration[] {
	const found: Decoration[] = [];
	doc.nodesBetween(from, to, (node, pos) => {
		if (node.type.name === 'code_block') {
			if (codeCaption(node.attrs.meta) && takesCaption(node.attrs.language, claimed)) found.push(fieldAt(pos + node.nodeSize));
			return false;
		}
		return !node.isTextblock;
	});
	return found;
}

/** `claimed`: the fences plugins have made theirs, which have their own words. */
export const codeCaptions = (claimed: readonly string[] = []) => $prose(
	() =>
		new Plugin<Shown>({
			key,
			state: {
				init: (_, state) => ({ set: DecorationSet.create(state.doc, captioned(state.doc, 0, state.doc.content.size, claimed)), open: null }),
				apply(tr, shown, before) {
					let { set, open } = shown;
					if (tr.docChanged) {
						if (open !== null) {
							const mapped = tr.mapping.mapResult(open, 1);
							open = tr.doc.nodeAt(mapped.pos)?.type.name === 'code_block' ? mapped.pos : null;
						}
						set = set.map(tr.mapping, tr.doc);
						const range = changedRange(before.doc, tr.doc);
						if (range) {
							// The blocks the change was in and those it touches, from their starts to their ends: looked at again.
							const $from = tr.doc.resolve(range.from);
							const $to = tr.doc.resolve(Math.min(range.toAfter, tr.doc.content.size));
							const from = $from.depth ? $from.before(1) : range.from - ($from.nodeBefore?.nodeSize ?? 0);
							const to = $to.depth ? $to.after(1) : $to.pos;
							const start = tr.doc.resolve(from);
							const stale = set.find(from, to).filter((each) => each.from > start.pos || !start.nodeBefore);
							set = set.remove(stale).add(tr.doc, captioned(tr.doc, from, to, claimed));
						}
					}
					const asked = tr.getMeta(key) as { open: number | null } | undefined;
					if (asked) open = asked.open;
					return set === shown.set && open === shown.open ? shown : { set, open };
				},
			},
			props: {
				decorations(state) {
					const { set, open } = key.getState(state)!;
					const node = open === null ? null : state.doc.nodeAt(open);
					if (open === null || node?.type.name !== 'code_block' || codeCaption(node.attrs.meta)) return set;
					return set.add(state.doc, [fieldAt(open + node.nodeSize)]);
				},
			},
			view(view) {
				claimedBy.set(view.dom, claimed);
				return {
					update: () => view.dom.querySelectorAll('.code-caption').forEach((caption) => syncs.get(caption)?.()),
					destroy: () => void claimedBy.delete(view.dom),
				};
			},
		}),
);
