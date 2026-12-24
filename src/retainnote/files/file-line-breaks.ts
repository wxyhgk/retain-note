// Adapted from Kettu src/shared/editor-text.ts and
// src/renderer/src/features/files/code-editor-line-breaks.ts (AGPL-3.0).
import { invertedEffects } from '@codemirror/commands';
import { StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state';

// A compact string of one symbol per *logical* break, so history events can
// share prior snapshots and slicing one never cuts a CRLF in half.
const endings: Record<string, string> = { L: '\n', W: '\r\n', R: '\r' };
type Breaks = { sequence: string; primary: string };
const restore = StateEffect.define<Breaks>();
const breaks = StateField.define<Breaks>({
	create: () => ({ sequence: '', primary: 'L' }),
	update(previous, tr) {
		// CodeMirror composes undo effects newest to oldest.
		for (let i = tr.effects.length - 1; i >= 0; i--) {
			const effect = tr.effects[i]!;
			if (effect.is(restore)) return effect.value;
		}
		if (!tr.docChanged) return previous;
		const { sequence, primary } = previous;
		const doc = tr.startState.doc;
		let cursor = 0;
		let next = '';
		tr.changes.iterChanges((from, to, _fromB, _toB, insert) => {
			const first = doc.lineAt(from);
			const last = doc.lineAt(to);
			if (first.number === last.number && insert.lines === 1) return;
			// Enter at EOL keeps the old line's ending. Backspace on that new
			// blank line must remove the inserted ending, not the old one.
			const atEnd = from === first.to && first.number < doc.lines;
			const enter = atEnd && from === to && insert.lines > 1 && insert.line(1).length === 0;
			const remove = atEnd && last.number === first.number + 1 && last.number < doc.lines && !insert.length && !last.length;
			const start = first.number - 1 + Number(enter || remove);
			next += sequence.slice(cursor, start) + primary.repeat(insert.lines - 1);
			cursor = Math.max(cursor, start, last.number - 1 + Number(remove));
		});
		if (!cursor && !next) return previous;
		next += sequence.slice(cursor);
		return next === sequence ? previous : { primary, sequence: next };
	},
});

export function fileLineBreaks(text: string): Extension {
	const counts = new Map<string, number>();
	const sequence = text.replace(/[^\r\n]+|\r\n?|\n/gu, (part) => {
		const code = part === '\n' ? 'L' : part === '\r\n' ? 'W' : part === '\r' ? 'R' : '';
		if (code) counts.set(code, (counts.get(code) ?? 0) + 1);
		return code;
	});
	// Stable sorting breaks ties in favor of the first physical ending.
	const primary = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'L';
	return [
		breaks.init(() => ({ sequence, primary })),
		invertedEffects.of((tr) => {
			const old = tr.startState.field(breaks);
			return tr.docChanged && old !== tr.state.field(breaks) ? [restore.of(old)] : [];
		}),
	];
}

export function fileText(state: EditorState): string {
	const { sequence, primary } = state.field(breaks);
	let index = 0;
	return state.doc.toString().replace(/\n/gu, (_, offset: number, text: string) => {
		const i = index++;
		const symbol = sequence[i] ?? primary;
		// A bare CR immediately followed by LF would swallow a blank line.
		if (symbol === 'R' && primary === 'R' && sequence[i + 1] === 'L' && text[offset + 1] === '\n') return '\r\n';
		if (symbol === 'L' && primary !== 'R' && sequence[i - 1] === 'R' && text[offset - 1] === '\n') return '\r\n';
		return endings[symbol]!;
	});
}

export function sameFileText(a: EditorState, b: EditorState): boolean {
	return a.doc.eq(b.doc) && a.field(breaks).sequence === b.field(breaks).sequence;
}
