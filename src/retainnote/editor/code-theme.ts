import { syntaxHighlighting } from '@codemirror/language';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { classHighlighter } from '@lezer/highlight';

/**
 * A code block's colours: the page's own (`--retainnote-code-…`, light and dark: design.css; the `tok-…` classes are
 * coloured in retainnote-page.css), as the AI panel's code has. Crepe's One Dark is made for a dark ground: on the
 * light page its plain text was a grey of 2:1.
 *
 * `CODE_THEME` stands for Crepe's `theme` (false: none; Crepe merges what it is given into its default, a theme of our
 * own would be mixed with One Dark), `codeTheme()` goes in its extensions.
 */
export const CODE_THEME = false as unknown as Extension;

export const codeTheme = (): Extension => [
	syntaxHighlighting(classHighlighter),
	EditorView.theme({
		'&': { color: 'rgb(var(--gray-dark))' },
		'.cm-content': { caretColor: 'rgb(var(--gray-dark))' },
		'.cm-cursor, .cm-dropCursor': { borderLeftColor: 'rgb(var(--gray-dark))' },
		'&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': { backgroundColor: 'var(--retainnote-text-select)' },
		'.cm-selectionMatch': { backgroundColor: 'var(--retainnote-selected)' },
		'&.cm-focused .cm-matchingBracket': { backgroundColor: 'var(--retainnote-pressed)' },
		'&.cm-focused .cm-nonmatchingBracket': { backgroundColor: 'transparent', color: 'var(--danger)' },
		'.cm-gutters': { color: 'rgb(var(--gray))', border: 'none' },
		'.cm-foldPlaceholder': { border: 'none', backgroundColor: 'var(--retainnote-selected)', color: 'rgb(var(--gray))' },
		'.cm-tooltip': { border: 'none', borderRadius: 'var(--retainnote-radius-md)', backgroundColor: 'var(--surface-raised)', boxShadow: 'var(--retainnote-shadow-pop)', color: 'rgb(var(--gray-dark))' },
		'.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--retainnote-selected)', color: 'inherit' },
	}),
];
