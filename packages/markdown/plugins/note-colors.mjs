// From Ramet: packages/shared/src/md-dialect/colors.ts (AGPL; its palette, Notion's nine colours)

/**
 * The colours words may be written in, or on: their names, and the light page's hex for what does not know the names.
 *
 * The editor keeps a colour's name only (`data-color="red"`), and draws it from the page's own colours
 * (`--note-red`, `--note-red-wash` in @blog/ui/global.css), a dark page's too. The Markdown carries the light hex as well,
 * as inline CSS, so GitHub, Typora, Obsidian and the blog show the colour though they know no names:
 *
 *     <span data-color="red" style="color: #d44c47">红字</span>
 *     <mark data-color="blue" style="background: #e7f3f8">蓝底</mark>
 *
 * `<mark>` without a colour is the highlight there was before (⇧⌘H, `==…==`), drawn as it always was.
 */

export const COLOR_NAMES = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];

/** @param {unknown} value */
export function isColorName(value) {
	return typeof value === 'string' && COLOR_NAMES.includes(value);
}

/** @type {Record<string, string>} */
export const TEXT_HEX = {
	gray: '#787774',
	brown: '#9f6b53',
	orange: '#d9730d',
	yellow: '#cb912f',
	green: '#448361',
	blue: '#337ea9',
	purple: '#9065b0',
	pink: '#c14c8a',
	red: '#d44c47',
};

/** @type {Record<string, string>} */
export const BG_HEX = {
	gray: '#f1f1ef',
	brown: '#f4eeee',
	orange: '#fbecdd',
	yellow: '#fbf3db',
	green: '#edf3ec',
	blue: '#e7f3f8',
	purple: '#f6f3f9',
	pink: '#faf1f5',
	red: '#fdebec',
};

/** The colour named in a tag's attributes (`data-color="red"`), or '' for none known. */
export function colorIn(attributes) {
	const found = /\bdata-color\s*=\s*(?:"([^"]*)"|'([^']*)'|([a-z]+))/iu.exec(String(attributes ?? ''));
	const name = (found?.[1] ?? found?.[2] ?? found?.[3] ?? '').toLowerCase();
	return isColorName(name) ? name : '';
}

/** The inline CSS a colour is written with for other readers: the text's, or (`mark`) the background's. */
export function colorStyle(tag, color) {
	if (!isColorName(color)) return '';
	return tag === 'mark' ? `background: ${BG_HEX[color]}` : `color: ${TEXT_HEX[color]}`;
}

/** The opening tag a mark is written with: `<mark>`, `<mark data-color="blue" style="…">`, `<span data-color="red" style="…">`. */
export function openingTag(tag, color = '') {
	if (!isColorName(color)) return `<${tag}>`;
	return `<${tag} data-color="${color}" style="${colorStyle(tag, color)}">`;
}
