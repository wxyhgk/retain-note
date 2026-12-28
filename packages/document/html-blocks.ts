/**
 * The blocks an article writes as HTML around Markdown, made one block each: toggles (`<details>`) and columns
 * (`<div class="columns">`). The editor reads an article with these (packages/editor-kit/blocks/toggle-block.ts,
 * columns-block.ts), and so does what changes one by its blocks (block-tree.ts): what one takes for a block, the other
 * does too. Callouts have theirs in @blog/markdown/callouts/.
 */

import { isPlainTitle, readToggleHead, titleWords, writeTitle, type TitleNode } from './toggle-title.ts';

type Place = { start: { offset?: number }; end: { offset?: number } };
type MdastNode = {
	type: string;
	value?: string;
	/** A toggle's title: its words, `summaryHtml` with its formats when it has any, `titleNodes` as the editor takes them in. */
	summary?: string;
	summaryHtml?: string;
	titleNodes?: TitleNode[];
	/** A toggle's first lines as they stand in the file. */
	head?: string;
	open?: boolean;
	titled?: boolean;
	width?: number | null;
	widths?: number[] | null;
	children?: MdastNode[];
	/** Where it is in the Markdown, when that is known (the editor's tree may not say). */
	position?: Place;
};
type Tag = { kind: 'columns' | 'end' } | { kind: 'column'; width: number | null };

/** From where `first` starts to where `last` ends. */
function across(first: MdastNode, last: MdastNode): { position?: Place } {
	return first.position && last.position ? { position: { start: first.position.start, end: last.position.end } } : {};
}

const OPENING = /^<details(\s+open)?\s*>\s*(?:<summary>([\s\S]*?)<\/summary>)?\s*$/iu;
const CLOSING = /^<\/details>\s*$/iu;

/**
 * The HTML a block is: an `html` node, or a paragraph holding only one,
 * as Milkdown wraps HTML in a paragraph before this runs.
 */
function htmlOf(node: MdastNode): string | null {
	if (node.type === 'html') return node.value ?? '';
	if (node.type === 'paragraph' && node.children?.length === 1 && node.children[0].type === 'html') return node.children[0].value ?? '';
	return null;
}

/** The blocks between `<details>` and its `</details>`, made one toggle; inner ones too. */
export function groupToggles(node: MdastNode): void {
	const children = node.children;
	if (!children) return;
	for (let index = 0; index < children.length; index += 1) {
		const child = children[index];
		const opening = OPENING.exec(htmlOf(child) ?? '');
		// A title with more in it than one is edited with (another tag, an attribute) is kept as the HTML it is.
		const head = opening && readToggleHead(opening[0]);
		if (!opening || !head) continue;
		let depth = 1;
		let end = index + 1;
		for (; end < children.length; end += 1) {
			const value = htmlOf(children[end]) ?? '';
			if (OPENING.test(value)) depth += 1;
			else if (CLOSING.test(value) && --depth === 0) break;
		}
		if (end >= children.length) continue;
		const inner = children.slice(index + 1, end);
		const toggle: MdastNode = {
			type: 'toggle',
			summary: titleWords(head.nodes ?? []),
			...(head.nodes && !isPlainTitle(head.nodes) ? { summaryHtml: writeTitle(head.nodes) } : {}),
			titleNodes: head.nodes ?? [],
			head: opening[0].trim().replace(/\r\n?/gu, '\n'),
			open: head.open,
			titled: head.nodes !== null,
			children: inner.length ? inner : [{ type: 'paragraph', children: [] }],
			...across(child, children[end]!),
		};
		children.splice(index, end - index + 1, toggle);
	}
	children.forEach(groupToggles);
}

/** The tags of a block that is only `<div class="columns">`, `<div>` (or `<div style="flex: 2">`) and `</div>` lines (several share a block when no blank line parts them); null for any other. */
export function columnTags(node: MdastNode): Tag[] | null {
	const html = htmlOf(node);
	if (html === null) return null;
	const tags: Tag[] = [];
	for (const line of html.split('\n')) {
		const text = line.trim();
		if (!text) continue;
		const share = /^<div\s+style=(["'])\s*flex:\s*(\d+(?:\.\d+)?)\s*;?\s*\1\s*>$/iu.exec(text);
		if (/^<div\s+class=(["'])columns\1\s*>$/iu.test(text)) tags.push({ kind: 'columns' });
		else if (/^<div\s*>$/iu.test(text)) tags.push({ kind: 'column', width: null });
		else if (share && Number(share[2]) > 0) tags.push({ kind: 'column', width: Number(share[2]) });
		else if (/^<\/div\s*>$/iu.test(text)) tags.push({ kind: 'end' });
		else return null;
	}
	return tags.length ? tags : null;
}

/**
 * The blocks from `<div class="columns">` to its last `</div>`, made one
 * `columns` with a `column` for each `<div>…</div>` in it; inner ones too.
 * What does not close as it opened is left as the HTML it is.
 */
export function groupColumns(node: MdastNode): void {
	const children = node.children;
	if (!children) return;
	for (let index = 0; index < children.length; index += 1) {
		const first = columnTags(children[index]);
		if (first?.[0]!.kind !== 'columns') continue;
		const grouped = readColumns(children, index);
		if (!grouped) continue;
		children.splice(index, grouped.end - index + 1, grouped.node);
	}
	children.forEach(groupColumns);
}

/**
 * The columns opened at `children[start]`, and the index of the block that
 * closes them; null if they do not close as they should. Columns in a column
 * are read the same way.
 */
function readColumns(children: MdastNode[], start: number): { node: MdastNode; end: number } | null {
	const columns: MdastNode[] = [];
	let column: MdastNode[] | null = null;
	let width: number | null = null;
	// Before the opening, between columns, or inside one.
	let place: 'outside' | 'between' | 'inside' = 'outside';
	for (let index = start; index < children.length; index += 1) {
		const tags = columnTags(children[index]);
		if (place === 'inside' && (!tags || tags[0]!.kind === 'columns')) {
			const inner = tags ? readColumns(children, index) : null;
			if (tags && !inner) return null;
			column!.push(inner ? inner.node : children[index]);
			if (inner) index = inner.end;
			continue;
		}
		if (!tags) return null;
		for (let at = 0; at < tags.length; at += 1) {
			const tag = tags[at]!;
			if (place === 'outside' && tag.kind === 'columns') place = 'between';
			else if (place === 'between' && tag.kind === 'column') {
				column = [];
				width = tag.width;
				place = 'inside';
			} else if (place === 'inside' && tag.kind === 'end') {
				columns.push({ type: 'column', width, children: column!.length ? column! : [{ type: 'paragraph', children: [] }] });
				column = null;
				place = 'between';
			} else if (place === 'between' && tag.kind === 'end' && at === tags.length - 1 && columns.length >= 2) {
				const widths = columns.map((each) => each.width ?? 1);
				return { node: { type: 'columns', widths: widths.every((share) => share === 1) ? null : widths, children: columns, ...across(children[start]!, children[index]!) }, end: index };
			} else return null;
		}
	}
	return null;
}
