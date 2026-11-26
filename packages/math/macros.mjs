import { mergeMacros } from './katex-options.mjs';
import siteMacros from './macros.json' with { type: 'json' };

/**
 * The macros an article's formulas use, in the blog and in the RetainNote: the
 * site's (`macros.json`), then the article's own `macros:`, which win.
 */
export function macrosFor(articleMacros) {
	return mergeMacros(siteMacros, articleMacros);
}
