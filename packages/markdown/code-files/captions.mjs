import { fenceOption, withFenceOption } from '../widgets/fence-size.mjs';

/**
 * The words under a code block or a diagram, as a picture's caption is: `caption="…"` on the fence's line,
 * ```` ```python caption="收敛曲线" ````, read by the blog's build and the editor. Other Markdown apps read the first word
 * there as the language and leave the rest alone, so they show the code as ever.
 */

/** What a fence's caption says; '' for one without. */
export const codeCaption = (/** @type {unknown} */ meta) => fenceOption(meta, 'caption').trim();

/**
 * The info string with this caption, or without one (empty); the rest of it as it was. In quotes of the kind the words
 * do not use; with both in them, the double ones are written ” (a fence has no way to say a quote in quotes).
 * @param {unknown} meta
 * @param {string} words
 */
export function withCodeCaption(meta, words) {
	const line = String(words ?? '').replace(/\s+/gu, ' ').trim();
	const value = !line ? '' : !line.includes('"') ? `"${line}"` : !line.includes("'") ? `'${line}'` : `"${line.replaceAll('"', '”')}"`;
	return withFenceOption(meta, 'caption', value);
}

/** The fences of plugins that take one: the others show a picture or a page with words of their own. */
const PLUGINS = new Set(['mermaid']);

/** Whether a block of this language takes a caption; `claimed`: the fences plugins have made theirs. */
export function takesCaption(/** @type {unknown} */ language, /** @type {readonly string[]} */ claimed = []) {
	const name = String(language ?? '').trim().toLowerCase();
	return PLUGINS.has(name) || !['database', 'math', ...claimed].includes(name);
}
