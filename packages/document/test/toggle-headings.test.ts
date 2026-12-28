import assert from 'node:assert/strict';
import test from 'node:test';

import { articleGlance, headingAnchors } from '@blog/markdown/articles/heading-anchors.mjs';

import { findSection, indexBlocks } from '../block-ids.ts';
import { moveBlocksToPage } from '../block-moves.ts';
import { sectionTakenOut, withLinkAt } from '../page-links.ts';
import { markdownSection } from '../../../src/retainnote/ops/markdown-section.mjs';

const body = '前言。\n\n<!-- toggle -->\n## 推导\n\n推导的正文。\n\n## 结论\n\n结论正文。\n';

test('a toggle heading is a heading by its words: links to it, its section, blocks', () => {
	const plain = body.replace('<!-- toggle -->\n', '');
	assert.deepEqual(headingAnchors(body), headingAnchors(plain));
	assert.deepEqual(articleGlance(body, '推导'), articleGlance(plain, '推导'));
	const section = findSection(indexBlocks(body), '推导');
	assert.equal(section.heading.type, 'heading');
	assert.match(JSON.stringify(markdownSection(body, '推导')), /推导的正文/u);
});

test('its mark goes with it: taken out, moved to another page; a line put after its section stays out of it', () => {
	const taken = sectionTakenOut(body, '推导')!;
	assert.equal(taken.title, '推导');
	assert.equal(taken.without('[推导](/x/)'), '前言。\n\n[推导](/x/)\n\n## 结论\n\n结论正文。\n');
	const moved = moveBlocksToPage(body, '别的一页。\n', { section: '推导' }, { at: 'end' } as never);
	assert.ok(JSON.stringify(moved).includes('别的一页。\\n\\n<!-- toggle -->\\n## 推导\\n\\n推导的正文。'));
	assert.ok(!JSON.stringify(moved).includes('前言。\\n\\n<!-- toggle -->'));
	assert.equal(withLinkAt(body, '[新](/x/)', '## 推导'), body.replace('推导的正文。\n', '推导的正文。\n\n[新](/x/)\n'));
});
