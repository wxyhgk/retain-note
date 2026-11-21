import assert from 'node:assert/strict';
import test from 'node:test';

import { tooLong } from '../context-budget.mjs';
import { refusedByService } from '../refused.mjs';

test('a request refused by its service for what is in it is told from other failures, and is not taken for the context’s size', () => {
	const refusals = [
		'opencode-go API error (400): {"code":"content_policy_violation","message":"The response was filtered due to the prompt triggering our content management policy.","param":"prompt","type":"invalid_request_error"}',
		'400 The response was filtered due to the prompt triggering Azure OpenAI’s content management policy. (content_filter)',
		'InternalError.Algo.DataInspectionFailed: data_inspection_failed: Input data may contain inappropriate content.',
		'Content Exists Risk',
		'请求包含敏感内容，已被内容审核拦截',
	];
	for (const words of refusals) assert.equal(refusedByService(words), true, words);
	for (const words of ['opencode-go API error (400): {"message":"The request contains invalid parameters."}', 'Request timed out.', '服务忙', undefined]) assert.equal(refusedByService(words), false, String(words));

	// A large conversation refused: not said as an overflow (pi would compact, keep its last turns, and be refused again).
	const failed = (errorMessage) => ({ role: 'assistant', stopReason: 'error', errorMessage });
	assert.equal(tooLong(failed(refusals[0]), 300_000), undefined);
	assert.match(tooLong(failed('opencode-go API error (400): {"message":"The request contains invalid parameters."}'), 300_000).errorMessage, /context length exceeded/u);
});
