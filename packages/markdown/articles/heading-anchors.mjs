import GithubSlugger from 'github-slugger';
import { visit } from 'unist-util-visit';

import { parseArticle } from '../syntax.mjs';

/**
 * An article's headings as the blog gives them their `id`s (Astro's: GitHub's slugs of their words, counted through
 * the page, so a second 「方法」 is `方法-1`), for links to a heading: `[…](/blog/<slug>/#<id>)`, which go there on
 * the blog and in the RetainNote alike. And a glance at an article, for a link pointed at: its first words, or a heading's.
 */

const FRONTMATTER = /^(?:﻿)?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u;

/** How many characters a glance shows. */
export const GLANCE_LENGTH = 160;

/**
 * @typedef {object} HeadingAnchor
 * @property {number} level 1–6
 * @property {string} text its words (a formula as written)
 * @property {string} id the blog's
 * @property {boolean} top not in a list, a quote, a callout: a block of the page itself
 */

/** A node's words: text and code as written, a formula as `$…$`. */
function words(node) {
	if (node.type === 'inlineMath') return `$${node.value}$`;
	if (node.type === 'text' || node.type === 'inlineCode') return node.value;
	if (node.type === 'break') return ' ';
	return (node.children ?? []).map(words).join('');
}

/**
 * The headings of an article's Markdown (its frontmatter left out), in order.
 * @param {string} source
 * @returns {HeadingAnchor[]}
 */
export function headingAnchors(source) {
	const slugger = new GithubSlugger();
	const tree = parseArticle(String(source).replace(FRONTMATTER, ''));
	/** @type {HeadingAnchor[]} */
	const found = [];
	visit(tree, 'heading', (node, _index, parent) => {
		const text = words(node).trim();
		// The blog's id is read from the heading as drawn: a formula's TeX is not in it as written, but near enough.
		found.push({ level: node.depth, text, id: slugger.slug(text), top: parent?.type === 'root' });
	});
	return found;
}

/**
 * A piece of what a glance says: words, or a formula (as written) to be drawn.
 * @typedef {string | { math: string }} GlanceWord
 */

/** A block's words for a glance, a formula kept to be drawn; null for what has none to show (code, a picture, HTML). */
function glanceWords(node) {
	if (['code', 'math', 'html', 'image', 'imageReference', 'definition', 'table', 'thematicBreak', 'yaml'].includes(node.type)) return null;
	/** @type {GlanceWord[]} */
	const out = [];
	const walk = (child) => {
		if (child.type === 'inlineMath') out.push({ math: child.value });
		else if (child.type === 'text' || child.type === 'inlineCode') out.push(child.value);
		else if (child.type === 'break') out.push(' ');
		else if (child.type === 'image' || child.type === 'html') return;
		else for (const grandchild of child.children ?? []) walk(grandchild);
	};
	walk(node);
	return out.some((word) => typeof word !== 'string' || word.trim()) ? out : null;
}

/**
 * What an article says first, or under the heading `id` (up to the next heading as high as it): about `length`
 * characters of its words, cut with … at the end, formulas kept whole. The heading null when there is no `id`, or no
 * such heading (then the first words).
 * @param {string} source
 * @param {string} [id]
 * @param {number} [length]
 * @returns {{ heading: HeadingAnchor | null, words: GlanceWord[] }}
 */
export function articleGlance(source, id = '', length = GLANCE_LENGTH) {
	const body = String(source).replace(FRONTMATTER, '');
	const tree = parseArticle(body);
	const anchors = headingAnchors(body);
	const blocks = tree.children;
	let heading = null;
	let start = 0;
	let end = blocks.length;
	if (id) {
		// The page's own headings, in order, are the top ones among the anchors.
		const top = anchors.filter((anchor) => anchor.top);
		const headings = blocks.flatMap((block, at) => (block.type === 'heading' ? [at] : []));
		const which = top.findIndex((anchor) => anchor.id === id);
		const index = which >= 0 ? (headings[which] ?? -1) : -1;
		if (index >= 0) {
			heading = top[which];
			start = index + 1;
			const next = blocks.findIndex((block, at) => at >= start && block.type === 'heading' && block.depth <= blocks[index].depth);
			end = next < 0 ? blocks.length : next;
		}
	}
	/** @type {GlanceWord[]} */
	const out = [];
	let count = 0;
	for (const block of blocks.slice(start, end)) {
		// The headings are not said (the glance is of what is under them); a list's items one after another.
		if (block.type === 'heading') continue;
		const found = block.type === 'list' ? (block.children ?? []).flatMap((item, at) => [...(at ? [' '] : []), ...(glanceWords(item) ?? [])]) : glanceWords(block);
		if (!found) continue;
		if (out.length) out.push(' ');
		for (const word of found) {
			if (count >= length) break;
			if (typeof word !== 'string') {
				out.push(word);
				count += Math.min(word.math.length, 12);
				continue;
			}
			const flat = word.replace(/\s+/gu, ' ');
			const room = length - count;
			out.push(flat.length > room ? `${flat.slice(0, room)}…` : flat);
			count += flat.length;
		}
		if (count >= length) break;
	}
	// Words run together across the blocks: no space before a string that begins with one.
	const merged = [];
	for (const word of out) {
		if (typeof word === 'string' && typeof merged.at(-1) === 'string') merged[merged.length - 1] = `${merged.at(-1)}${word}`.replace(/\s+/gu, ' ');
		else merged.push(word);
	}
	if (typeof merged[0] === 'string') merged[0] = merged[0].trimStart();
	if (typeof merged.at(-1) === 'string') merged[merged.length - 1] = merged.at(-1).trimEnd();
	return { heading, words: merged.filter((word) => typeof word !== 'string' || word) };
}
