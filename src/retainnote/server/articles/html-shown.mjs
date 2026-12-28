import { fromHtmlIsomorphic } from 'hast-util-from-html-isomorphic';
import { visit } from 'unist-util-visit';

import { sanitizeHastElement } from '@blog/markdown/plugins/article-html-policy.mjs';
import { readOpening } from '@blog/markdown/plugins/remark-inline-marks.mjs';

/**
 * What becomes of the HTML in an article, said for an AI (article-preview.mjs). The editor and the blog differ: the
 * editor draws the few tags it knows and shows any other as its source; the blog draws them all but what could run
 * (article-html-policy.mjs, asked here itself).
 */

const NAME = /^<\/?([a-z][\w-]*)/iu;

/** The tags among these `html` nodes the editor shows as source: neither words' marks and colours nor line breaks. */
export function shownAsSource(nodes) {
	const known = new Set();
	const source = new Set();
	for (const { value } of nodes) {
		const text = value.trim();
		const tag = NAME.exec(text)?.[1].toLowerCase();
		if (!tag || tag === 'br') continue;
		// A closing tag is what its opening one was.
		if (text.startsWith('</')) {
			if (!known.has(tag)) source.add(`<${tag}>`);
		} else if (readOpening(text)) known.add(tag);
		else source.add(`<${tag}>`);
	}
	return [...source];
}

const attributeName = (property) => property.replace(/^data(?=[A-Z])/u, 'data-').toLowerCase();

/** The tags and attributes of this HTML the blog leaves out. */
export function htmlDropped(html) {
	const dropped = new Set();
	// A parser given a piece of a page drops these without a word.
	for (const [, tag] of html.matchAll(/<(frameset|frame)\b/giu)) dropped.add(`<${tag.toLowerCase()}>`);
	visit(fromHtmlIsomorphic(html, { fragment: true }), 'element', (element) => {
		const alone = { type: 'element', tagName: 'div', properties: {}, children: [{ ...element, properties: { ...element.properties }, children: [] }] };
		const [kept] = sanitizeHastElement(alone).children;
		if (!kept) dropped.add(`<${element.tagName}>`);
		else for (const property of Object.keys(element.properties)) if (!(property in kept.properties)) dropped.add(`<${element.tagName}> 的 ${attributeName(property)}`); // i18n-ignore: for the AI
	});
	return [...dropped];
}
