import { Plugin, TextSelection, type EditorState } from '@milkdown/prose/state';
import type { Node as ProseNode } from '@milkdown/prose/model';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/prose/view';
import type { PageChannel } from './channel';
import { positions } from './native-positions';
import { color, type Range } from './types';

type MapPositions = ReturnType<typeof positions>;

function presence(channel: PageChannel, state: EditorState, map: MapPositions) {
	const info = channel.state();
	if (info.ended) return DecorationSet.empty;
	const marks: Decoration[] = [];
	for (const { id, resolved, range } of info.threads) {
		if (!range || resolved || range.detached || range.to > map.source.length) continue;
		const start = map.pm(range.from), end = map.pm(range.to, true);
		if (start < end) marks.push(Decoration.inline(start, end, { class: 'rn-annotation', 'data-thread': id }));
	}
	for (const { id, active, range, name } of info.people) {
		if (!range || id === info.id || !active || range.to > map.source.length) continue;
		const ink = color(id);
		const start = map.pm(range.from), end = map.pm(range.to);
		if (start < end) marks.push(Decoration.inline(start, end, { style: 'background-color:color-mix(in srgb, ' + ink + ' 16%, transparent)' }));
		marks.push(Decoration.widget(end, () => {
			const caret = document.createElement('span');
			caret.className = 'rn-caret';
			caret.style.color = ink;
			const label = document.createElement('span');
			label.setAttribute('aria-hidden', 'true');
			label.dataset.member = name;
			label.style.backgroundColor = ink;
			caret.append(label);
			return caret;
		}, { key: id + ':' + name, side: 1 }));
	}
	return DecorationSet.create(state.doc, marks);
}

/** A view-only plugin. It must never replace a Milkdown document, steal focus,
 * change the article's undo stack, or end an IME composition on a presence event. */
export function bindPresence(channel: PageChannel, view: EditorView): () => void {
	const source = channel.editor()!;
	let doc: ProseNode | undefined;
	let buffer: typeof source.state.doc | undefined;
	let mapping: MapPositions;
	let disposed = false;
	let frame = 0;
	function map() {
		if (doc !== view.state.doc || buffer !== source.state.doc) {
			doc = view.state.doc;
			buffer = source.state.doc;
			mapping = positions(doc, buffer.toString());
		}
		return mapping;
	}
	function capture() {
		if (disposed || view.isDestroyed || view.composing) return;
		let { anchor, head } = view.state.selection;
		// Read-only viewers can select text without a ProseMirror transaction.
		const sel = view.dom.ownerDocument.getSelection();
		if (sel?.anchorNode && sel.focusNode && view.dom.contains(sel.anchorNode) && view.dom.contains(sel.focusNode)) {
			anchor = view.posAtDOM(sel.anchorNode, sel.anchorOffset);
			head = view.posAtDOM(sel.focusNode, sel.focusOffset);
		} else if (!view.editable) return;
		const positions = map();
		const start = positions.md(anchor, anchor > head);
		const end = positions.md(head, head > anchor);
		const last = source.state.selection.main;
		if (start !== last.anchor || end !== last.head) source.dispatch({ selection: { anchor: start, head: end }, userEvent: 'select' });
	}
	function afterChange() {
		if (frame || disposed) return;
		frame = requestAnimationFrame(() => {
			frame = 0;
			if (disposed || view.isDestroyed || view.composing) return;
			if (view.hasFocus() || !view.editable) capture();
			view.setProps({});
		});
	}
	const focus = () => { channel.editorActive = true; afterChange(); };
	const blur = () => { channel.editorActive = false; };
	function jump(event: Event) {
		if (view.isDestroyed) return;
		const { from, to, select } = (event as CustomEvent<Range & { select: boolean }>).detail;
		const mapping = map();
		const start = mapping.pm(from);
		if (select) {
			const doc = view.state.doc;
			const selection = TextSelection.between(doc.resolve(start), doc.resolve(mapping.pm(to, true)));
			view.dispatch(view.state.tr.setSelection(selection).setMeta('addToHistory', false));
			view.focus();
		}
		const { node } = view.domAtPos(start);
		(node.nodeType === Node.TEXT_NODE ? node.parentElement : node as HTMLElement)?.scrollIntoView({ block: 'center' });
	}
	const plugin = new Plugin({
		props: { decorations(state) {
			const info = channel.state();
			if (!info.threads.length && !info.people.some(peer => peer.active && peer.id !== info.id)) return null;
			return presence(channel, state, map());
		} },
		view: () => ({
			update(view, previous) {
				if (view.state.doc !== previous.doc || !view.state.selection.eq(previous.selection)) afterChange();
			},
		}),
	});
	view.setProps({ plugins: [...(view.props.plugins ?? []), plugin] });
	view.dom.addEventListener('focus', focus);
	view.dom.addEventListener('blur', blur);
	view.dom.addEventListener('compositionend', afterChange);
	document.addEventListener('selectionchange', capture);
	source.dom.addEventListener('rn-capture', capture);
	source.dom.addEventListener('rn-jump', jump);
	const stop = channel.subscribe(afterChange);
	channel.editorActive = view.hasFocus();
	afterChange();
	return () => {
		disposed = true;
		stop();
		cancelAnimationFrame(frame);
		channel.editorActive = false;
		view.dom.removeEventListener('focus', focus);
		view.dom.removeEventListener('blur', blur);
		view.dom.removeEventListener('compositionend', afterChange);
		document.removeEventListener('selectionchange', capture);
		source.dom.removeEventListener('rn-capture', capture);
		source.dom.removeEventListener('rn-jump', jump);
		if (!view.isDestroyed) view.setProps({ plugins: view.props.plugins?.filter(p => p !== plugin) });
	};
}
