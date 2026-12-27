import { t } from '@blog/i18n/index.mjs';

import { editBlocks, type BlockEdit } from './block-edits.ts';
import { BlockEditError, idOf, indexBlocks } from './block-ids.ts';
import { blocksIn, ownText, readBlockTree, wordsOf, type BlockNode } from './block-tree.ts';

/**
 * The blocks a page has for the pages under it (as Notion's page block): a line of its own that is only a link to one,
 * put in, taken out, or its page's text put in its place. Where a line is, is told by the blocks of the body: one in a
 * code block is an example, not a link.
 */

/** A page's link as a line of its own: what the editor shows as a page block. */
export function pageLinkLine(slug: string, title: string): string {
	return `[${String(title).replace(/[[\]\\]/gu, '\\$&')}](/blog/${slug}/)`;
}

const newlineOf = (body: string) => (body.includes('\r\n') ? '\r\n' : '\n');

/** A line that is only a link to the page `slug`, its address in full or not. */
const linkLine = (slug: string) => new RegExp(`^[ \\t]*\\[(?:\\\\.|[^\\]\\\\\\n])*\\]\\((?:https?://[^)\\s]*)?/(?:blog|wiki)/${slug}/?(?:[?#][^)\\s]*)?\\)[ \\t]*$`, 'u');

type Line = { from: number; to: number };

/** The lines of paragraphs that are only a link to `slug`, in order: from the line's start to its end, without its line end. */
function linkLines(body: string, slug: string): Line[] {
	if (!body.includes(`/${slug}`)) return [];
	const wanted = linkLine(slug);
	const lines: Line[] = [];
	for (const node of blocksIn(readBlockTree(body))) {
		if (node.read.type !== 'paragraph') continue;
		let from = Math.max(body.lastIndexOf('\n', node.from - 1), body.lastIndexOf('\r', node.from - 1)) + 1;
		while (from < node.to) {
			const end = /\r\n|\r|\n/u.exec(body.slice(from));
			const to = end ? from + end.index : body.length;
			if (wanted.test(body.slice(from, to))) lines.push({ from, to });
			from = end ? to + end[0].length : body.length;
		}
	}
	return lines;
}

/** Whether the body has a page block of `slug`, or a line of a paragraph that is one. */
export function hasPageLink(body: string, slug: string): boolean {
	return body.includes(slug) && (linkLines(body, slug).length > 0 || [...blocksIn(readBlockTree(body))].some((node) => node.page === slug));
}

/** The body with `markdown` after the block `node` (none: the last), parted by blank lines from what is beside it. */
function placed(body: string, markdown: string, node: BlockNode | null, index = indexBlocks(body)): string {
	const last = index.root.children!.at(-1);
	const beside = node ?? last;
	const put = (edit: BlockEdit) => {
		const next = editBlocks(body, [edit]).body;
		return /[\r\n]$/u.test(next) ? next : next + newlineOf(body);
	};
	if (!beside) return put({ op: 'insert', markdown });
	try {
		return put({ op: 'insert', after: idOf(index, beside), markdown });
	} catch (error) {
		// After a code block never closed, all is code: before it.
		if (error instanceof BlockEditError && error.code === 'STRUCTURE_CHANGED' && beside === last) return put({ op: 'insert', before: idOf(index, beside), markdown });
		throw error;
	}
}

/** The body with `markdown` (a link, a block showing a database) at its end. */
export function withBlockAtEnd(body: string, markdown: string): string {
	return placed(body, markdown, null);
}

/**
 * The body with `line` in it as a paragraph of its own: at the end of the section of the heading `after` (its words,
 * with or without its #s), or after the block those words are in; none given, at the end. Words found nowhere: an
 * error, said to the AI (it is to give words of the page above).
 */
export function withLinkAt(body: string, line: string, after = ''): string {
	const wanted = after.trim();
	if (!wanted) return placed(body, line, null);
	const index = indexBlocks(body);
	const blocks = index.root.children!;
	const name = wanted.replace(/^#+\s*/u, '');
	const text = (node: BlockNode) => ownText(body, node).text;
	const heading = blocks.findIndex((node) => node.type === 'heading' && (wordsOf(node.read).trim() === name || text(node).replace(/^#+\s*/u, '').trim() === name));
	if (heading >= 0) {
		const depth = Number(blocks[heading]!.read.depth);
		const next = blocks.findIndex((node, at) => at > heading && node.type === 'heading' && Number(node.read.depth) <= depth);
		return placed(body, line, blocks[(next < 0 ? blocks.length : next) - 1]!, index);
	}
	const found = blocks.find((node) => text(node).includes(wanted));
	if (!found) throw new Error(t('上级页面里没有「{after}」这句或这个标题：link_after 要写上级页面里有的一句话或标题', { after: wanted }));
	return placed(body, line, found, index);
}

/** The body without the lines that are only a link to `slug`, nor the blank line each leaves. */
export function withoutPageLink(body: string, slug: string): string {
	let next = body;
	for (const { from, to } of linkLines(body, slug).reverse()) {
		const end = /^(?:\r\n|\r|\n)/u.exec(next.slice(to))?.[0].length ?? 0;
		let start = from;
		// A blank line before it, and one after it or nothing: one of the two goes too.
		const blank = /(?:^|\r\n|\r|\n)(\r\n|\r|\n)$/u.exec(next.slice(0, from));
		if (blank && /^(?:\r\n|\r|\n|$)/u.test(next.slice(to + end))) start -= blank[1]!.length;
		next = next.slice(0, start) + next.slice(to + end);
	}
	return next;
}

/** The body with `markdown` (a page's text, as a section) in place of its first line that is only a link to `slug`; none: at its end. */
export function withPageInstead(body: string, slug: string, markdown: string): string {
	const newline = newlineOf(body);
	const text = markdown.replace(/\r\n?/gu, '\n').replaceAll('\n', newline);
	const [line] = linkLines(body, slug);
	if (line) {
		const [before, after] = [body.slice(0, line.from), body.slice(line.to)];
		// The lines beside it, of the same paragraph, are not of the text put in.
		const above = before && !/(?:^|\r\n|\r|\n)[ \t]*(?:\r\n|\r|\n)$/u.test(before) ? newline : '';
		const below = /^(?:\r\n|\r|\n)[ \t]*[^\s]/u.test(after) ? newline : '';
		return before + above + text + below + after;
	}
	const blocks = readBlockTree(body).children!;
	const last = blocks.at(-1);
	// After a code block never closed, all is code: before it.
	const open = last && readBlockTree(`${body.trimEnd()}\n\n.`).children!.length === blocks.length;
	if (open) return `${body.slice(0, last.from)}${text}${newline}${newline}${body.slice(last.from)}`;
	return `${body.trimEnd()}${newline}${newline}${text}${newline}`;
}

/**
 * The section a heading begins, for it to be made a page of its own: its words, the text under it, its Markdown whole;
 * and the body with `line` in its place. A definition in it that the rest of the body still uses stays. Null: no such
 * heading (one in a toggle or column is none: its end is that block's).
 */
export function sectionTakenOut(body: string, heading: string): { title: string; text: string; whole: string; without: (line: string) => string } | null {
	const index = indexBlocks(body);
	const blocks = index.root.children!;
	const wanted = heading.trim();
	const from = blocks.findIndex((node) => node.type === 'heading' && wordsOf(node.read).trim() === wanted);
	if (from < 0) return null;
	const next = blocks.findIndex((node, at) => at > from && node.type === 'heading' && Number(node.read.depth) <= Number(blocks[from]!.read.depth));
	const section = blocks.slice(from, next < 0 ? blocks.length : next);
	const last = section.at(-1)!;
	const without = (line: string) => {
		const edits = (going: BlockNode[]): BlockEdit[] => [{ op: 'replace', id: idOf(index, section[0]!), markdown: line }, ...going.map((node): BlockEdit => ({ op: 'delete', id: idOf(index, node) }))];
		const rest = section.slice(1);
		try {
			return editBlocks(body, edits(rest)).body;
		} catch (error) {
			if (!(error instanceof BlockEditError) || error.code !== 'STRUCTURE_CHANGED') throw error;
			return editBlocks(body, edits(rest.filter((node) => node.type !== 'footnote_def' && node.type !== 'link_def'))).body;
		}
	};
	return { title: wanted, text: body.slice(section[0]!.to, last.to).trim(), whole: body.slice(section[0]!.from, last.to), without };
}
