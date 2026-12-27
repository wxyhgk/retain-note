/**
 * How large a block is shown, in its fence's info string: ```` ```widget width=60% fixed-height=480 ````. Read by the blog's
 * build and by the editor, where it is set by dragging the block's edges (@blog/editor-kit/blocks/block-stage.ts).
 */

const PART = /([\w-]+)=(?:"([^"]*)"|'([^']*)'|(\S+))/gu;

/** What `key=…` says in an info string; '' when it is not there. */
export function fenceOption(meta, key) {
	let found = '';
	for (const match of String(meta ?? '').matchAll(PART)) if (match[1].toLowerCase() === key) found = match[2] ?? match[3] ?? match[4] ?? '';
	return found;
}

/** The info string with `key` set to `value` (a word), or without it (''): the rest of it as it was. */
export function withFenceOption(meta, key, value) {
	const text = String(meta ?? '');
	let written = false;
	const next = text.replace(PART, (part, name) => {
		if (name.toLowerCase() !== key) return part;
		if (written || !value) return '';
		written = true;
		return `${name}=${value}`;
	});
	// What was taken out leaves its space behind it; the words of a title keep theirs.
	const kept = next === text ? text : value ? next : next.replace(/"[^"]*"|'[^']*'| {2,}/gu, (part) => (part.startsWith(' ') ? ' ' : part)).trim();
	return value && !written ? `${kept} ${key}=${value}`.trim() : kept;
}

/** A width in percent of the text's (`60%`), from 20 to 99; 0 for anything else (as wide as the text). */
export function shownWidth(text) {
	const value = Number(/^(\d+(?:\.\d+)?)%$/u.exec(String(text ?? '').trim())?.[1] ?? 0);
	return value >= 20 && value < 100 ? Math.round(value) : 0;
}

/** A height in pixels (`480`), from `least` to `most`; 0 for anything else (its own). */
export function shownHeight(text, least = 80, most = 2000) {
	const value = Number(/^(\d+)(?:px)?$/u.exec(String(text ?? '').trim())?.[1] ?? 0);
	return value >= least && value <= most ? value : 0;
}

/** Said to a block by what is in it: Esc pressed in a frame's page, which the page around does not hear (block-stage.ts). */
export const STAGE_LEAVE = 'retainnote:stage-leave';
