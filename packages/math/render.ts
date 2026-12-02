import { t } from '@blog/i18n/index.mjs';
import katex from 'katex';
import 'katex/contrib/mhchem';

import { prepareFormula, type EquationLabel } from './equations.mjs';
import { flatFormulaHtml } from './flat-formulas.mjs';
import { katexOptions, lenientOptions } from './katex-options.mjs';

export type MathRenderResult = {
	html: string;
	error?: string;
};

let macros: Record<string, string> = {};
/** An editor's own (one beside the article open shows another article): by its element, marked `data-macros`. */
const owned = new WeakMap<Element, Record<string, string>>();

/**
 * The macros the formulas drawn from now on use (`mergeMacros`: the site's, then the article's); with `root` (an editor's
 * element), those of the formulas drawn in it, whatever the others use (`macrosAt`): each editor its own article's.
 */
export function useMacros(next: Record<string, string>, root?: Element): void {
	if (!root) {
		macros = next;
		return;
	}
	owned.set(root, next);
	root.setAttribute('data-macros', '');
}

/** The macros of a formula drawn at `node` (in an editor): its editor's own (`useMacros` with a root), else the page's. */
export function macrosAt(node: Node | null | undefined): Record<string, string> {
	const element = node?.nodeType === 1 ? (node as Element) : node?.parentElement;
	const root = element?.closest('[data-macros]');
	return (root && owned.get(root)) ?? macros;
}

/** The macros formulas use now: the site's, then the article's. */
export function currentMacros(): Record<string, unknown> {
	return macros;
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : t('无法渲染公式');
}

function escapeHtml(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&#039;');
}

/**
 * For a formula being typed in the RetainNote (`marks`): the editor's own `\htmlClass{pm-math-…}` marks trusted too (the
 * caret, the part it is in, the empty places), and not warned of as not standard.
 */
const markOptions = {
	trust: (context: { command: string; url?: string; class?: string }) =>
		(context.command === '\\href' && Boolean(context.url?.startsWith('#'))) || (context.command === '\\htmlClass' && /^pm-math-[a-z]+$/u.test(context.class ?? '')),
	strict: (code: string) => (code === 'htmlExtension' ? 'ignore' : 'warn'),
};

/**
 * Render trusted application output from untrusted LaTeX source.
 *
 * Parse failures are represented in the returned HTML and `error`; callers do
 * not need a try/catch. `mhchem` is registered on the same KaTeX instance.
 * `\label`s are dropped and `\eqref`s shown from `labels` (`equations.mjs`). Its parts are put in place without
 * positioning where they can be (`flat-formulas.mjs`): the same look, no layer each in WebKit. Without its MathML
 * (`mathml`: with it): the editor took it out of every formula drawn (the caret went into it), after KaTeX made it.
 * `macros`: the page's unless given (an editor's own, `macrosAt`).
 */
export function renderMathHtml(latex: string, displayMode: boolean, labels?: Map<string, EquationLabel>, { marks = false, mathml = false, macros = currentMacros() as Record<string, string>, maxSize }: { marks?: boolean; mathml?: boolean; macros?: Record<string, string>; maxSize?: number } = {}): MathRenderResult {
	const source = prepareFormula(latex, labels);
	const options = { ...katexOptions, ...(marks ? markOptions : {}), ...(maxSize === undefined ? {} : { maxSize }), output: mathml ? 'htmlAndMathml' : 'html' } as const;
	try {
		return {
			html: flatFormulaHtml(katex.renderToString(source, { ...options, macros, displayMode })),
		};
	} catch (error) {
		const message = errorMessage(error);
		try {
			return {
				html: flatFormulaHtml(katex.renderToString(source, { ...options, ...lenientOptions, macros, displayMode })),
				error: message,
			};
		} catch {
			return {
				html: `<span class="katex-error" title="${escapeHtml(message)}">${escapeHtml(latex)}</span>`,
				error: message,
			};
		}
	}
}
