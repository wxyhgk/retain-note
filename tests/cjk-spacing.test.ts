import assert from 'node:assert/strict';
import test from 'node:test';

import { spacesIn, wantsSpace } from '../src/studio/editor/cjk-spacing.ts';

const spaced = (text: string) => {
	let out = text;
	for (const at of [...spacesIn(text)].reverse()) out = `${out.slice(0, at)} ${out.slice(at)}`;
	return out;
};

test('a space between Chinese and Latin letters or digits that touch, either way round; none doubled', () => {
	assert.equal(spaced('用B3LYP算了3个构象'), '用 B3LYP 算了 3 个构象');
	assert.equal(spaced('用 B3LYP 算'), '用 B3LYP 算');
	assert.equal(spaced('能量为-76.4，单位Hartree。'), '能量为-76.4，单位 Hartree。');
	assert.equal(spaced('全是中文，没有要加的。'), '全是中文，没有要加的。');
	assert.equal(spaced('ORCA和Gaussian'), 'ORCA 和 Gaussian');
	assert.equal(wantsSpace('の', 'A'), true);
	assert.equal(wantsSpace('，', 'A'), false);
});
