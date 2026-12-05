import assert from 'node:assert/strict';
import test from 'node:test';

import { Schema, type Node as ProseNode } from 'prosemirror-model';
import { EditorState, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

import { BlockRangeSelection } from '../packages/editor-kit/blocks/block-range.ts';
import { holdBlocks, letGo, movedBlocksPlugin, putBack, takeOut, withBlocksAtEnd, withoutBlocks } from '../src/retainnote/editor/move-blocks.ts';

// 移到… (editor/move-blocks.ts): blocks held, taken out of the page once the other page has them, put back by 撤销.

const schema = new Schema({
	nodes: {
		doc: { content: 'block+' },
		text: { group: 'inline' },
		paragraph: { content: 'inline*', group: 'block' },
		list_item: { content: 'paragraph block*', group: 'listItem' },
		bullet_list: { content: 'listItem+', group: 'block' },
	},
	marks: { link: { attrs: { href: {} } } },
});

const p = (text: string) => schema.nodes.paragraph!.create(null, text ? schema.text(text) : null);
const pageLine = (title: string, slug: string) => schema.nodes.paragraph!.create(null, schema.text(title, [schema.marks.link!.create({ href: `/blog/${slug}/` })]));
const li = (text: string) => schema.nodes.list_item!.create(null, p(text));
const ul = (...items: string[]) => schema.nodes.bullet_list!.create(null, items.map(li));
const doc = (...blocks: ProseNode[]) => schema.nodes.doc!.create(null, blocks);

/** Markdown enough to tell blocks apart: a paragraph its words, a list's items `- `. */
function write(page: ProseNode): string {
	const out: string[] = [];
	page.forEach((node) => {
		if (node.type.name === 'bullet_list') node.forEach((item) => out.push(`- ${item.textContent}`));
		else out.push(node.textContent);
	});
	return out.join('\n\n');
}

/** What the editor reads back of Markdown (paragraphs only). */
const parse = (markdown: string) => doc(...markdown.split('\n\n').map(p));

/** An editor enough for these: its state, the transactions it takes. */
function viewOf(document: ProseNode): EditorView & { state: EditorState } {
	const view = {
		state: EditorState.create({ doc: document, plugins: [movedBlocksPlugin()] }),
		dispatch(tr: Transaction) {
			view.state = view.state.apply(tr);
		},
	};
	return view as unknown as EditorView & { state: EditorState };
}

/** The blocks from the one whose text is `from` to the one whose text is `to`, selected as blocks. */
function select(view: EditorView & { state: EditorState }, from: string, to = from): void {
	const at = (text: string) => {
		let found = -1;
		view.state.doc.descendants((node, pos) => {
			if (found < 0 && node.type.name !== 'doc' && node.textContent === text && (node.type.name === 'list_item' || view.state.doc.resolve(pos).depth === 0)) found = pos;
			return found < 0;
		});
		assert.ok(found >= 0, text);
		return found;
	};
	view.dispatch(view.state.tr.setSelection(BlockRangeSelection.tryCreate(view.state.doc, at(from), at(to))!));
}

const files = () => [];

test('blocks held, taken out, and put back as they were when nothing was done since', () => {
	const original = doc(p('一'), pageLine('子页', 'child'), p('二'), p('三'));
	const view = viewOf(original);
	select(view, '子页', '二');
	const held = holdBlocks(view, write, files)!;
	assert.equal(held.markdown, '子页\n\n二');
	assert.equal(held.count, 2);
	assert.deepEqual(held.pages, ['child']);
	assert.ok(takeOut(view, held));
	assert.ok(view.state.doc.eq(doc(p('一'), p('三'))));
	assert.ok(putBack(view, held, parse));
	assert.ok(view.state.doc.eq(original));
});

test('typed elsewhere meanwhile: found where they are now, and put back there', () => {
	const view = viewOf(doc(p('一'), p('二'), p('三')));
	select(view, '二');
	const held = holdBlocks(view, write, files)!;
	// Typed in the block above while the other page was written.
	view.dispatch(view.state.tr.insertText('前', 1));
	assert.ok(takeOut(view, held));
	assert.ok(view.state.doc.eq(doc(p('前一'), p('三'))));
	view.dispatch(view.state.tr.insertText('后', view.state.doc.content.size - 1));
	assert.ok(putBack(view, held, parse));
	assert.ok(view.state.doc.eq(doc(p('前一'), p('二'), p('三后'))));
});

test('an item of a list: written in its list, taken out of it, back in it', () => {
	const original = doc(p('上'), ul('甲', '乙', '丙'), p('下'));
	const view = viewOf(original);
	select(view, '乙');
	const held = holdBlocks(view, write, files)!;
	assert.equal(held.markdown, '- 乙');
	assert.ok(takeOut(view, held));
	assert.ok(view.state.doc.eq(doc(p('上'), ul('甲', '丙'), p('下'))));
	view.dispatch(view.state.tr.insertText('！', 1));
	assert.ok(putBack(view, held, parse));
	assert.ok(view.state.doc.eq(doc(p('！上'), ul('甲', '乙', '丙'), p('下'))));
});

test('changed meanwhile: not taken out; the page shown anew: put back by their Markdown where they were', () => {
	const view = viewOf(doc(p('一'), p('二'), p('三')));
	select(view, '二');
	const changed = holdBlocks(view, write, files)!;
	view.dispatch(view.state.tr.insertText('改', 4));
	assert.equal(takeOut(view, changed), false);
	assert.ok(view.state.doc.eq(doc(p('一'), p('改二'), p('三'))));

	select(view, '三');
	const held = holdBlocks(view, write, files)!;
	assert.ok(takeOut(view, held));
	// The page opened again: another document, the same text.
	view.state = EditorState.create({ doc: doc(p('一'), p('改二')), plugins: [movedBlocksPlugin()] });
	assert.ok(putBack(view, held, parse));
	assert.ok(view.state.doc.eq(doc(p('一'), p('改二'), p('三'))));
	// Once back, not again.
	assert.equal(putBack(view, held, parse), false);
	letGo(changed);
});

test('the other page: the blocks at its end, and taken from there again as they were', () => {
	const page = "---\ntitle: '目标'\n---\n\n原有的段落。\n";
	const moved = withBlocksAtEnd(page, '第一段。\n\n![图](./img/a-1.png)');
	assert.equal(moved, "---\ntitle: '目标'\n---\n\n原有的段落。\n\n第一段。\n\n![图](./img/a-1.png)\n");
	assert.equal(withoutBlocks(moved, '第一段。\n\n![图](./img/a-1.png)'), page);
	// Written on after them there: what follows stays.
	assert.equal(withoutBlocks(`${moved}\n后来写的。\n`, '第一段。\n\n![图](./img/a-1.png)'), "---\ntitle: '目标'\n---\n\n原有的段落。\n\n后来写的。\n");
	// Only as blocks of their own: not words of another block ending the same.
	assert.equal(withoutBlocks("前\n\n又是第一段。\n", '第一段。'), null);
	assert.equal(withoutBlocks("前\n\n第一段。\n\n又是第一段。\n", '第一段。'), "前\n\n又是第一段。\n");
	// Changed there: not taken.
	assert.equal(withoutBlocks(moved.replace('a-1.png', 'b.png'), '第一段。\n\n![图](./img/a-1.png)'), null);
});
