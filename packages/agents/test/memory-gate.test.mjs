// Adapted from ReinAgent (https://github.com/web3claw/ReinAgent), src/lib/memory/extraction/gating.test.mjs, MIT License, Copyright (c) 2026 ReinAgent Contributors.
import assert from 'node:assert/strict';
import test from 'node:test';

import { afterSmallTalk, graphemeLength, MIN_INTERVAL, skipReason } from '../memory-gate.mjs';

const T0 = 1_000_000_000;

test('nothing, a command, too short, punctuation only: not asked about', () => {
	assert.equal(skipReason({ said: '', now: T0 }), 'empty');
	assert.equal(skipReason({ said: '   ', now: T0 }), 'empty');
	assert.equal(skipReason({ said: '/compact 以后都这样', now: T0 }), 'command');
	assert.equal(skipReason({ said: '好', now: T0 }), 'too-short');
	assert.equal(skipReason({ said: '改短点', now: T0 }), 'too-short');
	assert.equal(skipReason({ said: '！！！。。。？？？', now: T0 }), 'punctuation-only');
});

test('small talk (greetings, thanks, a yes), however it is strung together: not asked about', () => {
	for (const said of ['你好，早上好呀', '好的，谢谢！', '谢谢你，辛苦了 👍', '收到，明白了，没问题', 'OK thanks!', '嗯嗯好的好的']) {
		assert.equal(skipReason({ said, now: T0 }), 'small-talk', said);
	}
	// Small talk before a rule: the rule is what counts.
	assert.equal(afterSmallTalk('好的，谢谢！以后都用中文'), '以后都用中文');
	assert.equal(skipReason({ said: '好的，以后 Python 都用四格缩进', now: T0 }), null);
	assert.equal(skipReason({ said: '谢谢，公式不要自动编号', now: T0 }), null);
});

test('a rule said: asked about; but once per thing said, not too soon after the last, not while another is asked', () => {
	assert.equal(skipReason({ said: '以后 Python 都用四格缩进', now: T0 }), null);
	assert.equal(skipReason({ said: '别用 kimi-k3', now: T0 }), null);
	assert.equal(skipReason({ said: '别用 kimi-k3', key: 'a', lastKey: 'a', now: T0 }), 'already-asked');
	assert.equal(skipReason({ said: '别用 kimi-k3', key: 'b', lastKey: 'a', lastAt: T0, now: T0 + 5_000 }), 'too-soon');
	assert.equal(skipReason({ said: '别用 kimi-k3', key: 'b', lastKey: 'a', lastAt: T0, now: T0 + MIN_INTERVAL }), null);
	assert.equal(skipReason({ said: '别用 kimi-k3', busy: true, now: T0 }), 'busy');
});

test('characters counted as a reader counts them: 中文 and emoji one each', () => {
	assert.equal(graphemeLength('中文两字'), 4);
	assert.equal(graphemeLength('👍🏽👍'), 2);
	assert.equal(graphemeLength('abc'), 3);
});
