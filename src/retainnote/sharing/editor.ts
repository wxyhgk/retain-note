import { EditorState, StateEffect, StateField, type Range as Span, type Text } from '@codemirror/state';
import { Decoration, EditorView, keymap, WidgetType, MatchDecorator, ViewPlugin } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown, markdownKeymap } from '@codemirror/lang-markdown';
import { collab } from '@codemirror/collab';
import { color, type Member, type Thread } from './types';

class Caret extends WidgetType {
	constructor(readonly name: string, readonly ink: string) { super(); }
	eq(other: Caret) { return this.ink === other.ink && this.name === other.name; }
	toDOM() {
		const caret = document.createElement('span');
		caret.className = 'rn-caret';
		caret.style.color = this.ink;
		const tag = document.createElement('span');
		tag.dataset.member = this.name;
		tag.setAttribute('aria-hidden', 'true');
		tag.style.backgroundColor = this.ink;
		caret.append(tag);
		return caret;
	}
}

const marks = StateEffect.define<Span<Decoration>[]>();
const highlights = StateField.define({
	create: () => Decoration.none,
	update(value, tr) {
		for (const effect of tr.effects) if (effect.is(marks)) return Decoration.set(effect.value, true);
		return value.map(tr.changes);
	},
	provide: field => EditorView.decorations.from(field),
});

export function decorate(doc: Text, threads: Thread[], people: Member[], me: string) {
	const list: Span<Decoration>[] = [];
	for (const { range, id, resolved } of threads) {
		if (resolved || !range || range.detached || range.to > doc.length || range.from >= range.to) continue;
		list.push(Decoration.mark({ class: 'rn-annotation', attributes: { 'data-thread': id } }).range(range.from, range.to));
	}
	for (const { range, active, id, name } of people) {
		if (me === id || !active || !range || range.to > doc.length) continue;
		const ink = color(id);
		if (range.from !== range.to) list.push(Decoration.mark({ attributes: { style: `background-color:color-mix(in srgb, ${ink} 16%, transparent)` } }).range(range.from, range.to));
		list.push(Decoration.widget({ widget: new Caret(name, ink), side: 1 }).range(range.to));
	}
	return marks.of(list);
}

const headingMatch = new MatchDecorator({
	regexp: /^#{1,6} .+$/gu,
	decoration: Decoration.mark({ class: 'rn-heading' }),
});
const headings = ViewPlugin.define(view => ({
	decorations: headingMatch.createDeco(view),
	update(update) { this.decorations = headingMatch.updateDeco(update, this.decorations); },
}), { decorations: value => value.decorations });

export function editorState(body: string, version: number, id: string) {
	return EditorState.create({
		doc: body,
		extensions: [
			collab({ startVersion: version, clientID: id }), history(), highlights, headings, EditorView.lineWrapping,
			keymap.of([...historyKeymap, ...markdownKeymap, ...defaultKeymap]), markdown(),
			EditorView.contentAttributes.of({ 'aria-label': 'Markdown', spellcheck: 'true' }),
		],
	});
}

export function format(view: EditorView, prefix: string, suffix = '') {
	const { from, to } = view.state.selection.main;
	const start = suffix ? from : view.state.doc.lineAt(from).from;
	const selected = view.state.sliceDoc(start, to);
	view.dispatch({
		changes: { from: start, to, insert: prefix + selected + suffix },
		selection: { anchor: from + prefix.length, head: to + prefix.length },
	});
	view.focus();
}
