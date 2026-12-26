import { EditorState, TextSelection, type Transaction } from '@milkdown/prose/state';
import { EditorView, Decoration, DecorationSet } from '@milkdown/prose/view';
import { keymap } from '@milkdown/prose/keymap';
import { baseKeymap, toggleMark } from '@milkdown/prose/commands';
import { EditorView as SourceView } from '@codemirror/view';
import { Compartment, StateEffect } from '@codemirror/state';
import { undo, redo } from '@codemirror/commands';
import { t } from '@blog/i18n/index.mjs';
import type { PageChannel } from './channel';
import { color, writable, type Range } from './types';
import { project, richDoc, schema } from './rich-document';

type MapPositions = ReturnType<typeof project>;

function presence(channel: PageChannel, state: EditorState, map: MapPositions) {
	const info = channel.state();
	if (info.dirty) return DecorationSet.empty;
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

/** A contiguous text change. Never send half of a surrogate pair. */
function difference(before: string, after: string) {
	let from = 0, to = before.length, end = after.length;
	while (from < to && from < end && before[from] === after[from]) from++;
	if (/[\uDC00-\uDFFF]/u.test(before.charAt(from))) from--;
	while (to > from && end > from && before[to - 1] === after[end - 1]) { to--; end--; }
	if (/[\uDC00-\uDFFF]/u.test(before.charAt(to))) { to++; end++; }
	return { from, to, insert: after.slice(from, end) };
}

function selection(map: MapPositions, source: SourceView) {
	const { anchor, head } = source.state.selection.main;
	return { anchor: map.pm(anchor, anchor > head), head: map.pm(head, head > anchor) };
}

const observe = new Compartment();

/** The CodeMirror state is the text buffer for the shared CRDT, Markdown mode, and local
 * undo. The visual editor owns only the selection and presentation of that buffer. */
export function mountRich(host: HTMLElement, channel: PageChannel, source: SourceView) {
	const doc = richDoc(source.state.doc.toString());
	let map = project(doc);
	let sending = false;
	const canEdit = () => writable(channel.state().role) && !channel.state().ended;
	const initial = selection(map, source);
	function update(tr: Transaction) {
		if (tr.docChanged && !canEdit()) return;
		const state = editor.state.apply(tr);
		const previous = map.source;
		if (tr.docChanged) map = project(state.doc);
		editor.updateState(state);
		const { anchor, head } = state.selection;
		sending = true;
		try {
			source.dispatch({
				changes: map.source !== previous ? difference(previous, map.source) : undefined,
				selection: { anchor: map.md(anchor, anchor > head), head: map.md(head, head > anchor) },
				userEvent: tr.docChanged ? 'input.type' : 'select',
			});
		} finally { sending = false; }
	}
	function style(kind: string) {
		if (!canEdit()) return false;
		if (kind === 'strong' || kind === 'em' || kind === 'link') {
			const href = kind === 'link' ? window.prompt(t('链接地址'), 'https://')?.trim() : '';
			if (kind === 'link' && (!href || !/^https?:\/\/[^\s()]+$/iu.test(href))) return false;
			const attrs = href ? { open: '[', close: '](' + href + ')' } : undefined;
			toggleMark(schema.marks[kind]!, attrs)(editor.state, editor.dispatch);
		} else {
			const tr = editor.state.tr;
			const { from, to } = tr.selection;
			tr.doc.nodesBetween(from, to, (line, at) => {
				if (line.type !== schema.nodes.line || line.attrs.literal) return false;
				tr.setNodeMarkup(at, undefined, { prefix: line.attrs.prefix === kind ? '' : kind });
				return false;
			});
			editor.dispatch(tr);
		}
		editor.focus();
		return true;
	}
	function newline() {
		if (!canEdit()) return false;
		const tr = editor.state.tr.deleteSelection();
		const { $head } = tr.selection;
		const { prefix, literal } = $head.parent.attrs;
		if (prefix && !$head.parent.textContent) {
			editor.dispatch(tr.setNodeMarkup($head.before(), undefined, { prefix: '' }));
			return true;
		}
		const continuation = String(prefix).replace(/^#+\s*/u, '').replace(/\[[xX]\]/u, '[ ]');
		tr.split($head.pos, 1, [{ type: schema.nodes.line!, attrs: { prefix: continuation, literal } }]);
		editor.dispatch(tr.scrollIntoView());
		return true;
	}
	function extend(end: boolean) {
		const { selection, tr, doc } = editor.state;
		const chosen = document.getSelection();
		const anchor = chosen?.anchorNode && editor.dom.contains(chosen.anchorNode)
			? editor.posAtDOM(chosen.anchorNode, chosen.anchorOffset) : selection.anchor;
		const head = end ? selection.$head.end() : selection.$head.start();
		editor.dispatch(tr.setSelection(TextSelection.create(doc, anchor, head)).scrollIntoView());
		return true;
	}
	const editor = new EditorView(host, {
		state: EditorState.create({
			doc,
			selection: TextSelection.create(doc, initial.anchor, initial.head),
			plugins: [
				keymap({
					'Mod-z': () => canEdit() && undo(source), 'Mod-y': () => canEdit() && redo(source),
					'Mod-Shift-z': () => canEdit() && redo(source),
					// A remote caret widget at column zero is not a line boundary.
					'Shift-Home': () => extend(false), 'Shift-End': () => extend(true),
					'Mod-b': () => style('strong'), 'Mod-i': () => style('em'), Enter: newline, 'Shift-Enter': newline,
					Backspace: () => {
						const { empty, $head } = editor.state.selection;
						if (!empty || $head.parentOffset || !$head.parent.attrs.prefix) return false;
						editor.dispatch(editor.state.tr.setNodeMarkup($head.before(), undefined, { prefix: '' }));
						return true;
					},
				}),
				keymap(baseKeymap),
			],
		}),
		dispatchTransaction: update,
		attributes: { 'aria-label': t('协作正文'), role: 'textbox', 'aria-multiline': 'true', tabindex: '0' },
		editable: canEdit,
		decorations: state => presence(channel, state, map),
		handleDOMEvents: {
			focus: () => { channel.richActive = true; return false; },
			blur: () => { channel.richActive = false; return false; },
			click: (_, event) => {
				const button = (event.target as HTMLElement).closest('button[role=checkbox]');
				if (!button || !canEdit()) return false;
				const pos = editor.posAtDOM(button.parentElement!, 0);
				const line = editor.state.doc.resolve(pos);
				if (!line.depth) return false;
				const prefix = String(line.parent.attrs.prefix).replace(/\[([ xX])\]/u, (_, value) => value === ' ' ? '[x]' : '[ ]');
				editor.dispatch(editor.state.tr.setNodeMarkup(line.before(), undefined, { prefix }));
				return true;
			},
			// No browser HTML parsing for untrusted clipboard content or dropped files.
			drop: (_, event) => { event.preventDefault(); return true; },
			paste: (_, event) => {
				event.preventDefault();
				const insert = event.clipboardData?.getData('text/plain').replace(/\r\n?/gu, '\n');
				if (insert && canEdit()) {
					const { from, to } = source.state.selection.main;
					source.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, userEvent: 'input.paste' });
				}
				return true;
			},
		},
	});

	function sync(changed: boolean) {
		if (sending || editor.isDestroyed) return;
		const tr = editor.state.tr;
		if (changed) {
			const next = richDoc(source.state.doc.toString());
			map = project(next);
			// Preserve DOM nodes outside the changed range, especially an active
			// composition in a different paragraph. Repeated characters can make
			// the common prefix and suffix overlap (e.g. 插入 '一' before '一').
			const start = tr.doc.content.findDiffStart(next.content);
			const end = tr.doc.content.findDiffEnd(next.content);
			if (start != null && end) {
				const overlap = Math.max(0, start - Math.min(end.a, end.b));
				tr.replace(start, end.a + overlap, next.slice(start, end.b + overlap));
				// An open slice crossing lines of different types may be fitted by
				// the schema. Never let an adjusted slice diverge from shared text.
				if (!tr.doc.eq(next)) tr.replaceWith(0, tr.doc.content.size, next.content);
			}
		}
		const { anchor, head } = selection(map, source);
		tr.setSelection(TextSelection.create(tr.doc, anchor, head));
		editor.updateState(editor.state.apply(tr));
	}
	const listener = SourceView.updateListener.of(change => {
		if (change.docChanged || change.selectionSet) sync(change.docChanged);
	});
	source.dispatch({ effects: observe.get(source.state)
		? observe.reconfigure(listener) : StateEffect.appendConfig.of(observe.of(listener)) });
	const change = channel.subscribe(() => {
		if (!sending && !editor.isDestroyed) editor.setProps({ editable: canEdit });
	});
	function jump(event: Event) {
		const { from } = (event as CustomEvent<Range>).detail;
		const pos = editor.domAtPos(map.pm(from));
		(pos.node.nodeType === Node.TEXT_NODE ? pos.node.parentElement : pos.node as HTMLElement)?.scrollIntoView({ block: 'center' });
	}
	// A read-only selection does not always dispatch a ProseMirror transaction.
	function captureSelection() {
		if (editor.isDestroyed) return;
		const chosen = document.getSelection();
		if (!chosen?.anchorNode || !chosen.focusNode || !editor.dom.contains(chosen.anchorNode) || !editor.dom.contains(chosen.focusNode)) return;
		const anchor = editor.posAtDOM(chosen.anchorNode, chosen.anchorOffset);
		const head = editor.posAtDOM(chosen.focusNode, chosen.focusOffset);
		if (anchor === head && canEdit()) return;
		const start = map.md(anchor, anchor > head);
		const end = map.md(head, head > anchor);
		if (source.state.selection.main.anchor !== start || source.state.selection.main.head !== end) {
			source.dispatch({ selection: { anchor: start, head: end } });
		}
	}
	function selectionChanged() { if (!canEdit()) captureSelection(); }
	document.addEventListener('selectionchange', selectionChanged);
	source.dom.addEventListener('rn-jump', jump);
	return {
		style, captureSelection, focus: () => editor.focus(),
		destroy() {
			change();
			channel.richActive = false;
			document.removeEventListener('selectionchange', selectionChanged);
			source.dom.removeEventListener('rn-jump', jump);
			editor.destroy();
			if (channel.editor() === source && !channel.state().ended) source.dispatch({ effects: observe.reconfigure([]) });
		},
	};
}
