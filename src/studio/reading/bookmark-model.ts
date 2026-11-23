import type { Node as ProseNode } from '@milkdown/prose/model';
import { t } from '@blog/i18n/index.mjs';

/**
 * 书签 in the margin, as kept (server/articles/reading-bookmarks.mjs) and found again: what the editor's bookmarks
 * (bookmarks.ts) need that does not need the page. After ArcMD's bookmarks (internal/editor/bookmarks.go
 * `BlockExcerpt`, internal/app/bookmarks.go `marksOf`; MIT, Copyright (c) 2026 ArcMD contributors).
 */

/** A place in an article: a top-level block, by its index and the start of its text. `created` names it. */
export type ReadingBookmark = { slug: string; block: number; excerpt: string; label: string; created: string };

/** How much of a block's text an excerpt keeps (ArcMD's excerptRunes). */
export const EXCERPT_RUNES = 80;

/** What a block is, for its excerpt: its kind, its text, and, for a picture, its file. */
export type BlockText = { kind: string; text: string; src?: string };

/**
 * What a block is called where its bookmark is listed: the start of its text on one line (80 characters, then …), or
 * what kind of block it is when it has no text (a picture, a rule, a formula block holds its source as text).
 */
export function excerptOf({ kind, text, src }: BlockText): string {
	const line = text.split(/\s+/u).filter(Boolean).join(' ');
	const runes = [...line];
	if (runes.length) return runes.length > EXCERPT_RUNES ? `${runes.slice(0, EXCERPT_RUNES).join('')}…` : line;
	if (kind === 'image') {
		const name = (src ?? '').split(/[?#]/u)[0]!.split('/').pop() ?? '';
		return name ? t('图片 · {name}', { name }) : t('图片');
	}
	if (kind === 'table') return t('表格');
	if (kind === 'rule') return t('分隔线');
	if (kind === 'math') return t('公式');
	if (kind === 'code') return t('代码块');
	return t('空白段落');
}

/** A formula block (```math, or $$ … $$ read so): its source is its text. As @blog/editor-kit/math/formula-block.ts. */
function isFormula(node: ProseNode): boolean {
	const language = String(node.attrs.language ?? '').toLowerCase();
	return node.type.name === 'code_block' && (language === 'math' || language === 'latex');
}

/** A top-level block of the editor, as an excerpt sees it. */
export function blockText(node: ProseNode): BlockText {
	const name = node.type.name;
	if (isFormula(node)) return { kind: 'math', text: node.textContent };
	if (name === 'code_block') return { kind: 'code', text: node.textContent };
	if (name === 'hr') return { kind: 'rule', text: '' };
	if (name === 'image-block' || name === 'image' || name === 'figure') {
		let src = String(node.attrs.src ?? '');
		node.descendants((child) => {
			if (!src && child.attrs?.src) src = String(child.attrs.src);
			return !src;
		});
		return { kind: 'image', text: node.textContent, src };
	}
	if (name === 'table') return { kind: 'table', text: node.textContent };
	// Words of blocks inside (a list's items, a quote's lines) one after another, a space between.
	const words: string[] = [];
	node.descendants((child) => {
		if (child.isTextblock) {
			words.push(child.textContent);
			return false;
		}
		if (child.isAtom && child.attrs?.value) words.push(String(child.attrs.value));
		return true;
	});
	return { kind: name, text: node.isTextblock ? node.textContent : words.join(' ') };
}

export const blockExcerpt = (node: ProseNode): string => excerptOf(blockText(node));

/** Whether an excerpt names a kind of block (`表格`) rather than its words: such names find no block by themselves. */
const named = (excerpt: string) => [t('表格'), t('分隔线'), t('公式'), t('代码块'), t('空白段落'), t('图片')].includes(excerpt);

/** The first words of an excerpt, to find its block by when its end was edited. */
const PREFIX_RUNES = 16;
const prefix = (excerpt: string) => [...excerpt.replace(/…$/u, '')].slice(0, PREFIX_RUNES).join('');

/**
 * The block each bookmark is on now (null: not found, its block deleted or rewritten): the block it was on, if it
 * still says the same; else the nearest that does; else the nearest that begins the same. Each block takes one
 * bookmark at most. `excerpts`: the article's top-level blocks', in order.
 */
export function reattach(bookmarks: readonly Pick<ReadingBookmark, 'block' | 'excerpt'>[], excerpts: readonly string[]): Array<number | null> {
	const taken = new Set<number>();
	const found: Array<number | null> = bookmarks.map(() => null);
	const nearest = (from: number, fits: (index: number) => boolean): number | null => {
		for (let step = 0; step < excerpts.length; step++) {
			for (const index of step ? [from - step, from + step] : [from]) {
				if (index >= 0 && index < excerpts.length && !taken.has(index) && fits(index)) return index;
			}
		}
		return null;
	};
	const take = (at: number, index: number | null) => {
		if (index === null) return;
		found[at] = index;
		taken.add(index);
	};
	// Those still where they were first, then those moved, then those whose words changed.
	bookmarks.forEach((bookmark, at) => {
		if (excerpts[bookmark.block] === bookmark.excerpt && !taken.has(bookmark.block)) take(at, bookmark.block);
	});
	bookmarks.forEach((bookmark, at) => {
		if (found[at] !== null || !bookmark.excerpt) return;
		// A kind of block named (表格, 公式 with no words): only near where it was.
		const near = named(bookmark.excerpt) ? 3 : Infinity;
		const index = nearest(bookmark.block, (other) => excerpts[other] === bookmark.excerpt);
		if (index !== null && Math.abs(index - bookmark.block) <= near) take(at, index);
	});
	bookmarks.forEach((bookmark, at) => {
		const start = prefix(bookmark.excerpt);
		if (found[at] !== null || named(bookmark.excerpt) || [...start].length < 4) return;
		take(at, nearest(bookmark.block, (other) => excerpts[other]!.startsWith(start)));
	});
	return found;
}

/** What lists call a bookmark: its label, else its excerpt. */
export const bookmarkTitle = (bookmark: Pick<ReadingBookmark, 'label' | 'excerpt'>): string => bookmark.label || bookmark.excerpt;

/** The bookmark after (`by` 1) or before (-1) the block `at`, round from the end to the start; null with none. */
export function stepTo(blocks: readonly number[], at: number, by: 1 | -1): number | null {
	if (!blocks.length) return null;
	const sorted = [...blocks].sort((a, b) => a - b);
	if (by > 0) return sorted.find((block) => block > at) ?? sorted[0]!;
	return [...sorted].reverse().find((block) => block < at) ?? sorted.at(-1)!;
}
