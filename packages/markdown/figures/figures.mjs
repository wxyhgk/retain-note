/**
 * Pictures as figures, the same on the blog and in the RetainNote: an image
 * alone in its paragraph is a figure; its alt text is the caption, numbered
 * 图 1, 图 2…; `{width=60%}` right after it sets its width (Pandoc's way), `{align=left}` where it sits,
 * `{alt="…"}` what it says to who cannot see it, when not the caption (Pandoc's way too). One cropped in the RetainNote
 * is a picture of its own, and says which it was cut from: `{original="./img/a.png" crop=x,y,width,height}`.
 */

/** `{…}` right after an image: its attributes, as written. */
const ATTRIBUTES = /^\{([^{}\n]*)\}/;

/** One attribute (`width=60%`, `alt="a b"`), or anything else written among them (`#fig:pes`). */
const ATTRIBUTE = /([^\s=]+)\s*=\s*("[^"]*"|'[^']*'|[^\s"']+)|\S+/g;

/** What `name` is given as, its quotes off; null when it is not there. */
function attribute(attributes, name) {
	for (const match of (attributes ?? '').matchAll(ATTRIBUTE)) if (match[1] === name) return match[2].replace(/^(["'])(.*)\1$/, '$2');
	return null;
}

/** The attributes but these, each as written. */
function without(attributes, ...names) {
	return [...(attributes ?? '').matchAll(ATTRIBUTE)].filter((match) => !names.includes(match[1])).map((match) => match[0]).join(' ');
}

const join = (...parts) => parts.filter(Boolean).join(' ');

/** Alt texts that only say "a picture", as exports and uploads write them. */
const GENERIC_ALT = /^(?:image|img|picture|photo|图片|图像)$/i;

/**
 * The attribute block at the start of `text` (`{width=60%} …`): what it holds,
 * and how long it is. Null when `text` does not start with one.
 */
export function leadingAttributes(text) {
	const match = ATTRIBUTES.exec(text);
	return match ? { attributes: match[1].trim(), length: match[0].length } : null;
}

/** The attributes when `text` is nothing but an attribute block (spaces aside). */
export function onlyAttributes(text) {
	const found = leadingAttributes(text.trimStart());
	return found && !text.trimStart().slice(found.length).trim() ? found.attributes : null;
}

/** The words a node after an image holds, as written: text, an address in it GFM made a link of, `==words==` the editor made a mark of. Null for anything else. */
function plainWords(node) {
	if (node.type === 'text') return node.value;
	if (node.type === 'inlineMark' && node.marker) {
		const inside = (node.children ?? []).map(plainWords);
		return inside.includes(null) ? null : `${node.marker}${inside.join('')}${node.marker}`;
	}
	if (node.type !== 'link' || node.children?.length !== 1 || node.children[0].type !== 'text') return null;
	const said = node.children[0].value;
	return [said, `http://${said}`, `mailto:${said}`].includes(node.url) ? said : null;
}

/**
 * The image a paragraph holds alone (blank text aside), and the attributes
 * written after it: such a paragraph is a figure. Null otherwise.
 */
export function standaloneImage(paragraph) {
	const children = (paragraph.children ?? []).filter((child, index, all) => {
		const edge = index === 0 || index === all.length - 1;
		return !(edge && child.type === 'text' && !child.value.trim());
	});
	const [image, ...after] = children;
	if (image?.type !== 'image') return null;
	if (!after.length) return { image, attributes: '' };
	const words = after.map(plainWords);
	const attributes = words.includes(null) ? null : onlyAttributes(words.join(''));
	return attributes === null ? null : { image, attributes };
}

/** `width=60%` → `60%`, `width=300` → `300px`; null when missing or not a length. */
export function figureWidth(attributes) {
	const value = attribute(attributes, 'width');
	if (!value) return null;
	if (/^\d+(?:\.\d+)?$/.test(value)) return `${value}px`;
	return /^\d+(?:\.\d+)?(?:%|px|em|rem)$/.test(value) ? value : null;
}

/** The attributes with this width (`60%`), or without one (null); the rest kept as written. */
export function withWidth(attributes, width) {
	return join(width && `width=${width}`, without(attributes, 'width'));
}

/** `align=left` / `align=right`: where it sits in the column (as Notion's 对齐); null for the middle, as it is unless said. */
export function figureAlign(attributes) {
	const value = attribute(attributes, 'align');
	return value === 'left' || value === 'right' ? value : null;
}

/** The attributes with this place (`left`, `right`), or in the middle (null: none written); the rest kept as written. */
export function withAlign(attributes, align) {
	return join(without(attributes, 'align'), (align === 'left' || align === 'right') && `align=${align}`);
}

/** What the braces cannot hold in a value, or its quotes; the rest is Markdown's to escape. */
const ENTITIES = { '&': '&amp;', '"': '&quot;', '{': '&#123;', '}': '&#125;' };
const encoded = (value) => value.replace(/&(?=(?:amp|quot|#123|#125);)|[{}]/g, (each) => ENTITIES[each]);
const decoded = (value) => value.replace(/&(?:amp|quot|#123|#125);/g, (each) => Object.keys(ENTITIES).find((key) => ENTITIES[key] === each));

/** `alt="…"`: what the picture says to who cannot see it. Null when not written: its caption says it. */
export function figureAlt(attributes) {
	const value = attribute(attributes, 'alt');
	return value === null ? null : decoded(value);
}

/** The attributes with these words for who cannot see the picture, or none of its own (empty); the rest kept as written. */
export function withAlt(attributes, alt) {
	const value = encoded(String(alt ?? '').replace(/\s+/g, ' ').trim());
	const written = !value.includes('"') ? `"${value}"` : !value.includes("'") ? `'${value}'` : `"${value.replaceAll('"', ENTITIES['"'])}"`;
	return join(without(attributes, 'alt'), value && `alt=${written}`);
}

/**
 * The picture a cropped one was cut from, and what of it (its pixels: x, y, width, height); null for one not cropped.
 */
export function figureOriginal(attributes) {
	const src = attribute(attributes, 'original');
	const crop = (attribute(attributes, 'crop') ?? '').split(',').map(Number);
	if (!src || crop.length !== 4 || !crop.every((each) => Number.isFinite(each) && each >= 0) || !crop[2] || !crop[3]) return null;
	return { src, crop: { x: crop[0], y: crop[1], width: crop[2], height: crop[3] } };
}

/** The attributes of a picture cut from `original.src`, or of one that is whole (null); the rest kept as written. */
export function withOriginal(attributes, original) {
	const rest = without(attributes, 'original', 'crop');
	if (!original) return rest;
	const { x, y, width, height } = original.crop;
	return join(rest, `original="${original.src.replace(/["{}]/g, encodeURIComponent)}" crop=${[x, y, width, height].join(',')}`);
}

function fileName(src) {
	const path = String(src ?? '').split(/[?#]/)[0];
	let name = path.slice(path.lastIndexOf('/') + 1);
	try {
		name = decodeURIComponent(name);
	} catch {
		// Kept as written.
	}
	return name;
}

/**
 * The caption of a figure: its alt text, unless that only names the file
 * or says "image", as uploads and exports write it.
 */
export function figureCaption(alt, src) {
	const caption = String(alt ?? '').trim();
	if (!caption || GENERIC_ALT.test(caption)) return '';
	const name = fileName(src);
	if (caption === name || caption === name.replace(/\.[^.]+$/, '')) return '';
	return caption;
}

/** What a figure's number says. */
export function figureLabel(number) {
	return `图 ${number}`; // i18n-ignore: rendered into the blog
}
