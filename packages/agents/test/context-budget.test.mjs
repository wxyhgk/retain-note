import assert from 'node:assert/strict';
import test from 'node:test';

import { isContextOverflow } from '@earendil-works/pi-ai/compat';
import { SettingsManager } from '@earendil-works/pi-coding-agent';

import { contextTokens, tooLong, usableWindow, USABLE_CONTEXT, withinBudget } from '../context-budget.mjs';

const million = { provider: 'opencode-go', id: 'muse-spark-1.3-contributor', contextWindow: 1_048_576 };
const small = { provider: 'deepseek', id: 'deepseek-chat', contextWindow: 128_000 };
const failed = (errorMessage) => ({ role: 'assistant', content: [], stopReason: 'error', errorMessage });

test('a window of a million used as 272k; a smaller one as it is', () => {
	assert.equal(usableWindow(million), USABLE_CONTEXT);
	assert.equal(usableWindow(small), 128_000);
	const settings = withinBudget(SettingsManager.inMemory());
	const reserve = settings.getCompactionSettings(million).reserveTokens;
	// pi compacts past window − reserve: 272k less its own reserve (16k) for the million, as it was for the other.
	assert.equal(million.contextWindow - reserve, USABLE_CONTEXT - 16_384);
	assert.equal(settings.getCompactionSettings(small).reserveTokens, 16_384);
});

test('a 400, a timeout, no answer made, with the context past 200k: said as an overflow pi knows; else left as it is', () => {
	for (const words of ['opencode-go API error (400): {"message":"The request contains invalid parameters."}', 'Request timed out.', 'server_error: The model failed to generate a response.']) {
		const said = tooLong(failed(words), 415_000);
		assert.ok(said, words);
		assert.ok(isContextOverflow(said), said.errorMessage);
		assert.match(said.errorMessage, /^对话太长了/u);
		assert.ok(said.errorMessage.endsWith(`服务说：${words}`));
	}
	// Small: a timeout is a timeout.
	assert.equal(tooLong(failed('Request timed out.'), 50_000), undefined);
	// Not what an overflow may be: a key refused, too many requests.
	assert.equal(tooLong(failed('401 invalid api key'), 415_000), undefined);
	assert.equal(tooLong(failed('429 rate limit reached'), 415_000), undefined);
	// Known already, or no failure.
	assert.equal(tooLong(failed('prompt is too long: 213462 tokens > 200000 maximum'), 415_000), undefined);
	assert.equal(tooLong({ role: 'assistant', content: [], stopReason: 'stop' }, 415_000), undefined);
	// The context not known (just compacted): left as it is.
	assert.equal(tooLong(failed('Request timed out.'), null), undefined);
});

test('what is used counted as its service last said, when pi counts less (by characters, after a failure left out); unknown after compacting', () => {
	const answered = (input) => ({ type: 'message', message: { role: 'assistant', stopReason: 'toolUse', usage: { input, output: 100, cacheRead: 0, cacheWrite: 0, totalTokens: input + 100 } } });
	const failure = { type: 'message', message: { role: 'assistant', stopReason: 'error', errorMessage: 'Request timed out.', usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 } } };
	const leftOut = { type: 'context_edit', targetId: 'x', replacement: null };
	const branch = [answered(415_437), failure, leftOut, failure];
	assert.equal(contextTokens(159_302, branch), 415_537);
	// pi's own count when it is the more.
	assert.equal(contextTokens(500_000, branch), 500_000);
	// What was said before a compaction is not what is used now.
	assert.equal(contextTokens(30_000, [...branch, { type: 'compaction', summary: '…' }, failure]), 30_000);
	assert.equal(contextTokens(null, branch), null);
	assert.equal(contextTokens(undefined, branch), undefined);
});
