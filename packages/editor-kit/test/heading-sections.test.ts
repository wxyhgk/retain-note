import assert from 'node:assert/strict';
import test from 'node:test';

import { Schema, type Node as ProseNode } from 'prosemirror-model';
import { EditorState } from 'prosemirror-state';
import { history, undo } from 'prosemirror-history';

import { moveSection, outlineParents, planOutlineDrop, sectionEnd, type OutlineEntry } from '../blocks/heading-sections.ts';

const schema = new Schema({
	nodes: {
		doc: { content: 'block+' },
		text: { group: 'inline' },
		paragraph: { content: 'inline*', group: 'block' },
		heading: { content: 'inline*', group: 'block', attrs: { level: { default: 1 }, id: { default: '' } } },
	},
});

/** `## A` a heading of that level, anything else a paragraph. */
function docOf(lines: string[]): ProseNode {
	return schema.node(
		'doc',
		null,
		lines.map((line) => {
			const heading = /^(#{1,6}) (.*)$/u.exec(line);
			return heading ? schema.node('heading', { level: heading[1]!.length }, [schema.text(heading[2]!)]) : schema.node('paragraph', null, [schema.text(line)]);
		}),
	);
}

/** The article as lines again. */
function linesOf(doc: ProseNode): string[] {
	const lines: string[] = [];
	doc.forEach((node) => lines.push(node.type.name === 'heading' ? `${'#'.repeat(node.attrs.level)} ${node.textContent}` : node.textContent));
	return lines;
}

/** The article's headings, as the outline lists them. */
function entriesOf(doc: ProseNode): OutlineEntry[] {
	const entries: OutlineEntry[] = [];
	doc.forEach((node, offset) => {
		if (node.type.name === 'heading') entries.push({ pos: offset, level: node.attrs.level });
	});
	return entries;
}

const ARTICLE = ['开头', '## A', 'a', '### A1', 'a1', '## B', 'b', '## C', 'c'];

/** Dragged in the outline: the article after it. */
function drop(lines: string[], dragged: number, parent: number, childIndex: number | null): string[] | null {
	const state = EditorState.create({ doc: docOf(lines), plugins: [history()] });
	const plan = planOutlineDrop(state.doc, entriesOf(state.doc), dragged, parent, childIndex);
	if (!plan) return null;
	const tr = moveSection(state, entriesOf(state.doc)[dragged]!.pos, plan.before, plan.level);
	return tr ? linesOf(tr.doc) : linesOf(state.doc);
}

test('a section ends at the next heading as high or higher; the outline’s parents', () => {
	const doc = docOf(ARTICLE);
	const [a, a1, b, c] = entriesOf(doc);
	assert.equal(sectionEnd(doc, a!.pos), b!.pos);
	assert.equal(sectionEnd(doc, a1!.pos), b!.pos);
	assert.equal(sectionEnd(doc, c!.pos), doc.content.size);
	assert.deepEqual(outlineParents(entriesOf(doc)), [-1, 0, -1, -1]);
});

test('a section dragged among its siblings goes with all under it, the words before the first heading staying first', () => {
	// A (with A1) after B: the top's children are A, B, C, the place before C is 2.
	assert.deepEqual(drop(ARTICLE, 0, -1, 2), ['开头', '## B', 'b', '## A', 'a', '### A1', 'a1', '## C', 'c']);
	// C to the top: after 开头, before A.
	assert.deepEqual(drop(ARTICLE, 3, -1, 0), ['开头', '## C', 'c', '## A', 'a', '### A1', 'a1', '## B', 'b']);
	// A to the end.
	assert.deepEqual(drop(ARTICLE, 0, -1, null), ['开头', '## B', 'b', '## C', 'c', '## A', 'a', '### A1', 'a1']);
	// Where it was: nothing changes.
	assert.deepEqual(drop(ARTICLE, 2, -1, 2), ARTICLE);
});

test('dropped under another heading it goes a level lower, its sub-headings too; out of one, a level higher', () => {
	// A into B: ### A, #### A1, at B's end (before C).
	assert.deepEqual(drop(ARTICLE, 0, 2, null), ['开头', '## B', 'b', '### A', 'a', '#### A1', 'a1', '## C', 'c']);
	// A1 out of A, after B: a ## of its own.
	assert.deepEqual(drop(ARTICLE, 1, -1, 2), ['开头', '## A', 'a', '## B', 'b', '## A1', 'a1', '## C', 'c']);
	// Not into itself.
	assert.equal(drop(ARTICLE, 0, 1, null), null);
});

test('one undo puts it back; levels stay from 1 to 6', () => {
	const state = EditorState.create({ doc: docOf(ARTICLE), plugins: [history()] });
	const [a, , b] = entriesOf(state.doc);
	const moved = state.apply(moveSection(state, a!.pos, sectionEnd(state.doc, b!.pos), 2)!);
	assert.deepEqual(linesOf(moved.doc), ['开头', '## B', 'b', '## A', 'a', '### A1', 'a1', '## C', 'c']);
	let back = moved;
	assert.equal(undo(moved, (tr) => (back = back.apply(tr))), true);
	assert.deepEqual(linesOf(back.doc), ARTICLE);
	// Made a level 6: its ### A1 cannot go to 7.
	const deep = state.apply(moveSection(state, a!.pos, a!.pos, 6)!);
	assert.deepEqual(linesOf(deep.doc).slice(1, 5), ['###### A', 'a', '###### A1', 'a1']);
	assert.equal(moveSection(state, a!.pos, a!.pos, 2), null);
});
