import assert from 'node:assert/strict';
import test from 'node:test';

import { settingsCardOf, troubleOf } from '../src/retainnote/ai/panel/troubles.ts';

// What went wrong with the AI, told apart by the services' own words (troubles.ts).

const kind = (message: string) => troubleOf(message)?.kind ?? null;

test('what the author has to put right: no money, no key, a wrong key', () => {
	assert.equal(kind('402 Insufficient Balance'), 'no-balance');
	assert.equal(kind('Your credit balance is too low to access the Anthropic API.'), 'no-balance');
	// A spent balance said with a 429: no money, not 「wait a moment」.
	assert.equal(kind('429 {"error":{"code":"insufficient_quota","message":"You exceeded your current quota"}}'), 'no-balance');
	assert.equal(kind('No API key found for deepseek.'), 'no-key');
	assert.equal(kind('还没有填 pi 用的 DeepSeek 的 API key：在 AI 面板右上角「⋯ › 模型和账号」里填'), 'no-key');
	assert.equal(kind('401 Authentication Fails, Your api key: ****abcd is invalid'), 'bad-key');
	assert.equal(kind('Invalid API key · Please run /login'), 'bad-key');
	for (const found of ['no-balance', 'no-key', 'bad-key'] as const) {
		const said = troubleOf({ 'no-balance': '402', 'no-key': 'No API key', 'bad-key': '401' }[found])!;
		assert.equal(said.settings, true, `${found}: put right in 模型和账号`);
	}
});

test('what passes, or is the service’s: too many requests, the service down, the network, a model not there', () => {
	assert.equal(kind('429 Rate Limit Reached'), 'rate');
	assert.equal(kind('503 Service Unavailable'), 'busy');
	assert.equal(kind('server_error: overloaded'), 'busy');
	assert.equal(kind('fetch failed'), 'network');
	assert.equal(kind('getaddrinfo ENOTFOUND api.deepseek.com'), 'network');
	assert.equal(kind('Model Not Exist'), 'no-model');
	assert.equal(troubleOf('429 Rate Limit Reached')!.settings, false);
});

test('words of none of these: shown as they are', () => {
	assert.equal(troubleOf('opencode-go API error (400): content_policy_violation'), null);
	assert.equal(troubleOf('没能启动'), null);
	// A number that merely holds 401 is not a status.
	assert.equal(troubleOf('第 1401 行出错'), null);
});

test('the card that sets up each AI, for those that have one', () => {
	assert.equal(settingsCardOf('pi'), 'pi');
	assert.equal(settingsCardOf('deepseek-harness'), 'deepseek');
	assert.equal(settingsCardOf('opencode'), 'opencode');
	assert.equal(settingsCardOf('cline'), undefined);
	assert.equal(settingsCardOf(null), undefined);
});
