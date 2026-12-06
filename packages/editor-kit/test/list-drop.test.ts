import assert from 'node:assert/strict';
import test from 'node:test';

import { Schema, type Node as ProseNode } from 'prosemirror-model';
import { EditorState, NodeSelection } from 'prosemirror-state';

import { listDropStep, type ListDrop, type ListDropMode } from '../blocks/list-drop.ts';

const schema = new Schema({
	nodes: {
		doc: { content: 'block+' },
		text: { group: 'inline' },
		paragraph: { content: 'inline*', group: 'block' },
		code_block: { content: 'text*', group: 'block', code: true },
		bullet_list: { content: 'list_item+', group: 'block' },
		ordered_list: { content: 'list_item+', group: 'block', attrs: { order: { default: 1 } } },
		list_item: { content: 'paragraph block*' },
	},
});
const p = (text: string) => schema.nodes.paragraph.create(null, schema.text(text));
const code = (text: string) => schema.nodes.code_block.create(null, schema.text(text));
const li = (text: string, ...under: ProseNode[]) => schema.nodes.list_item.create(null, [p(text), ...under]);
const ul = (...items: ProseNode[]) => schema.nodes.bullet_list.create(null, items);
const ol = (...items: ProseNode[]) => schema.nodes.ordered_list.create(null, items);

/** The document as a short outline: `ul[li[甲 ul[li[甲一]]] li[乙]] 段`. */
const shape = (node: ProseNode): string => {
	if (node.isTextblock) return node.type.name === 'code_block' ? `code(${node.textContent})` : node.textContent;
	const inner = [] as string[];
	node.forEach((child) => inner.push(shape(child)));
	const name = { doc: '', bullet_list: 'ul', ordered_list: 'ol', list_item: 'li' }[node.type.name] ?? node.type.name;
	return name ? `${name}[${inner.join(' ')}]` : inner.join(' ');
};

/** Where the block or item whose first words are `text` begins. */
function posOf(doc: ProseNode, text: string, type?: string): number {
	let found = -1;
	doc.descendants((node, pos) => {
		if (found >= 0) return false;
		const first = node.isTextblock ? node : node.firstChild;
		if (first?.isTextblock && first.textContent === text && !node.isInline && (!type || node.type.name === type)) {
			found = pos;
			return false;
		}
		return true;
	});
	assert.ok(found >= 0, text);
	return found;
}

/** `dragged` (its block selected, as a handle selects it) dropped on the item `onto` as `mode` says. */
function drop(doc: ProseNode, dragged: string, draggedType: string, onto: string, mode: ListDropMode, copy = false): string | null {
	const state = EditorState.create({ doc, selection: NodeSelection.create(doc, posOf(doc, dragged, draggedType)) });
	const at: ListDrop = { item: posOf(doc, onto, 'list_item'), mode, line: { left: 0, right: 0, top: 0, bottom: 0, indent: 24 } };
	const tr = listDropStep(state, at, copy);
	return tr ? shape(tr.doc) : null;
}

const article = () => schema.nodes.doc.create(null, [ul(li('甲'), li('乙', ul(li('乙一'))), li('丙')), p('段'), code('码')]);

test('a paragraph dropped on an item’s top third goes before it, as an item; on its bottom third after it and what is under it', () => {
	assert.equal(drop(article(), '段', 'paragraph', '乙', 'before'), 'ul[li[甲] li[段] li[乙 ul[li[乙一]]] li[丙]] code(码)');
	assert.equal(drop(article(), '段', 'paragraph', '乙', 'after'), 'ul[li[甲] li[乙 ul[li[乙一]]] li[段] li[丙]] code(码)');
});

test('in the middle third it goes under the item: at the head of the list under it, or a list made for it of its list’s kind', () => {
	assert.equal(drop(article(), '段', 'paragraph', '乙', 'child'), 'ul[li[甲] li[乙 ul[li[段] li[乙一]]] li[丙]] code(码)');
	assert.equal(drop(article(), '段', 'paragraph', '甲', 'child'), 'ul[li[甲 ul[li[段]]] li[乙 ul[li[乙一]]] li[丙]] code(码)');
	const numbered = schema.nodes.doc.create(null, [ol(li('一'), li('二')), p('段')]);
	assert.equal(drop(numbered, '段', 'paragraph', '一', 'child'), 'ol[li[一 ol[li[段]]] li[二]]');
});

test('an item moves with what is under it; the list it leaves empty goes too', () => {
	assert.equal(drop(article(), '丙', 'list_item', '甲', 'child'), 'ul[li[甲 ul[li[丙]]] li[乙 ul[li[乙一]]]] 段 code(码)');
	assert.equal(drop(article(), '乙一', 'list_item', '丙', 'after'), 'ul[li[甲] li[乙] li[丙] li[乙一]] 段 code(码)');
	assert.equal(drop(article(), '乙', 'list_item', '丙', 'child'), 'ul[li[甲] li[丙 ul[li[乙 ul[li[乙一]]]]]] 段 code(码)');
});

test('another block (code, a picture) goes under the item as a block of its own, only from the middle third', () => {
	assert.equal(drop(article(), '码', 'code_block', '甲', 'child'), 'ul[li[甲 code(码)] li[乙 ul[li[乙一]]] li[丙]] 段');
	assert.equal(drop(article(), '码', 'code_block', '乙', 'child'), 'ul[li[甲] li[乙 code(码) ul[li[乙一]]] li[丙]] 段');
	assert.equal(drop(article(), '码', 'code_block', '甲', 'before'), null);
	assert.equal(drop(article(), '码', 'code_block', '甲', 'after'), null);
});

test('⌥ held, a copy goes there and the block stays where it was', () => {
	assert.equal(drop(article(), '段', 'paragraph', '甲', 'after', true), 'ul[li[甲] li[段] li[乙 ul[li[乙一]]] li[丙]] 段 code(码)');
});
