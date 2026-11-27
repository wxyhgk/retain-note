import assert from 'node:assert/strict';
import test from 'node:test';

import { Fragment, Schema, Slice } from '@milkdown/prose/model';

import { slicePages } from '../src/retainnote/editor/database/database-drop.ts';

const schema = new Schema({
	nodes: { doc: { content: 'block+' }, paragraph: { group: 'block', content: 'text*' }, heading: { group: 'block', content: 'text*' }, text: {} },
	marks: { link: { attrs: { href: {}, title: { default: null } } } },
});
const line = (title: string, href: string) => schema.node('paragraph', null, [schema.text(title, [schema.mark('link', { href })])]);
const slice = (...nodes: ReturnType<typeof line>[]) => new Slice(Fragment.from(nodes), 0, 0);

test('a dragged slice is pages when its lines are each a page alone; empty lines among them let be', () => {
	assert.deepEqual(slicePages(slice(line('甲', '/blog/jia/'), line('乙', '/blog/yi/'))), ['jia', 'yi']);
	// The empty line a selection from the margin takes at the end.
	assert.deepEqual(slicePages(slice(line('甲', '/blog/jia/'), schema.node('paragraph'), line('乙', '/blog/yi/'), schema.node('paragraph'))), ['jia', 'yi']);
	// Anything else among them: not pages (dropped as it would be).
	assert.equal(slicePages(slice(line('甲', '/blog/jia/'), schema.node('paragraph', null, [schema.text('一句话')]))), null);
	assert.equal(slicePages(slice(line('外面', 'https://example.com/'))), null);
	assert.equal(slicePages(slice(schema.node('paragraph'))), null);
});
