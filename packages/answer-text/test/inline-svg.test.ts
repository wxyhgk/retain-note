import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { closesFence, fenceInlineSvg, fenceInlineSvgIncremental, openingFence } from '../inline-svg.ts';

/** An `<svg>` written as HTML in an answer, made an ```svg block (inline-svg.ts). */

const SVG = '<svg viewBox="0 0 10 10">\n\n<circle r="4"/>\n</svg>';

describe('inline svg', () => {
	test('an element that begins a line becomes a block, blank lines in it kept', () => {
		assert.equal(fenceInlineSvg(`图：\n\n${SVG}\n\n完。`, false), `图：\n\n\`\`\`svg\n${SVG}\n\`\`\`\n\n完。`);
	});

	test('code blocks and words that only name it stay as written', () => {
		const fenced = '```html\n<svg></svg>\n```\n';
		assert.equal(fenceInlineSvg(fenced, false), fenced);
		assert.equal(fenceInlineSvg('用 `<svg>` 画', false), '用 `<svg>` 画');
		assert.equal(fenceInlineSvg('    <svg></svg>', false), '    <svg></svg>');
	});

	test('one not closed: an open block while written, left alone once finished', () => {
		assert.equal(fenceInlineSvg('<svg viewBox="0 0 1 1">\n<rect', true), '```svg\n<svg viewBox="0 0 1 1">\n<rect');
		assert.equal(fenceInlineSvg('<svg viewBox="0 0 1 1">\n<rect', false), '<svg viewBox="0 0 1 1">\n<rect');
	});

	test('what follows the element on its line goes on after the block; backticks in it lengthen the fence', () => {
		assert.equal(fenceInlineSvg('<svg><text>a</text></svg> 后面', false), '```svg\n<svg><text>a</text></svg>\n```\n后面');
		assert.equal(fenceInlineSvg('<svg><text>```</text></svg>', false), '````svg\n<svg><text>```</text></svg>\n````\n');
	});

	test('as it grows, the same as scanning it whole', () => {
		const whole = `前\n\n${SVG}\n\n\`\`\`js\nlet a = '<svg>';\n\`\`\`\n\n<svg><path d="M0 0"/></svg>\n后`;
		let state;
		for (let at = 1; at <= whole.length; at += 3) {
			state = fenceInlineSvgIncremental(whole.slice(0, at), true, state);
			assert.equal(state.output, fenceInlineSvg(whole.slice(0, at), true), `at ${at}`);
		}
		assert.equal(fenceInlineSvgIncremental(whole, false, state).output, fenceInlineSvg(whole, false));
	});

	test('fences (CommonMark §4.5)', () => {
		assert.equal(openingFence('```svg\n'), '```');
		assert.equal(openingFence('~~~~\n'), '~~~~');
		assert.equal(openingFence('```a`b\n'), null);
		assert.equal(closesFence('````\n', '```'), true);
		assert.equal(closesFence('``` x\n', '```'), false);
		assert.equal(closesFence('~~~\n', '```'), false);
	});
});
