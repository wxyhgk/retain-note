import assert from 'node:assert/strict';
import test from 'node:test';

import { LOGOS } from '../src/retainnote/ai/logos/logos.ts';
import { modelName, routeOf, shortName, vendorOf, VENDORS } from '../src/retainnote/ai/panel/model-vendors.ts';

// Whose a model is, for the model menu's logo and group (ai/panel/model-vendors.ts): by its maker, not by the service it
// is had through; that service only when the model itself does not say.

test('each maker the menu knows has its logo, in one colour and in its own', () => {
	for (const vendor of VENDORS) {
		const logo = LOGOS[vendor.id];
		assert.ok(logo, vendor.id);
		for (const svg of [logo.mono, logo.color]) {
			assert.match(svg, /^<svg width="1em" height="1em" aria-hidden="true" /u, vendor.id);
			assert.doesNotMatch(svg, /<title>|^<svg[^>]*style=/u, vendor.id);
		}
		assert.match(logo.mono, /fill="currentColor"/u, vendor.id);
	}
	assert.equal(new Set(VENDORS.map((vendor) => vendor.id)).size, VENDORS.length);
});

test('OpenCode’s models (the ones in the author’s menu): by the model, the gateway before it only when the model does not say', () => {
	const of = (value: string, name = value) => vendorOf([value, name]);
	// Muse Spark is Meta’s, had through Cloudflare’s gateway.
	assert.equal(of('cloudflare-ai-gateway/muse-spark', 'cloudflare-ai-gateway/Muse Spark'), 'meta');
	// A model the gateway does not say whose: the gateway’s.
	assert.equal(of('cloudflare-ai-gateway/beam', 'cloudflare-ai-gateway/Beam 2'), 'cloudflare');
	// Tencent’s Hunyuan (HY).
	assert.equal(of('opencode/hy4-free', 'Hy4'), 'hunyuan');
	assert.equal(of('opencode/hunyuan-t1', 'Hunyuan T1'), 'hunyuan');
	// OpenCode’s free ones: by the model after `opencode/`.
	assert.equal(of('opencode/mimo-v2.6-flash-free', 'MiMo V2.6 Flash Free'), 'xiaomi');
	assert.equal(of('opencode/nemotron-3-super-free', 'Nemotron 3 Super Free'), 'nvidia');
	assert.equal(of('opencode/minimax-m2.5-free', 'MiniMax M2.5 Free'), 'minimax');
	// Names that say no maker: no one’s (OpenCode is the program, not a maker).
	assert.equal(of('opencode/big-pickle', 'Big Pickle'), null);
	assert.equal(of('opencode/ember-1', 'Ember 1'), null);
	assert.equal(of('opencode/pareto', 'Pareto'), null);
	assert.equal(of('Ember 1'), null);
	assert.equal(of('Pareto'), null);
});

test('a maker’s models, however had: through a gateway, by their own service, by their names', () => {
	const of = (...said: string[]) => vendorOf(said);
	assert.equal(of('openrouter/meta-llama/llama-4-maverick'), 'meta');
	assert.equal(of('together/meta-llama/Llama-3.3-70B-Instruct-Turbo'), 'meta');
	assert.equal(of('groq/llama-3.3-70b-versatile'), 'meta');
	assert.equal(of('cloudflare-ai-gateway/workers-ai/@cf/meta/llama-3.1-8b-instruct'), 'meta');
	assert.equal(of('ollama/llama3.2'), 'meta');
	assert.equal(of('ollama/qwen3:8b'), 'qwen');
	assert.equal(of('openrouter/anthropic/claude-sonnet-4.5'), 'claude');
	assert.equal(of('vercel/openai/gpt-5'), 'openai');
	assert.equal(of('openrouter/openai/gpt-oss-120b'), 'openai');
	assert.equal(of('fireworks/accounts/fireworks/models/deepseek-v3p1'), 'deepseek');
	assert.equal(of('siliconflow/Qwen/Qwen3-235B-A22B'), 'qwen');
	assert.equal(of('mistral/mistral-large-latest'), 'mistral');
	assert.equal(of('openrouter/mistralai/devstral-medium'), 'mistral');
	assert.equal(of('cohere/command-a-03-2025'), 'cohere');
	// Made from another's model: whose it is now.
	assert.equal(of('nvidia/llama-3.1-nemotron-ultra-253b-v1'), 'nvidia');
	assert.equal(of('openrouter/deepseek/deepseek-r1-distill-llama-70b'), 'deepseek');
	assert.equal(of('openrouter/nvidia/nemotron-nano-9b-v2'), 'nvidia');
	assert.equal(of('azure/phi-4'), 'microsoft');
	assert.equal(of('openrouter/microsoft/mai-ds-r1'), 'microsoft');
	assert.equal(of('volcengine/doubao-seed-1.6'), 'doubao');
	assert.equal(of('openrouter/bytedance/seed-oss-36b-instruct'), 'doubao');
	assert.equal(of('qianfan/ernie-4.5-turbo-128k'), 'wenxin');
	assert.equal(of('openrouter/baidu/ernie-4.5-300b-a47b'), 'wenxin');
	assert.equal(of('stepfun/step-3'), 'stepfun');
	assert.equal(of('01-ai/yi-lightning'), 'yi');
	assert.equal(of('perplexity/sonar-pro'), 'perplexity');
	assert.equal(of('ai21/jamba-large-1.7'), 'ai21');
	assert.equal(of('amazon-bedrock/amazon.nova-pro-v1:0'), 'nova');
	assert.equal(of('amazon-bedrock/anthropic.claude-sonnet-4-5'), 'claude');
	assert.equal(of('openrouter/ibm-granite/granite-4.0-h-micro'), 'ibm');
	assert.equal(of('openrouter/liquid/lfm-2.2-6b'), 'liquid');
	assert.equal(of('openrouter/inflection/inflection-3-pi'), 'inflection');
	assert.equal(of('openrouter/meituan/longcat-flash-chat'), 'longcat');
	assert.equal(of('openrouter/inclusionai/ling-1t'), 'ling');
	assert.equal(of('openrouter/kwaipilot/kat-coder-pro'), 'kwaipilot');
	assert.equal(of('openrouter/allenai/olmo-3-32b-think'), 'ai2');
	assert.equal(of('openrouter/arcee-ai/trinity-mini'), 'arcee');
	assert.equal(of('openrouter/inception/mercury-coder'), 'inception');
	assert.equal(of('openrouter/google/gemma-3-27b-it'), 'gemini');
	assert.equal(of('openrouter/x-ai/grok-4'), 'grok');
	assert.equal(of('openrouter/moonshotai/kimi-k2'), 'kimi');
	assert.equal(of('zai/glm-4.6'), 'zhipu');
	// The gateway’s own, or one it does not say whose: the gateway’s.
	assert.equal(of('openrouter/auto'), 'openrouter');
	assert.equal(of('groq/compound'), 'groq');
	assert.equal(of('deepseek/some-new-name'), 'deepseek');
	// Unknown service, unknown model.
	assert.equal(of('other/one'), null);
});

test('what it is had through counts only when the model does not say: Claude Code’s tiers, a service’s models', () => {
	assert.equal(vendorOf(['default', 'Default', 'Opus 4.5 · Most capable'], 'claude-account'), 'claude');
	assert.equal(vendorOf(['default', 'Default (recommended)'], 'claude-account'), 'claude');
	assert.equal(vendorOf(['kimi-for-coding', 'kimi-for-coding'], 'openrouter'), 'kimi');
	assert.equal(vendorOf(['fake-main', 'fake-main'], 'custom'), null);
	assert.equal(vendorOf(['["deepseek-account","deepseek-v4-pro"]', 'deepseek-v4-pro']), 'deepseek');
	// The AIs themselves (让另一个 AI 看看).
	assert.equal(vendorOf(['claude-code', 'Claude Code']), 'claude');
	assert.equal(vendorOf(['codex', 'Codex']), 'openai');
	assert.equal(vendorOf(['opencode', 'OpenCode']), null);
	// What it is said to be, with a `/` in it, is not a service.
	assert.equal(vendorOf(['m1', 'M1', 'Fast model w/ reasoning']), null);
});

test('names: a gateway’s left out of the name, said apart; ids made readable as before', () => {
	assert.equal(modelName({ value: 'cloudflare-ai-gateway/muse-spark', name: 'cloudflare-ai-gateway/Muse Spark' }), 'Muse Spark');
	assert.equal(routeOf('cloudflare-ai-gateway/Muse Spark'), 'cloudflare-ai-gateway');
	assert.equal(modelName({ value: 'x', name: 'Cloudflare AI Gateway/Muse Spark' }), 'Muse Spark');
	assert.equal(routeOf('Cloudflare AI Gateway/Muse Spark'), 'Cloudflare AI Gateway');
	assert.equal(modelName({ value: 'opencode/big-pickle', name: 'Big Pickle' }), 'Big Pickle');
	assert.equal(routeOf('Big Pickle'), null);
	assert.equal(routeOf('Fast model w/ reasoning'), null);
	assert.equal(routeOf('deepseek/deepseek-v4-pro'), null);
	assert.equal(modelName({ value: 'deepseek/deepseek-v4-pro', name: 'deepseek/deepseek-v4-pro' }), 'DeepSeek V4 Pro');
	assert.equal(modelName({ value: 'openrouter/meta-llama/llama-4-maverick', name: 'openrouter/meta-llama/llama-4-maverick' }), 'Llama 4 Maverick');
	assert.equal(modelName({ value: 'claude-haiku-4-5', name: 'claude-haiku-4-5' }), 'Haiku 4.5');
	assert.equal(modelName({ value: 'default', name: 'Default', description: 'Opus 4.5' }), 'Opus 4.5');
	assert.equal(shortName('DeepSeek V4 Pro', 'deepseek'), 'V4 Pro');
	assert.equal(shortName('Amazon Nova Pro', 'nova'), 'Nova Pro');
	assert.equal(shortName('Muse Spark', 'meta'), 'Muse Spark');
});
