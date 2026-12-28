import { Fragment, Slice, type Node as ProseNode, type ResolvedPos } from 'prosemirror-model';
import { TextSelection, type EditorState } from 'prosemirror-state';
import { t } from '@blog/i18n/index.mjs';

import { containerBlock, containerBlocks, isContainerTitle } from './containers.ts';
import { endWithSections, inSections, isToggleHeading } from './heading-sections.ts';

/**
 * What a block turns into from its menu (转换成): Markdown's own kinds, or the name of a container registered to wrap
 * blocks or to part them (containers.ts: a callout, a toggle, columns).
 */
export type BlockTurn =
	| 'paragraph'
	| 'h1'
	| 'h2'
	| 'h3'
	| 'h4'
	| 'toggle-h1'
	| 'toggle-h2'
	| 'toggle-h3'
	| 'toggle-h4'
	| 'bullet'
	| 'ordered'
	| 'task'
	| 'quote'
	| 'code'
	| (string & {});

export type BlockAction =
	| { type: 'duplicate' }
	| { type: 'delete' }
	| { type: 'move'; direction: -1 | 1 }
	| { type: 'turn'; kind: BlockTurn };

export type BlockMenuItem = {
	section: '操作' | '转换成'; // i18n-ignore: group key, not shown
	id: string;
	label: string;
	current: boolean;
	danger: boolean;
	action: BlockAction;
	/** The key that does the same, as a keymap names it: `Mod-d`. */
	shortcut?: string;
};

export type BlockEdit = {
	from: number;
	to: number;
	nodes: ProseNode[];
	cursor: number;
};

const TURNS: { kind: BlockTurn; label: string }[] = [
	{ kind: 'paragraph', label: t('正文') },
	{ kind: 'h1', label: t('标题 1') },
	{ kind: 'h2', label: t('标题 2') },
	{ kind: 'h3', label: t('标题 3') },
	{ kind: 'h4', label: t('标题 4') },
	...[1, 2, 3, 4].map((level) => ({ kind: `toggle-h${level}`, label: t('折叠标题 {level}', { level }) })),
	{ kind: 'bullet', label: t('无序列表') },
	{ kind: 'ordered', label: t('有序列表') },
	{ kind: 'task', label: t('待办') },
	{ kind: 'quote', label: t('引用') },
	{ kind: 'code', label: t('代码') },
];

/** The kinds 转换成 offers: Markdown's, then the containers that wrap blocks or part them (containers.ts), as they were registered. */
function turns(): { kind: BlockTurn; label: string }[] {
	return [...TURNS, ...containerBlocks().flatMap((block) => {
		const made = block.wraps ?? block.spreads;
		return made ? [{ kind: block.name, label: made.label }] : [];
	})];
}

/** What a block becomes wrapped in, for the kinds that hold blocks as they are (a callout, a toggle: containers.ts). */
function wrapper(kind: string): Record<string, unknown> | undefined {
	return containerBlock(kind)?.wraps?.attrs;
}

/** Markdown's blocks that hold blocks, whose writing is what they hold. */
const HOLDERS = new Set(['blockquote', 'bullet_list', 'ordered_list']);

/** A keymap's name for keys as a menu shows it (../key-hint.ts). */
export { keyHint } from '../key-hint.ts';

/** The keys of the block menu's actions, bound by the RetainNote's block-key-plugins.ts and listed in 设置 › 快捷键. */
export const BLOCK_KEYS = { duplicate: 'Mod-d', moveUp: 'Mod-Shift-ArrowUp', moveDown: 'Mod-Shift-ArrowDown' } as const;

/** The digit that, with `turnKey`'s keys, turns a block into each kind, as Notion has them (9, a page, is not here). */
export const TURN_DIGITS: Readonly<Record<string, number>> = { paragraph: 0, h1: 1, h2: 2, h3: 3, task: 4, bullet: 5, ordered: 6, toggle: 7, code: 8 };

/** The key that turns a block into `kind`: `⌥⌘1` on a Mac, `Ctrl+Shift+1` elsewhere (Ctrl+Alt types letters there). */
export function turnKey(kind: string, mac = /Mac|iPhone|iPad/u.test(globalThis.navigator?.platform ?? '')): string | undefined {
	const digit = TURN_DIGITS[kind];
	return digit === undefined ? undefined : `${mac ? 'Mod-Alt' : 'Mod-Shift'}-${digit}`;
}

type KindSource = {
	type: { name: string };
	attrs: Record<string, unknown>;
	firstChild: { attrs: Record<string, unknown> } | null;
};

/** The writing kind shown as current in the block menu. */
export function blockKind(node: KindSource): string {
	if (node.type.name === 'heading') return `${node.attrs.toggle ? 'toggle-' : ''}h${node.attrs.level ?? 1}`;
	if (node.type.name === 'bullet_list') return node.firstChild?.attrs.checked == null ? 'bullet' : 'task';
	if (node.type.name === 'ordered_list') return 'ordered';
	if (node.type.name === 'blockquote') return 'quote';
	if (node.type.name === 'code_block') return 'code';
	if (node.type.name === 'paragraph') return 'paragraph';
	return node.type.name;
}

/** Click the drag handle: duplicate or move it, turn it into another block, or delete it. */
export function blockActionItems(node: KindSource): BlockMenuItem[] {
	const current = blockKind(node);
	const items: BlockMenuItem[] = [
		{
			section: '操作', // i18n-ignore: group key
			id: 'duplicate',
			label: t('创建副本'),
			current: false,
			danger: false,
			action: { type: 'duplicate' },
			shortcut: BLOCK_KEYS.duplicate,
		},
		{ section: '操作', id: 'move-up', label: t('上移'), current: false, danger: false, action: { type: 'move', direction: -1 }, shortcut: BLOCK_KEYS.moveUp }, // i18n-ignore: group key
		{ section: '操作', id: 'move-down', label: t('下移'), current: false, danger: false, action: { type: 'move', direction: 1 }, shortcut: BLOCK_KEYS.moveDown }, // i18n-ignore: group key
	];
	for (const turn of turns()) {
		items.push({
			section: '转换成', // i18n-ignore: group key
			id: `turn-${turn.kind}`,
			label: turn.label,
			current: current === turn.kind,
			danger: false,
			action: { type: 'turn', kind: turn.kind },
			shortcut: turnKey(turn.kind),
		});
	}
	items.push({
		section: '操作', // i18n-ignore: group key
		id: 'delete',
		label: t('删除'),
		current: false,
		danger: true,
		action: { type: 'delete' },
		shortcut: 'Backspace',
	});
	return items;
}

function asParagraphs(node: ProseNode): ProseNode[] {
	const schema = node.type.schema;
	const paragraph = (content: Fragment) => schema.nodes.paragraph.create(null, content);
	const name = node.type.name;
	if (name === 'paragraph') return [node.copy(node.content)];
	if (name === 'heading') return [paragraph(node.content)];
	// A toggle's title: a line of its own, over what the toggle held.
	if (isContainerTitle(node)) return node.content.size ? [paragraph(node.content)] : [];
	// A code block, or a plugin's block that is code (a chemistry block): its text.
	if (name === 'code_block' || node.type.spec.code) {
		const text = node.textContent;
		return [paragraph(text ? Fragment.from(schema.text(text)) : Fragment.empty)];
	}
	if (HOLDERS.has(name) || wrapper(name)) {
		const blocks: ProseNode[] = [];
		const visit = (child: ProseNode) => {
			if (child.type.name === 'list_item' || HOLDERS.has(child.type.name) || wrapper(child.type.name)) {
				child.forEach(visit);
				return;
			}
			blocks.push(...asParagraphs(child));
		};
		node.forEach(visit);
		return blocks.length ? blocks : [paragraph(Fragment.empty)];
	}
	return [];
}

/** The blocks a container that wraps blocks holds, to be held by another: its title, when it has one, a line first. */
function held(node: ProseNode): ProseNode[] {
	const blocks = asChildren(node).flatMap((child) => (isContainerTitle(child) ? asParagraphs(child) : [child]));
	return blocks.length ? blocks : [node.type.schema.nodes.paragraph.create()];
}

/** A heading, a toggle heading (toggle-heading.ts). */
const HEADING_KIND = /^(toggle-)?h([1-6])$/u;

/** What turns to toggle headings: a toggle's title the heading, what was in the toggle as it is under it; else its writing. */
function headed(node: ProseNode, kind: BlockTurn): ProseNode[] {
	if (!containerBlock(node.type.name)?.title) return nodesFor(asParagraphs(node), kind);
	const [first, ...rest] = asChildren(node);
	const titled = isContainerTitle(first);
	return [...nodesFor([node.type.schema.nodes.paragraph.create(null, titled ? first!.content : null)], kind), ...(titled ? rest : [first!, ...rest])];
}

function nodesFor(paragraphs: ProseNode[], kind: BlockTurn): ProseNode[] {
	const schema = paragraphs[0]?.type.schema;
	if (!schema) return [];
	if (kind === 'paragraph') return paragraphs;
	const heading = HEADING_KIND.exec(kind);
	if (heading) {
		const attrs = { level: Number(heading[2]), ...(heading[1] ? { toggle: true } : {}) };
		return paragraphs.map((paragraph) => schema.nodes.heading.create(attrs, paragraph.content));
	}
	if (kind === 'quote') return [schema.nodes.blockquote.create(null, paragraphs)];
	if (kind === 'code') {
		const text = paragraphs.map((paragraph) => paragraph.textContent).join('\n');
		return [schema.nodes.code_block.create({ language: '' }, text ? schema.text(text) : null)];
	}
	const ordered = kind === 'ordered';
	const items = paragraphs.map((paragraph, index) =>
		schema.nodes.list_item.create(
			{
				label: ordered ? `${index + 1}.` : '•',
				listType: ordered ? 'ordered' : 'bullet',
				spread: false,
				checked: kind === 'task' ? false : null,
			},
			paragraph,
		),
	);
	if (ordered) return [schema.nodes.ordered_list.create({ order: 1, spread: false }, items)];
	return [schema.nodes.bullet_list.create({ bullet: '-', spread: false }, items)];
}

/**
 * A local edit for one block. `null` means the block is already that kind.
 * Callers replace only `from`–`to`, so the surrounding blocks stay put.
 */
export function planBlockEdit(doc: ProseNode, pos: number, action: BlockAction): BlockEdit | null {
	const node = doc.nodeAt(pos);
	if (!node?.isBlock || doc.resolve(pos).nodeAfter !== node) return null;
	// A toggle's title is its toggle.
	if (isContainerTitle(node)) return planBlockEdit(doc, doc.resolve(pos).before(), action);
	const from = pos;
	const to = pos + node.nodeSize;
	if (action.type === 'duplicate') {
		return { from: to, to, nodes: [node.copy(node.content)], cursor: to + 1 };
	}
	if (action.type === 'delete') {
		if (doc.childCount === 1) {
			const paragraph = doc.type.schema.nodes.paragraph?.createAndFill();
			if (!paragraph) return null;
			return { from, to, nodes: [paragraph], cursor: from + 1 };
		}
		return { from, to, nodes: [], cursor: from };
	}
	if (action.type !== 'turn' || blockKind(node) === action.kind) return null;
	if (containerBlock(action.kind)?.spreads || (isToggleHeading(node) && wrapper(action.kind))) return planTurn(doc, from, to, action.kind);
	const attrs = wrapper(action.kind);
	if (attrs) {
		// A callout or a toggle holds the block as it is; from the other one, what that held.
		const type = node.type.schema.nodes[action.kind];
		if (!type) return null;
		const content = wrapper(blockKind(node)) ? Fragment.from(held(node)) : Fragment.from(node);
		return { from, to, nodes: [type.create(attrs, content)], cursor: from + 2 };
	}
	const nodes = action.kind.startsWith('toggle-h') ? headed(node, action.kind) : nodesFor(asParagraphs(node), action.kind);
	if (!nodes.length) return null;
	return { from, to, nodes, cursor: from + 1 };
}

/**
 * Blocks whose writing turns into another kind (and the containers that wrap blocks); formulas, figures, chemistry,
 * tables and the like stay as they are.
 */
const TURNABLE = new Set(['paragraph', 'heading', 'blockquote', 'bullet_list', 'ordered_list', 'code_block']);
const turnable = (node: ProseNode) => TURNABLE.has(node.type.name) || Boolean(wrapper(node.type.name));
const LISTS = new Set(['bullet_list', 'ordered_list']);

/** `nodes` as `kind`: wrapped as they are in a callout or toggle; else their writing, one list or quote or code block for them all. */
function turned(nodes: ProseNode[], kind: BlockTurn): ProseNode[] | null {
	const schema = nodes[0]?.type.schema;
	if (!schema) return null;
	const attrs = wrapper(kind);
	if (attrs) {
		const type = schema.nodes[kind];
		if (!type) return null;
		// From the other wrapper, what it held.
		const content = nodes.flatMap((node) => (wrapper(blockKind(node)) ? held(node) : [node]));
		// A toggle heading and its section: a toggle with its words for the title.
		const title = isToggleHeading(nodes[0]) && inSections(nodes).length === 1 ? schema.nodes[containerBlock(kind)?.title ?? ''] : undefined;
		if (title?.validContent(nodes[0]!.content)) content[0] = title.create(null, nodes[0]!.content);
		return [type.create(attrs, content)];
	}
	if (kind.startsWith('toggle-h')) return nodes.flatMap((node) => headed(node, kind));
	if (LIST_KINDS.has(kind) && nodes.some((node) => LISTS.has(node.type.name))) return [asList(nodes, kind)];
	const paragraphs = nodes.flatMap(asParagraphs);
	return paragraphs.length ? nodesFor(paragraphs, kind) : null;
}

const LIST_KINDS = new Set(['bullet', 'ordered', 'task']);

/** Lists (and lines beside them) as one list of `kind`: each item as it is, what is under it kept under it. */
function asList(nodes: ProseNode[], kind: BlockTurn): ProseNode {
	const lists = nodes.flatMap((node) => {
		if (!LISTS.has(node.type.name)) return nodesFor(asParagraphs(node), kind);
		const [made] = nodesFor([node.type.schema.nodes.paragraph.create()], kind);
		const like = made!.firstChild!.attrs;
		return [made!.copy(Fragment.from(asChildren(node).map((item) => item.type.create({ ...item.attrs, label: like.label, listType: like.listType, checked: kind === 'task' ? (item.attrs.checked ?? false) : null }, item.content))))];
	});
	return lists[0]!.copy(Fragment.from(lists.flatMap(asChildren).map((item, index) => (kind === 'ordered' ? item.type.create({ ...item.attrs, label: `${index + 1}.` }, item.content) : item))));
}

function asChildren(node: ProseNode): ProseNode[] {
	const children: ProseNode[] = [];
	node.forEach((child) => children.push(child));
	return children;
}

/** Lists of one type side by side as one list, as the selection's items were before they turned. */
export function joinLists(nodes: ProseNode[]): ProseNode[] {
	const joined: ProseNode[] = [];
	for (const node of nodes) {
		const last = joined[joined.length - 1];
		if (last && LISTS.has(node.type.name) && last.type === node.type) joined[joined.length - 1] = last.copy(last.content.append(node.content));
		else joined.push(node);
	}
	return joined;
}

/**
 * How deep what holds the blocks to turn is: the column both ends are in; the callout or toggle whose blocks are picked
 * themselves (from its handle, Esc: not words in it, which are its); else the page.
 */
function levelOf($from: ResolvedPos, $to: ResolvedPos): number {
	for (let depth = Math.min($from.depth, $to.depth); depth > 0; depth -= 1) {
		if (containerBlock($from.node(depth).type.name)?.holds !== 'stack' || $from.node(depth) !== $to.node(depth)) continue;
		if (depth === $from.depth && depth === $to.depth) return depth;
		if (containerBlock($from.node(depth - 1).type.name)?.holds === 'side-by-side') return depth;
	}
	return 0;
}

/** Whether columns can be made at `depth`: not in columns, nor under a list's item (indented there: other readers of the Markdown lose them). */
function spreadsAt($from: ResolvedPos, depth: number): boolean {
	for (let up = Math.min($from.depth, depth - 1); up > 0; up -= 1) {
		const node = $from.node(up);
		if (node.type.name === 'list_item' || containerBlock(node.type.name)?.holds === 'side-by-side') return false;
	}
	return true;
}

/**
 * 转换成 for what is selected, `from`–`to`, as Notion turns it:
 * - inside one list, the items the selection is in, the list split around
 *   them (the rest of it stays a list);
 * - else every block the selection is in: each heading on its own, one
 *   list, quote or code block for blocks side by side, a callout or toggle
 *   around them all; blocks with nothing to turn (a formula, a figure, a
 *   chemistry block) stay as they are between those that turn.
 * - into columns, each block (or item) in a column of its own (containers.ts, `spreads`).
 * In a column, or with the blocks of a callout or a toggle picked, it is
 * those blocks, not what holds them. Null when nothing would change.
 */
export function planTurn(doc: ProseNode, from: number, to: number, kind: BlockTurn): BlockEdit | null {
	const $from = doc.resolve(from);
	const $to = doc.resolve(Math.max(from, to));
	const spread = containerBlock(kind)?.spreads;
	// Items of one list, not all of it.
	for (let depth = Math.min($from.depth, $to.depth); depth >= 1; depth -= 1) {
		const list = $from.node(depth);
		if (!LISTS.has(list.type.name) || $to.node(depth) !== list) continue;
		const first = $from.index(depth);
		// Inside an item, that item; on the boundary after items (blocks picked whole), the one before.
		const last = Math.max(first, $to.depth > depth ? $to.index(depth) : $to.index(depth) - 1);
		if (first === 0 && last === list.childCount - 1 && depth === 1) break;
		if (spread && !spreadsAt($from, depth)) return null;
		const items = asChildren(list).slice(first, last + 1).map((item, index) => list.type.create(spread && list.attrs.order != null ? { ...list.attrs, order: Number(list.attrs.order) + first + index } : list.attrs, item));
		const parted = spread?.around(items);
		const made = parted ? [parted.node] : turned(items, kind);
		if (!made) return null;
		const before = first > 0 ? [list.copy(Fragment.from(asChildren(list).slice(0, first)))] : [];
		const after = last < list.childCount - 1 ? [list.copy(Fragment.from(asChildren(list).slice(last + 1)))] : [];
		const start = $from.before(depth);
		return { from: start, to: start + list.nodeSize, nodes: joinLists([...before, ...made, ...after]), cursor: parted ? start + (before[0]?.nodeSize ?? 0) + parted.caret : start + 1 };
	}
	// Whole blocks, at the top or of what holds them.
	const level = levelOf($from, $to);
	const start = $from.depth > level ? $from.before(level + 1) : from;
	const last = $to.depth > level ? $to.after(level + 1) : Math.max(to, start + (doc.nodeAt(start)?.nodeSize ?? 0));
	const wrapping = Boolean(wrapper(kind));
	// What holds blocks takes a toggle heading with its section; else it is the heading alone that turns.
	const end = wrapping || spread ? endWithSections(doc, start, last) : last;
	const blocks: ProseNode[] = [];
	doc.nodesBetween(start, end, (node, pos) => {
		if (pos >= start && pos + node.nodeSize <= end) blocks.push(node);
		return pos < start;
	});
	if (!blocks.length || blocks.every((node) => blockKind(node) === kind)) return null;
	if (spread) {
		const made = spreadsAt($from, level + 1) ? spread.around(blocks) : null;
		return made && { from: start, to: end, nodes: [made.node], cursor: start + made.caret };
	}
	const nodes: ProseNode[] = [];
	let run: ProseNode[] = [];
	const flush = () => {
		if (!run.length) return;
		nodes.push(...(turned(run, kind) ?? run));
		run = [];
	};
	for (const node of blocks) {
		if (wrapping || turnable(node)) run.push(node);
		else {
			flush();
			nodes.push(node);
		}
	}
	flush();
	return { from: start, to: end, nodes, cursor: start + (wrapping ? 2 : 1) };
}

/** Apply a planned edit. Used by tests; the editor dispatches the same range. */
export function applyBlockEdit(doc: ProseNode, edit: BlockEdit): ProseNode {
	const slice = edit.nodes.length ? new Slice(Fragment.from(edit.nodes), 0, 0) : Slice.empty;
	return doc.replace(edit.from, edit.to, slice);
}

/**
 * Enter in a heading opens a paragraph above (caret at the start), below
 * (caret at the end), or by splitting the text in the middle.
 */
export function headingEnter(state: EditorState, dispatch?: (tr: EditorState['tr']) => void): boolean {
	const selection = state.selection;
	if (!(selection instanceof TextSelection) || !selection.empty) return false;
	const parent = selection.$from.parent;
	if (parent.type.name !== 'heading') return false;
	const paragraph = state.schema.nodes.paragraph;
	if (!paragraph) return false;
	if (!dispatch) return true;
	const $from = selection.$from;
	if ($from.parentOffset === 0 || $from.parentOffset === parent.content.size) {
		const atEnd = $from.parentOffset === parent.content.size;
		const at = atEnd ? $from.after() : $from.before();
		let tr = state.tr.insert(at, paragraph.create());
		tr = tr.setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView();
		dispatch(tr);
		return true;
	}
	dispatch(state.tr.split($from.pos, 1, [{ type: paragraph }]).scrollIntoView());
	return true;
}
