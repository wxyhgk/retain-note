import { indentUnit } from '@codemirror/language';
import { Compartment, type Extension } from '@codemirror/state';
import { ViewPlugin, type EditorView, type ViewUpdate } from '@codemirror/view';

/** Languages indented by four spaces when their code says nothing yet (PEP 8; Fortran and Julia as written in it). */
const FOUR = new Set(['python', 'py', 'julia', 'fortran', 'f90']);

/**
 * The indent a code block's Tab and ⇧Tab go by, as SiYuan finds it: from what its code already uses (a tab, or the
 * widest of four and two spaces that every indent is a multiple of), else from its language; null for CodeMirror's
 * own (two spaces). A Python block indented by four was outdented by two, out of line with the rest.
 */
export function indentOfCode(text: string, language = ''): string | null {
	const indents = text
		.split('\n')
		.filter((line) => line.trim())
		.map((line) => /^[ \t]*/u.exec(line)![0])
		.filter(Boolean);
	if (indents.some((indent) => indent.startsWith('\t'))) return '\t';
	const widths = indents.map((indent) => indent.length);
	if (widths.length) {
		if (widths.every((width) => width % 4 === 0)) return '    ';
		if (widths.every((width) => width % 2 === 0)) return '  ';
		return null;
	}
	return FOUR.has(language.trim().toLowerCase()) ? '    ' : null;
}

/** The language a code block of the article is in, as its picker shows it. */
const languageOf = (view: EditorView): string => view.dom.closest('.milkdown-code-block')?.querySelector('.language-button')?.textContent ?? '';

/** Each code block's indent unit kept to what its code uses (indentOfCode), found again as it changes. */
export function codeIndentByContent(): Extension {
	const unit = new Compartment();
	const fit = (view: EditorView, now: string) => {
		const wanted = indentOfCode(view.state.doc.toString(), languageOf(view)) ?? '  ';
		if (wanted === now) return now;
		// Not while CodeMirror is updating: a reconfiguration is a transaction of its own.
		queueMicrotask(() => {
			if (view.dom.isConnected) view.dispatch({ effects: unit.reconfigure(indentUnit.of(wanted)) });
		});
		return wanted;
	};
	const plugin = ViewPlugin.fromClass(
		class {
			current = '  ';
			timer: ReturnType<typeof setTimeout> | undefined;
			constructor(view: EditorView) {
				// Its language button is put beside it a moment after it is made.
				requestAnimationFrame(() => {
					this.current = fit(view, this.current);
				});
			}
			update(update: ViewUpdate) {
				if (!update.docChanged) return;
				// Once the typing pauses: a long block is not read again at each key.
				clearTimeout(this.timer);
				this.timer = setTimeout(() => {
					this.current = fit(update.view, this.current);
				}, 300);
			}
			destroy() {
				clearTimeout(this.timer);
			}
		},
	);
	return [unit.of(indentUnit.of('  ')), plugin];
}
