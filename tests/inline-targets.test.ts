import assert from 'node:assert/strict';
import test from 'node:test';
import { SELECTION_END as end, SELECTION_START as start } from '@blog/document/source-lines.ts';
import { continuationTarget, documentTarget, markedTarget, proposal, writingInstruction } from '../src/retainnote/ai/inline-targets.ts';

test('exact selection leaves surrounding Markdown, punctuation and padding intact', () => {
	const words = markedTarget('开头 **' + start + ' old ' + end + '**。', 'words')!;
	assert.equal(words.selected, 'old');
	assert.equal(proposal(words, '  new\n'), '开头 ** new **。');
	assert.throws(() => proposal(words, 'two\nlines'));
	assert.throws(() => proposal(words, '   '));
	for (const marked of [null, end + start, start + start + end, start + end + end, start + ' ' + end]) {
		assert.equal(markedTarget(marked, 'words'), null);
	}
});

test('blank line inserts a block and normal selection rewrites it', () => {
	const blank = markedTarget('p1\n' + start + '<br />' + end + '\np2', 'block')!;
	assert.equal(blank.mode, 'write');
	assert.equal(proposal(blank, 'text'), 'p1\n\ntext\n\np2\n');
	assert.equal(markedTarget(start + 'p' + end, 'block')?.mode, 'rewrite');
});

test('continuations insert after the whole block with the following block preserved', () => {
	const block = markedTarget('before\n\n' + start + '**paragraph**' + end + '\n\n# after', 'block')!;
	const target = continuationTarget(block);
	assert.equal(target.mode, 'write');
	assert.equal(target.selected, '');
	assert.equal(target.before, 'before\n\n**paragraph**');
	assert.equal(proposal(target, 'next'), 'before\n\n**paragraph**\n\nnext\n\n# after\n');
	assert.match(writingInstruction(target, '举例', []), /只输出新增/u);
});

test('whole-page changes never send original front matter as the selected passage', () => {
	const target = documentTarget('---\ntitle: Private\n---\n\npublic', 'page');
	assert.equal(target.selected.trim(), 'public');
	assert.equal(proposal(target, 'new'), 'new\n');
});

test('refresh only a real, unique AI summary section and preserve the following section', () => {
	const original = 'Intro\n\n~~~\n## AI 小结\n~~~';
	const once = proposal(documentTarget(original, 'summary'), 'Old');
	assert.equal(once, original + '\n\n## AI 小结\n\nOld\n');
	const next = documentTarget(once + '\n## Further\n\nMore', 'summary');
	assert.equal(proposal(next, 'New'), original + '\n\n## AI 小结\n\nNew\n\n## Further\n\nMore\n');
	assert.ok(!writingInstruction(next, 'Summarize', []).includes('Old'));
	assert.throws(() => documentTarget(once + '\n## AI 小结\n', 'summary'));
	assert.throws(() => proposal(next, '### Another'));
	assert.throws(() => writingInstruction(documentTarget('', 'summary'), 'Summarize', []));
	assert.throws(() => writingInstruction(documentTarget('x'.repeat(60001), 'summary'), 'Summarize', []));
});

test('references are bounded, quoted and kept separate from the author instruction', () => {
	const target = documentTarget('original', 'page');
	const page = { title: 'A"\n"', slug: 'a', source: '---\ntitle: Private\n---\n' + 'a'.repeat(6100), revision: 'r' };
	const prompt = writingInstruction(target, 'Write', [page]);
	assert.ok(!prompt.includes('Private'));
	assert.ok(prompt.endsWith('\nWrite'));
	const json = JSON.parse(prompt.split('\n').at(-2)!);
	assert.equal(json.title, page.title);
	assert.equal(json.body.length, 6000);
	assert.equal(json.truncated, true);
	assert.throws(() => writingInstruction(target, 'Write', Array(6).fill(page)));
});
