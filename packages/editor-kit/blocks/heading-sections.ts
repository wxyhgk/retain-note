import { Fragment, type Node as ProseNode } from '@milkdown/prose/model';
import { TextSelection, type EditorState, type Transaction } from '@milkdown/prose/state';

/**
 * A heading's section moved, and made higher or lower, as SiYuan's outline does it by dragging: the heading and all
 * under it (to the next heading as high or higher), its own sub-headings going up or down with it. One step, so one
 * undo. Only the article's own headings (not one in a list or a quote).
 */

/** A heading of the outline: where it is in the article (a block of the article itself), its level. */
export type OutlineEntry = { pos: number; level: number };

const clampLevel = (level: number) => Math.min(6, Math.max(1, level));
const levelOf = (node: ProseNode) => Number(node.attrs.level) || 1;

/** Where the section of the heading at `pos` ends: at the next heading as high or higher beside it, or the end of what it is in. */
export function sectionEnd(doc: ProseNode, pos: number): number {
	const heading = doc.nodeAt(pos);
	if (heading?.type.name !== 'heading') return pos;
	const level = levelOf(heading);
	const $pos = doc.resolve(pos);
	const { parent } = $pos;
	let at = pos + heading.nodeSize;
	for (let index = $pos.index() + 1; index < parent.childCount; index += 1) {
		const node = parent.child(index);
		if (node.type.name === 'heading' && levelOf(node) <= level) return at;
		at += node.nodeSize;
	}
	return at;
}

/** Whether a block is a toggle heading (`<!-- toggle -->` over it in the file): one that holds its section. */
export const isToggleHeading = (node: ProseNode | null | undefined): boolean => node?.type.name === 'heading' && Boolean(node.attrs.toggle);

/** Where what a toggle heading at `pos` takes along ends: its section, not the empty line kept at the page's end to write on. */
function takenEnd(doc: ProseNode, pos: number): number {
	const end = sectionEnd(doc, pos);
	const last = doc.lastChild!;
	return end === doc.content.size && last.type.name === 'paragraph' && !last.childCount ? end - last.nodeSize : end;
}

/**
 * Where the blocks `from`–`to` (side by side) end with what the toggle headings among them hold: a toggle heading taken
 * (moved, copied, deleted) takes its section, as Notion's does, and not only its words.
 */
export function endWithSections(doc: ProseNode, from: number, to: number): number {
	const $from = doc.resolve(from);
	let end = to;
	let at = from;
	for (let index = $from.index(); index < $from.parent.childCount && at < to; index += 1) {
		const node = $from.parent.child(index);
		if (isToggleHeading(node)) end = Math.max(end, takenEnd(doc, at));
		at += node.nodeSize;
	}
	return end;
}

/** `blocks` with each toggle heading's section in one with it: `[[heading, …what it holds], [block], …]`. */
export function inSections(blocks: readonly ProseNode[]): ProseNode[][] {
	const parts: ProseNode[][] = [];
	let level = 0;
	for (const block of blocks) {
		if (level && !(block.type.name === 'heading' && levelOf(block) <= level)) parts.at(-1)!.push(block);
		else {
			parts.push([block]);
			level = isToggleHeading(block) ? levelOf(block) : 0;
		}
	}
	return parts;
}

/**
 * Where a toggle heading's section moved on (`direction`) goes, from `from`–`to`: over the whole section beside it, not
 * into the middle of it, whose rest would then be its own. Null: there is none it can go over.
 */
export function besideSection(doc: ProseNode, from: number, to: number, direction: -1 | 1): number | null {
	const level = levelOf(doc.nodeAt(from)!);
	const $at = doc.resolve(direction < 0 ? from : to);
	if (direction > 0) return $at.nodeAfter?.type.name === 'heading' ? takenEnd(doc, to) : null;
	let at = from;
	for (let index = $at.index() - 1; index >= 0; index -= 1) {
		const node = $at.parent.child(index);
		at -= node.nodeSize;
		if (node.type.name === 'heading' && levelOf(node) <= level) return at;
	}
	return null;
}

/** Each entry's parent in the outline: the nearest one before it that is higher (a lower level); -1 for none. */
export function outlineParents(entries: readonly OutlineEntry[]): number[] {
	return entries.map((entry, index) => {
		for (let before = index - 1; before >= 0; before -= 1) if (entries[before]!.level < entry.level) return before;
		return -1;
	});
}

/**
 * Where the `dragged` entry's section goes and at what level, dropped in the outline among the children of `parent`
 * (an entry, -1 the top) at `childIndex` (counted with the dragged one still in its place), or after them all (null:
 * dropped on the parent itself). At the level of the headings it goes among; with none there, one under its parent (at
 * the top, the outline's highest). Null when it would go into its own section.
 */
export function planOutlineDrop(doc: ProseNode, entries: readonly OutlineEntry[], dragged: number, parent: number, childIndex: number | null): { before: number; level: number } | null {
	const parents = outlineParents(entries);
	const children = entries.flatMap((_, index) => (parents[index] === parent ? [index] : []));
	const others = children.filter((index) => index !== dragged);
	const target = childIndex === null ? undefined : children[childIndex];
	const draggedPos = entries[dragged]!.pos;
	let before: number;
	if (target === undefined) before = parent >= 0 ? sectionEnd(doc, entries[parent]!.pos) : doc.content.size;
	else before = entries[target]!.pos;
	// Among them, the one it goes next to: the one it is put before, else the last.
	const beside = target !== undefined && target !== dragged ? target : (others.filter((index) => entries[index]!.pos < before).at(-1) ?? others[0]);
	const top = Math.min(...entries.map((entry) => entry.level));
	const level = clampLevel(beside !== undefined ? entries[beside]!.level : parent >= 0 ? entries[parent]!.level + 1 : top);
	const end = sectionEnd(doc, draggedPos);
	// Not into itself, nor under a heading of its own section.
	if (before > draggedPos && before < end) return null;
	if (parent >= 0 && entries[parent]!.pos >= draggedPos && entries[parent]!.pos < end) return null;
	return { before, level };
}

/**
 * The section of the heading at `pos` put before `before` (a position between the article's blocks; its own start or
 * end: where it is), its heading at `level` and its sub-headings as much higher or lower (from 1 to 6). Null when
 * nothing would change, or it would go into itself.
 */
export function moveSection(state: EditorState, pos: number, before: number, level: number): Transaction | null {
	const { doc } = state;
	const heading = doc.nodeAt(pos);
	if (heading?.type.name !== 'heading' || doc.resolve(pos).depth !== 0) return null;
	const end = sectionEnd(doc, pos);
	if (before > pos && before < end) return null;
	const delta = clampLevel(level) - levelOf(heading);
	const inPlace = before === pos || before === end;
	if (inPlace && delta === 0) return null;
	const moved: ProseNode[] = [];
	doc.slice(pos, end).content.forEach((node) => {
		moved.push(node.type.name === 'heading' && delta ? node.type.create({ ...node.attrs, level: clampLevel(levelOf(node) + delta) }, node.content, node.marks) : node);
	});
	const content = Fragment.from(moved);
	const tr = state.tr;
	let at: number;
	if (inPlace) {
		tr.replaceWith(pos, end, content);
		at = pos;
	} else {
		tr.delete(pos, end);
		at = tr.mapping.map(before);
		tr.insert(at, content);
	}
	return tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1))).scrollIntoView();
}
