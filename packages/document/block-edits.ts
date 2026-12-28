import { t } from '@blog/i18n/index.mjs';

import { blockId, BlockEditError, candidatesOf, findBlock, findSection, firstLine, idOf, indexBlocks, type BlockIndex } from './block-ids.ts';
import { blocksIn, isSimple, linePrefix, ownText, readBlockTree, wordsOf, type BlockNode, type MdNode } from './block-tree.ts';

/**
 * An article changed by its blocks: some put in, replaced, taken out, some words of one or one cell of a table changed,
 * all in one go or none. Only the characters of those blocks change (and the blank lines beside one put in or taken out,
 * and the number of an ordered list's new first item); then the whole is read again, and it has to say what it said
 * but for them, or nothing is changed (STRUCTURE_CHANGED).
 */

export type BlockEdit =
	| { op: 'insert'; markdown: string; before?: string; after?: string; section?: string; at?: 'start' | 'end' }
	| { op: 'replace'; id: string; markdown: string }
	| { op: 'replace_text'; id: string; old: string; new: string }
	| { op: 'delete'; id: string };

export type BlockEditResult = {
	edit: number;
	op: string;
	/** What the block was called (the one put beside, for one put in), and what the blocks of this edit are called now. */
	old?: string;
	ids: string[];
	/** The line of the body the first of them is on, from 1. */
	line?: number;
};

export type BlockEditPlan = {
	body: string;
	results: BlockEditResult[];
	/** Lists that became one with the list beside them: what each is called now. */
	merged: string[];
	/** Blocks not changed whose `[^a]` or `[words][r]` works now, as this put in what it names. */
	activated: string[];
	/** The pages the body had a block of, and has none of now. */
	lostPages: string[];
};

/** What the page is to be once changed, a block at a time. */
type Wanted = { type: string; means: string; children: Wanted[] | null; was: BlockNode | null; edit: number; now?: BlockNode };
type Added = { edit: number; text: string; wanted: Wanted[] };
type Slot = { node: BlockNode; before: Added[]; after: Added[]; gone: boolean; instead: Added | null };
type TextEdit = { edit: number; from: number; to: number; text: string };
type Splice = { from: number; to: number; text: string };

const ITEM = /^([-*+]|\d{1,9}[.)])([ \t]*)/u;
const newlines = (text: string) => text.match(/\r\n|\r|\n/gu)?.length ?? 0;

/** Lines put where the blocks around are: `prefix` before each after the first. */
function under(prefix: string, text: string, newline: string): string {
	return text.split('\n').map((line, index) => (index === 0 ? line : line.trim() ? prefix + line : prefix.trimEnd())).join(newline);
}

/** Markdown as given, without blank lines around it. */
function given(markdown: unknown, op: string): string {
	const text = typeof markdown === 'string' ? markdown.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n').replace(/^(?:[ \t]*\n)+/u, '').trimEnd() : '';
	if (!text) throw new BlockEditError('INVALID_ARGUMENTS', t('markdown 不能为空'), op === 'replace' ? t('要去掉这一块，用 delete') : t('写要插入的内容'));
	return text;
}

/** `text` read by itself, where the names in `names` (`[r]`, `[^a]`) are defined. */
function readGiven(text: string, names: readonly string[]): BlockNode[] {
	if (!names.length) return readBlockTree(text).children!;
	const blocks = readBlockTree(`${names.join('\n\n')}\n\n<!---->\n\n${text}`).children!;
	return blocks.slice(blocks.findIndex((node) => node.read.type === 'html' && node.read.value === '<!---->') + 1);
}

function wantedOf(node: BlockNode, edit: number): Wanted {
	return { type: node.type, means: node.means, children: node.children?.map((child) => wantedOf(child, edit)) ?? null, was: null, edit };
}

const definitionName = (node: BlockNode) => (node.type === 'link_def' ? `[${String(node.read.label)}]` : node.type === 'footnote_def' ? `[^${String(node.read.label)}]` : null);
const definitionKey = (node: BlockNode) => `${node.type} ${String(node.read.identifier)}`;

/** The definitions of a body: what each name stands for (the first that defines it). */
function definitionsOf(root: BlockNode): Map<string, BlockNode> {
	const found = new Map<string, BlockNode>();
	for (const node of blocksIn(root)) if (definitionName(node) && !found.has(definitionKey(node))) found.set(definitionKey(node), node);
	return found;
}

/** The pages a body has a block of. */
export function pagesIn(root: BlockNode): Set<string> {
	const pages = new Set<string>();
	for (const node of blocksIn(root)) if (node.page) pages.add(node.page);
	return pages;
}

const sameList = (one: Wanted | undefined, other: Wanted) => one?.type === 'list' && other.type === 'list' && JSON.parse(one.means).ordered === JSON.parse(other.means).ordered;

/** The page as read now against what it was to be; `activated`: what each block not changed says with the names this defined. */
function check(wanted: Wanted[], now: BlockNode[], parent: Wanted | null, seen: { activated: Map<BlockNode, string>; merged: BlockNode[]; works: BlockNode[] }): Wanted | null {
	let at = 0;
	for (let index = 0; index < wanted.length; index += 1) {
		let want = wanted[index]!;
		const have = now[at];
		if (!have) return want;
		if (want.type === 'list' && have.type === 'list') {
			while (have.children!.length > want.children!.length && sameList(wanted[index + 1], want)) {
				index += 1;
				wanted[index]!.now = have;
				want = { ...want, children: [...want.children!, ...wanted[index]!.children!] };
				if (!seen.merged.includes(have)) seen.merged.push(have);
			}
			wanted[index]!.now = have;
		}
		want.now = have;
		if (want.type !== have.type || (want.children === null) !== (have.children === null)) return want;
		if (want.means !== have.means) {
			if (!want.was || seen.activated.get(want.was) !== have.means) return want;
			seen.works.push(have);
		}
		if (want.children) {
			const wrong = check(want.children, have.children!, want, seen);
			if (wrong) return wrong;
		}
		at += 1;
	}
	return at < now.length ? (wanted.at(-1) ?? parent ?? { type: 'root', means: '', children: null, was: null, edit: 0 }) : null;
}

/** The new body is read again and has to be what was wanted. */
function verify(index: BlockIndex, body: string, wanted: Wanted[]): { now: BlockIndex; merged: string[]; activated: string[] } {
	const now = indexBlocks(body);
	const [had, has] = [definitionsOf(index.root), definitionsOf(now.root)];
	const activated = new Map<BlockNode, string>();
	const added = [...has].filter(([key]) => !had.has(key)).map(([, node]) => definitionName(node)! + ': x');
	if (added.length) {
		const walk = (was: BlockNode[], with_: BlockNode[]): void => was.forEach((node, at) => {
			const other = with_[at];
			if (other?.type !== node.type) return;
			if (other.means !== node.means) activated.set(node, other.means);
			if (node.children && other.children) walk(node.children, other.children);
		});
		walk(index.root.children!, readGiven(index.body, added));
	}
	const seen = { activated, merged: [] as BlockNode[], works: [] as BlockNode[] };
	const wrong = check(wanted, now.root.children!, null, seen);
	if (wrong) {
		if (wrong.was) {
			throw new BlockEditError('STRUCTURE_CHANGED', t('没有改：这样改会牵动别的块「{text}」', { text: firstLine(index, wrong.was) }),
				t('它会并进旁边的内容，或者还在用这次去掉的脚注、链接定义。把它一起改，或者换一种写法'), index.of.has(wrong.was) ? candidatesOf(index, [wrong.was]) : undefined);
		}
		throw new BlockEditError('STRUCTURE_CHANGED', t('没有改：第 {edit} 条的内容放进去后读成了别的样子', { edit: wrong.edit || 1 }), t('检查内容里有没有没合上的代码块、公式或 HTML，或者缺少空行'));
	}
	// A name still used is to stand for what it stood for.
	const kept = new Map<BlockNode, BlockNode>();
	const keep = (wants: Wanted[]): void => wants.forEach((want) => {
		if (want.was && want.now) kept.set(want.now, want.was);
		if (want.children) keep(want.children);
	});
	keep(wanted);
	for (const [key, was] of had) {
		const node = has.get(key);
		if (!node || kept.get(node) === was) continue;
		const [type, identifier] = [key.slice(0, key.indexOf(' ')), key.slice(key.indexOf(' ') + 1)];
		// Itself replaced by one of the same name, as asked.
		if (!kept.has(node) && ![...kept.values()].includes(was)) continue;
		const used = [...kept].some(([, block]) => !block.children && block.means.includes(`"identifier":${JSON.stringify(identifier)}`) && (type === 'footnote_def' ? block.means.includes('"footnoteReference"') : /"(?:link|image)Reference"/u.test(block.means)));
		if (used) throw new BlockEditError('STRUCTURE_CHANGED', t('没有改：正文还在用的「{name}」会换成另一处定义', { name: definitionName(was)! }), t('换一个没用过的名字，或者直接改原来那条定义'));
	}
	return { now, merged: seen.merged.map((node) => idOf(now, node)), activated: [...new Set(seen.works.map((node) => idOf(now, node)))] };
}

/** The changes to a page, put together: which blocks of which block, then the text. */
class Change {
	readonly index: BlockIndex;
	readonly newline: string;
	readonly slots = new Map<BlockNode, Slot[]>();
	readonly texts = new Map<BlockNode, TextEdit[]>();
	/** What is put in a page with nothing in it. */
	readonly alone: Added[] = [];
	readonly names: string[];

	constructor(index: BlockIndex, names: string[]) {
		this.index = index;
		this.newline = /\r\n/u.test(index.body) ? '\r\n' : '\n';
		this.names = names;
	}

	slot(node: BlockNode): Slot {
		const parent = node.parent!;
		let slots = this.slots.get(parent);
		if (!slots) this.slots.set(parent, (slots = parent.children!.map((child) => ({ node: child, before: [], after: [], gone: false, instead: null }))));
		return slots[parent.children!.indexOf(node)]!;
	}

	added(edit: number, markdown: unknown, op: string, beside: BlockNode | null): Added {
		const text = given(markdown, op);
		let blocks = readGiven(text, this.names);
		if (beside?.type === 'list_item') {
			if (blocks.length !== 1 || blocks[0]!.type !== 'list') {
				throw new BlockEditError('INVALID_ARGUMENTS', t('第 {edit} 条的位置在列表项之间，内容要写成列表项', { edit }), t('写成「- 内容」；要把别的内容放在整个列表前后，用列表那一块的编号'));
			}
			blocks = blocks[0]!.children!;
		} else if (!blocks.length) throw new BlockEditError('INVALID_ARGUMENTS', t('markdown 不能为空'), t('写要插入的内容'));
		return { edit, text, wanted: blocks.map((node) => wantedOf(node, edit)) };
	}

	/** A list whose items all go, goes; so does a quote or a footnote with nothing left in it. */
	settle(): void {
		for (let again = true; again;) {
			again = false;
			for (const [parent, slots] of [...this.slots]) {
				if (!['list', 'list_item', 'quote', 'footnote_def'].includes(parent.type)) continue;
				if (!slots.every((slot) => slot.gone && !slot.before.length && !slot.after.length)) continue;
				this.slots.delete(parent);
				this.slot(parent).gone = true;
				again = true;
			}
		}
	}

	/** One block changed twice, or in one that goes: which is meant cannot be told. */
	refuseOverlaps(touched: Map<BlockNode, number>): void {
		for (const node of [...this.slots.keys(), ...touched.keys()]) {
			for (let up: BlockNode | null = this.slots.has(node) && !touched.has(node) ? node : node.parent; up; up = up.parent) {
				if (touched.has(up)) throw new BlockEditError('INVALID_ARGUMENTS', t('第 {edit} 条改的那一块里，还有别的改动', { edit: touched.get(up)! }), t('同一处只改一次：只改外面那一块，或者只改里面的'));
			}
		}
	}

	/** The body from `from` to `to` with `splices` made in it. */
	#spliced(from: number, to: number, splices: Splice[]): string {
		let text = '';
		let at = from;
		for (const splice of [...splices].sort((one, other) => one.from - other.from || one.to - other.to)) {
			text += this.index.body.slice(at, splice.from) + splice.text;
			at = splice.to;
		}
		return text + this.index.body.slice(at, to);
	}

	#splices(node: BlockNode): Splice[] {
		const texts = this.texts.get(node);
		if (texts) return texts;
		const slots = this.slots.get(node);
		if (slots?.length) return [{ from: node.children![0]!.from, to: node.children!.at(-1)!.to, text: this.#joined(node, slots) }];
		return (node.children ?? []).flatMap((child) => this.#splices(child));
	}

	#text(node: BlockNode): string {
		return this.#spliced(node.from, node.to, this.#splices(node));
	}

	/** The blocks of `parent` as they are to be, one after another. */
	#joined(parent: BlockNode, slots: Slot[]): string {
		const { body } = this.index;
		const { newline } = this;
		const children = parent.children!;
		const prefix = parent === this.index.root ? '' : linePrefix(body, children[0]!.from);
		const items = parent.type === 'list';
		const lineOf = (node: BlockNode) => Math.max(body.lastIndexOf('\n', node.from - 1), body.lastIndexOf('\r', node.from - 1)) + 1;
		// What is between two blocks of the file up to the second's line, and what is on that line before it.
		const gaps = children.slice(1).map((node, at) => (lineOf(node) >= children[at]!.to ? body.slice(children[at]!.to, lineOf(node)) : null));
		const lead = (at: number) => (at > 0 && gaps[at - 1] !== null ? body.slice(lineOf(children[at]!), children[at]!.from) : prefix);
		const apart = !items || gaps.some((gap) => gap !== null && newlines(gap) > 1);
		const fits = (gap: string | null | undefined): gap is string => typeof gap === 'string' && newlines(gap) > 1 === apart;

		const parts: Array<{ at: number | null; text: string; added: Added | null }> = [];
		slots.forEach((slot, at) => {
			for (const added of slot.before) parts.push({ at: null, text: '', added });
			// One put in the place of one of its kind stays as near to those beside it as that was.
			if (slot.instead) parts.push({ at: slot.instead.wanted.length === 1 && slot.instead.wanted[0]!.type === slot.node.type ? at : null, text: '', added: slot.instead });
			else if (!slot.gone) parts.push({ at, text: this.#text(slot.node), added: null });
			for (const added of slot.after) parts.push({ at: null, text: '', added });
		});

		const first = items ? ITEM.exec(body.slice(children[0]!.from))! : null;
		const ordered = first !== null && /\d/u.test(first[1]!);
		const numbers = ordered ? children.map((node) => Number.parseInt(body.slice(node.from), 10)) : [];
		const every = numbers.length > 1 && numbers.every((number) => number === numbers[0]);
		let number = ordered ? numbers[0]! - (every ? 0 : 1) : 0;
		let text = '';
		parts.forEach((part, order) => {
			const before = parts[order - 1];
			if (before) {
				const [left, right] = [before.at, part.at];
				let gap: string;
				if (left !== null && right === left + 1 && gaps[left] !== null) gap = gaps[left]!;
				else if (left !== null && fits(gaps[left])) gap = gaps[left]!;
				else if (right !== null && right > 0 && fits(gaps[right - 1])) gap = gaps[right - 1]!;
				else gap = apart ? newline + prefix.trimEnd() + newline : newline;
				text += gap + (part.added || part.at === null ? prefix : lead(part.at));
			}
			if (!part.added) {
				let own = part.text;
				if (ordered) {
					// The first of a list says what it counts from.
					if (order === 0 && part.at !== 0) own = own.replace(/^\d+/u, String(numbers[0]));
					number = Number.parseInt(own, 10);
				}
				text += own;
				return;
			}
			if (!items) {
				text += under(prefix, part.added.text, newline);
				return;
			}
			text += itemsOf(part.added.text).map((item) => {
				if (!every) number += 1;
				const mark = ordered ? `${number}${first![1]!.at(-1)}` : first![1]!;
				const space = /^ {1,4}$/u.test(first![2]!) ? first![2]! : ' ';
				return item ? mark + space + under(prefix + ' '.repeat(mark.length + space.length), item, newline) : mark;
			}).join((apart ? newline + prefix.trimEnd() + newline : newline) + prefix);
		});
		return text;
	}

	body(): string {
		const { body, root } = this.index;
		if (this.alone.length) return `${body}${body && !/[\r\n]$/u.test(body) ? this.newline : ''}${this.alone.map(({ text }) => under('', text, this.newline)).join(this.newline.repeat(2))}${this.newline}`;
		return this.#spliced(0, body.length, this.#splices(root));
	}

	/** What the blocks of `node` are to be. */
	wanted(node: BlockNode): Wanted[] {
		const own = (child: BlockNode): Wanted[] => {
			const texts = this.texts.get(child);
			if (texts) {
				const { text, at } = ownText(this.index.body, child);
				let changed = text;
				for (const edit of [...texts].sort((one, other) => other.from - one.from)) changed = changed.slice(0, at.indexOf(edit.from)) + edit.text + changed.slice(at.indexOf(edit.to));
				const blocks = readGiven(changed, this.names);
				const made = child.type === 'list_item' && blocks.length === 1 && blocks[0]!.type === 'list' ? blocks[0]!.children! : blocks;
				return made.map((block) => wantedOf(block, texts[0]!.edit));
			}
			return [{ type: child.type, means: child.means, children: child.children && this.wanted(child), was: child, edit: 0 }];
		};
		if (this.alone.length && node === this.index.root) return this.alone.flatMap((added) => added.wanted);
		const slots = this.slots.get(node);
		if (!slots) return node.children!.flatMap(own);
		return slots.flatMap((slot) => [
			...slot.before.flatMap((added) => added.wanted),
			...(slot.instead ? slot.instead.wanted : slot.gone ? [] : own(slot.node)),
			...slot.after.flatMap((added) => added.wanted),
		]);
	}
}

/** The items of a list as given, each without its mark. */
function itemsOf(text: string): string[] {
	const list = readBlockTree(text).children!.find((node) => node.type === 'list')!;
	return list.children!.map((node) => {
		const own = ownText(text, node).text;
		const mark = ITEM.exec(own)!;
		const width = mark[2]!.length > 4 || !mark[2] ? mark[1]!.length + 1 : mark[0].length;
		return own.slice(Math.min(width, own.length)).split('\n').map((line, at) => (at === 0 ? line : line.replace(new RegExp(`^ {0,${width}}`, 'u'), ''))).join('\n');
	});
}

/** The names the body and what is put in it define, to read what is put in as it reads there. */
function namesOf(index: BlockIndex, texts: string[]): string[] {
	const names = new Map<string, string>();
	const take = (root: BlockNode) => definitionsOf(root).forEach((node, key) => names.set(key, `${definitionName(node)}: x`));
	take(index.root);
	for (const text of texts) if (text.includes(']:')) take(readBlockTree(text.replace(/\r\n?/gu, '\n')));
	return [...names.values()];
}

const lineAt = (body: string, at: number) => newlines(body.slice(0, at)) + 1;

/** `body` with `edits` made, each block named as in `body` before any of them. Throws BlockEditError, and then none is made. */
export function editBlocks(body: string, edits: readonly BlockEdit[]): BlockEditPlan {
	const index = indexBlocks(body);
	const change = new Change(index, namesOf(index, edits.flatMap((edit) => ('markdown' in edit && typeof edit.markdown === 'string' ? [edit.markdown] : 'new' in edit && typeof edit.new === 'string' ? [edit.new] : []))));
	const touched = new Map<BlockNode, number>();
	const touch = (node: BlockNode, edit: number) => {
		if (touched.has(node)) throw new BlockEditError('INVALID_ARGUMENTS', t('第 {one} 条和第 {other} 条改的是同一块', { one: touched.get(node)!, other: edit }), t('同一处只改一次：把它们合成一条'));
		touched.set(node, edit);
	};
	const texts = new Map<BlockNode, number>();
	edits.forEach((edit, order) => {
		const number = order + 1;
		if (edit.op === 'insert') {
			const places = [edit.before, edit.after, edit.section].filter((place) => place !== undefined);
			if (places.length > 1 || (edit.at !== undefined && (edit.before !== undefined || edit.after !== undefined || !['start', 'end'].includes(edit.at)))) {
				throw new BlockEditError('INVALID_ARGUMENTS', t('第 {edit} 条的位置写重了', { edit: number }), t('before、after、section 只给一个；at 写 start 或 end，和 section 一起用，或单独用表示整页'));
			}
			if (edit.before !== undefined || edit.after !== undefined) {
				const node = findBlock(index, edit.before ?? edit.after);
				const slot = change.slot(node);
				(edit.before !== undefined ? slot.before : slot.after).push(change.added(number, edit.markdown, 'insert', node));
				return;
			}
			const added = change.added(number, edit.markdown, 'insert', null);
			const blocks = index.root.children!;
			if (edit.section !== undefined) {
				const section = findSection(index, String(edit.section));
				change.slot(edit.at === 'start' ? section.heading : blocks[section.to - 1]!).after.push(added);
			} else if (!blocks.length) change.alone.push(added);
			else if (edit.at === 'start') change.slot(blocks[0]!).before.push(added);
			else change.slot(blocks.at(-1)!).after.push(added);
			return;
		}
		if (edit.op === 'replace') {
			const node = findBlock(index, edit.id);
			touch(node, number);
			change.slot(node).instead = change.added(number, edit.markdown, 'replace', node);
			return;
		}
		if (edit.op === 'delete') {
			const node = findBlock(index, edit.id, true);
			touch(node, number);
			change.slot(node).gone = true;
			return;
		}
		if (edit.op !== 'replace_text') throw new BlockEditError('INVALID_ARGUMENTS', t('第 {edit} 条的 op 不对', { edit: number }), t('op 写 insert、replace、replace_text 或 delete'));
		const node = findBlock(index, edit.id);
		if (node.type === 'raw') throw new BlockEditError('INVALID_ARGUMENTS', t('这一块是 HTML 或不认识的内容，不能只改几个字'), t('用 replace 把整块换掉'));
		if (typeof edit.old !== 'string' || !edit.old || typeof edit.new !== 'string') throw new BlockEditError('INVALID_ARGUMENTS', t('replace_text 要有 old 和 new'), t('old 写这一块里要改的原文，new 写改成的文字'));
		const { text, at } = ownText(body, node);
		const old = edit.old.replace(/\r\n?/gu, '\n');
		const from = text.indexOf(old);
		if (from < 0) throw new BlockEditError('INVALID_ARGUMENTS', t('这一块里没有这段：{old}', { old: old.slice(0, 120) }), t('old 要和 read_page 给的 markdown 一字不差'));
		if (text.indexOf(old, from + 1) >= 0) throw new BlockEditError('AMBIGUOUS_TARGET', t('这一块里不止一处「{old}」', { old: old.slice(0, 120) }), t('多带几个前后的字，让它只有一处'));
		if (!texts.has(node)) touch(node, number);
		texts.set(node, number);
		const mine = change.texts.get(node) ?? [];
		const span = { edit: number, from: at[from]!, to: at[from + old.length]!, text: edit.new.replace(/\r\n?/gu, '\n') };
		if (mine.some((other) => other.from < span.to && span.from < other.to)) throw new BlockEditError('INVALID_ARGUMENTS', t('第 {one} 条和第 {other} 条改的是同一块', { one: mine[0]!.edit, other: number }), t('同一处只改一次：把它们合成一条'));
		change.texts.set(node, [...mine, span]);
	});
	change.refuseOverlaps(touched);
	change.settle();
	const wanted = change.wanted(index.root);
	// From here the words put in a block have what goes before its lines.
	for (const [node, spans] of change.texts) for (const span of spans) span.text = under(linePrefix(body, node.from), span.text, change.newline);
	const next = change.body();
	const { now, merged, activated } = verify(index, next, wanted);

	const made = new Map<number, BlockNode[]>();
	const collect = (wants: Wanted[]): void => wants.forEach((want) => {
		if (want.edit && want.now) made.set(want.edit, [...(made.get(want.edit) ?? []), want.now]);
		else if (want.children) collect(want.children);
	});
	collect(wanted);
	const results = edits.map((edit, order) => {
		const nodes = made.get(edit.op === 'replace_text' ? change.texts.get(findBlock(index, edit.id))![0]!.edit : order + 1) ?? [];
		const old = edit.op === 'insert' ? edit.before ?? edit.after : edit.id;
		return { edit: order + 1, op: edit.op, ...(old ? { old } : {}), ids: [...new Set(nodes.map((node) => idOf(now, node)))], ...(nodes[0] ? { line: lineAt(next, nodes[0].from) } : {}) };
	});
	const pages = pagesIn(now.root);
	return { body: next, results, merged, activated, lostPages: [...pagesIn(index.root)].filter((page) => !pages.has(page)) };
}

/** A block as it is told: what to call it, what it is, and its Markdown, or the blocks in it. */
export type BlockView = { id?: string; type: string; markdown?: string; title?: string; language?: string; page?: string; checked?: boolean; ordered?: boolean; blocks?: BlockView[] };

export function viewBlock(index: BlockIndex, node: BlockNode): BlockView {
	const entry = index.of.get(node);
	const { read } = node;
	const view: BlockView = { ...(entry ? { id: blockId(index, entry) } : {}), type: node.type };
	if (node.type === 'code' && read.lang) view.language = String(read.lang);
	if (node.page) view.page = node.page;
	if (node.children?.length && !isSimple(node)) {
		if (node.type === 'list') view.ordered = Boolean(read.ordered);
		if (node.type === 'list_item' && typeof read.checked === 'boolean') view.checked = read.checked;
		if (node.type === 'toggle') view.title = String(read.summaryHtml ?? read.summary ?? '');
		if (node.type === 'callout') view.title = `[!${String(read.written)}]${String(read.fold ?? '')}${read.title ? ` ${String(read.title)}` : ''}`;
		if (node.type === 'footnote_def') view.title = `[^${String(read.label)}]`;
		view.blocks = node.children.map((child) => viewBlock(index, child));
	} else view.markdown = ownText(index.body, node).text;
	return view;
}

export type CellEdit = { table?: string; section?: string; row: number | string; column: number | string; value: string };

/** What a cell is to say, as Markdown in a table: one line, its bars not taken for the table's. */
export function cellMarkdown(value: string): string {
	const line = value.replace(/\r\n?/gu, '\n').trim().replace(/[ \t]*\n[ \t]*/gu, '<br>');
	const formulas: Array<[number, number]> = [];
	const look = (node: MdNode): void => {
		if (node.type === 'inlineMath' || node.type === 'math') formulas.push([node.position!.start.offset!, node.position!.end.offset!]);
		node.children?.forEach(look);
	};
	const read = (node: BlockNode) => look(node.read);
	readBlockTree(line).children!.forEach(read);
	return line.replace(/\\[\s\S]|\|/gu, (found, at: number) => {
		if (found !== '|') return found;
		// In a formula `\|` is another sign (a norm's double bar).
		return formulas.some(([from, to]) => at >= from && at < to) ? '\\vert ' : '\\|';
	});
}

/** `body` with one cell of one table changed: the table by its block's id, or the only one of a section or the page. */
export function setTableCell(body: string, { table, section, row, column, value }: CellEdit): { body: string; id: string; row: number; column: number; before: string; after: string; line: number } {
	const index = indexBlocks(body);
	if (typeof value !== 'string') throw new BlockEditError('INVALID_ARGUMENTS', t('value 要是文字'), t('清空这一格就写空字符串'));
	if (table !== undefined && section !== undefined) throw new BlockEditError('INVALID_ARGUMENTS', t('table 和 section 只给一个'), t('用 read_page 加 blocks: true 读出表格的编号'));
	let node: BlockNode;
	if (table !== undefined) {
		node = findBlock(index, table);
		if (node.type !== 'table') throw new BlockEditError('INVALID_ARGUMENTS', t('这一块不是表格'), t('用 read_page 加 blocks: true 读出表格的编号'));
	} else {
		const within = section === undefined ? null : findSection(index, section);
		const tables = index.root.children!.slice(within?.from ?? 0, within?.to).flatMap((block) => [block, ...blocksIn(block)]).filter((block) => block.type === 'table');
		if (!tables.length) throw new BlockEditError('INVALID_ARGUMENTS', t('这里没有表格'), t('用 read_page 加 blocks: true 读出表格的编号'));
		if (tables.length > 1) throw new BlockEditError('AMBIGUOUS_TARGET', t('这里有 {count} 个表格', { count: tables.length }), t('从 candidates 里挑一个，把它的编号填进 table'), candidatesOf(index, tables));
		node = tables[0]!;
	}
	const rows = node.read.children!;
	const wide = rows[0]!.children!.length;
	const words = (cell: MdNode | undefined) => (cell ? wordsOf(cell).trim() : '');
	/** A number (`2`, `#2`) counts from 1; words are those of the first column, or of the header. `#2` is never words. */
	const pick = (asked: number | string, names: string[], first: number, what: string): number => {
		const last = names.length - 1;
		const counted = typeof asked === 'number' ? asked : /^#?\d+$/u.test(asked.trim()) ? Number(asked.trim().replace('#', '')) : null;
		const inside = counted !== null && Number.isInteger(counted) && counted >= first && counted <= last;
		const named = typeof asked === 'string' && !(inside && asked.trim().startsWith('#')) ? names.flatMap((name, at) => (at > 0 && name === asked.trim() ? [at] : [])) : [];
		const found = new Set([...named, ...(inside ? [counted] : [])]);
		if (found.size === 1) return [...found][0]!;
		if (found.size > 1) throw new BlockEditError('AMBIGUOUS_TARGET', t('{what}「{asked}」不止一个', { what, asked: String(asked) }), t('写 #2 这样，表示第 2 个'));
		throw new BlockEditError('INVALID_ARGUMENTS', t('没有{what}「{asked}」', { what, asked: String(asked) }), t('能写的数字是 {first} 到 {last}，也可以写：{names}', { first, last, names: names.slice(1, 21).filter(Boolean).join('、') }));
	};
	const atRow = pick(row, ['', ...rows.slice(1).map((each) => words(each.children![0]))], 0, t('行'));
	const atColumn = pick(column, ['', ...rows[0]!.children!.map(words)], 1, t('列'));
	const asked = rows[atRow]!;
	const cell = asked.children![atColumn - 1];
	const text = cellMarkdown(value);
	let from: number;
	let to: number;
	let put = text;
	if (cell) {
		const raw = body.slice(cell.position!.start.offset!, cell.position!.end.offset!);
		// Its bars and the spaces inside them stay.
		const opens = /^\|?/u.exec(raw)![0].length;
		const closes = raw.length > opens && /(?:^|[^\\])(?:\\\\)*\|$/u.test(raw.slice(opens)) ? 1 : 0;
		const inner = raw.slice(opens, raw.length - closes);
		const start = cell.position!.start.offset! + opens;
		if (inner.trim()) {
			from = start + inner.length - inner.trimStart().length;
			to = start + inner.trimEnd().length;
		} else {
			from = start;
			to = start + inner.length;
			put = text ? ` ${text} ` : inner;
		}
	} else {
		// A row shorter than its table: the cells it has none of, up to this one.
		from = to = asked.position!.end.offset!;
		const own = body.slice(asked.position!.start.offset!, to);
		put = `${/(?:^|[^\\])(?:\\\\)*\|[ \t]*$/u.test(own) ? '' : ' |'}${'  |'.repeat(atColumn - 1 - asked.children!.length)} ${text} |`;
	}
	const next = body.slice(0, from) + put + body.slice(to);

	const cells = (read: MdNode) => read.children!.map((each) => Array.from({ length: wide }, (_, at) => JSON.stringify(each.children?.[at]?.children ?? [], (key, item) => (key === 'position' || key === 'data' ? undefined : item))));
	const change = new Change(index, []);
	const wanted = change.wanted(index.root);
	const now = readBlockTree(next);
	const same = [...blocksIn(now)][[...blocksIn(index.root)].indexOf(node)];
	const was = cells(node.read);
	const is = same?.type === 'table' ? cells(same.read) : [];
	const broken = is.length !== was.length || same!.read.children!.some((each) => (each.children?.length ?? 0) > wide && each.children!.length > (rows[same!.read.children!.indexOf(each)]!.children?.length ?? 0))
		|| was.some((line, at) => line.some((each, place) => (at !== atRow || place !== atColumn - 1) && each !== is[at]![place]));
	if (broken) throw new BlockEditError('STRUCTURE_CHANGED', t('没有改：这个值会牵动别的格子'), t('检查值里有没有没合上的代码或公式'));
	const settle = (wants: Wanted[]): void => wants.forEach((want) => {
		if (want.was === node) want.means = same!.means;
		if (want.children) settle(want.children);
	});
	settle(wanted);
	const done = verify(index, next, wanted);
	const placed = [...blocksIn(done.now.root)][[...blocksIn(index.root)].indexOf(node)]!;
	return { body: next, id: idOf(done.now, placed), row: atRow, column: atColumn, before: cell ? words(cell) : '', after: text, line: lineAt(next, placed.read.children![atRow]!.position!.start.offset!) };
}
