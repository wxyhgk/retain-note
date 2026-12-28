import { fenceOption, withFenceOption } from '@blog/markdown/widgets/fence-size.mjs';

/**
 * ```mermaid blocks: what their fence says of how they are shown, for the blog's build and the editor. The diagram is
 * shown by itself; its code instead, or the two of them, is a word after the language, ```` ```mermaid view=code ````
 * and ```` ```mermaid view=both ````, which other Markdown apps leave alone (they read the first word).
 */

export const MERMAID_LANGUAGE = 'mermaid';

/** @typedef {'picture' | 'both' | 'code'} DiagramView */

/** @param {unknown} meta @returns {DiagramView} */
export function diagramView(meta) {
	const written = fenceOption(meta, 'view').toLowerCase();
	return written === 'code' || written === 'both' ? written : 'picture';
}

/** The info string for this view, the rest of it as it was. @param {unknown} meta @param {DiagramView} view */
export const withDiagramView = (meta, view) => withFenceOption(meta, 'view', view === 'picture' ? '' : view);

/** What a new diagram starts as: the least there is to change. */
export const MERMAID_STARTER = 'flowchart LR\n  A[开始] --> B[结束]'; // i18n-ignore: written into the article

/** What the diagram is called (`accTitle:`, or `title:` in its front matter); '' when it is not. @param {string} code */
export function diagramTitle(code) {
	const front = /^\s*---[^\S\n]*\n([\s\S]*?)\n[^\S\n]*---/u.exec(code)?.[1] ?? '';
	const said = /^[^\S\n]*accTitle[^\S\n]*:[^\S\n]*(.+)$/mu.exec(code)?.[1] ?? /^title[^\S\n]*:[^\S\n]*(.+)$/mu.exec(front)?.[1] ?? '';
	return said.trim().replace(/^(["'])(.*)\1$/u, '$2');
}

/**
 * The line of `code` that Mermaid calls `line`: it counts them once it has taken out the front matter, the `%%{…}%%`
 * directives, the comments (with the empty lines before them) and what is empty at the top. What it could not finish
 * at the end of the text is the last line that says something.
 * @param {string} code
 * @param {number} line
 * @returns {{ line: number, text: string }}
 */
export function sourceLine(code, line) {
	let text = code.replace(/\r\n?/gu, '\n');
	const lines = text.split('\n');
	/** Where each character left was. */
	let from = Array.from({ length: text.length }, (_, at) => at);
	/** @param {RegExp} pattern */
	const without = (pattern) => {
		const cuts = [...text.matchAll(pattern)].map((match) => [match.index, match.index + match[0].length]);
		for (const [start, end] of cuts.reverse()) {
			text = text.slice(0, start) + text.slice(end);
			from = [...from.slice(0, start), ...from.slice(end)];
		}
	};
	without(/^-{3}\s*\n[\s\S]*?\n-{3}\s*\n+/gu);
	without(/%%\{[\s\S]*?\}%%/gu);
	without(/^\s*%%(?!\{)[^\n]+\n?/gmu);
	without(/^\s+/gu);
	const last = text.trimEnd().split('\n').length;
	const wanted = Math.min(Math.max(1, line), last);
	let start = 0;
	for (let passed = 1; passed < wanted; passed += 1) start = text.indexOf('\n', start) + 1;
	const at = lines.length > 1 ? code.replace(/\r\n?/gu, '\n').slice(0, from[start] ?? 0).split('\n').length : 1;
	return { line: at, text: (lines[at - 1] ?? '').trim() };
}
