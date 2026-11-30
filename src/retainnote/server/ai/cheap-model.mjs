import presets from './model-presets.json' with { type: 'json' };

/**
 * The cheap model the RetainNote asks for its own small jobs, the author's AIs aside: 记住这条？ (memory-suggest.mjs), 要点
 * (chat-digest.mjs), 对话整理 (chat-filing.mjs), 整理记忆 (memory-dream.mjs), 每天简报 (daily-brief.mjs), 找你可能感兴趣的
 * (interest-finder.mjs), the scheduled runs (scheduled-run.mjs), the AI panel's welcome's suggestions
 * (welcome-suggestions.mjs). Which one (cheapModel) and how it is asked (askModel).
 *
 * 识别图片 is not of it: the model for pictures is the one the author set for it (ai-vision.mjs).
 */

/** @typedef {{ name: string, baseUrl: string, apiKey: string, keyStyle: string, model: string }} CheapModel */

/**
 * The cheap model of the services the author has a key for: DeepSeek's fast one, by Anthropic's API (as Claude Code
 * asks it, panel-models.mjs), with the key saved for Claude Code's DeepSeek, else pi's. None: null.
 * @param {Record<string, any>} settings the RetainNote's settings
 * @returns {CheapModel | null}
 */
export function cheapModel(settings) {
	const preset = presets.claudeCode.find((entry) => entry.id === 'deepseek');
	if (!preset) return null;
	const text = (value) => (typeof value === 'string' ? value.trim() : '');
	const panel = settings?.panelModels && typeof settings.panelModels === 'object' ? settings.panelModels : {};
	const own = panel.services?.deepseek ?? {};
	const apiKey = text(own.apiKey) || text(panel.pi?.keys?.deepseek);
	if (!apiKey) return null;
	// pi's key is used at the preset's address and model (pi has its own; the service is the same).
	const fromClaude = Boolean(text(own.apiKey));
	const model = (fromClaude && text(own.fast)) || preset.fast;
	const baseUrl = (fromClaude && text(own.baseUrl)) || preset.baseUrl;
	// Never Kimi (dear), whatever was typed for the fast model.
	if (!model || /kimi/iu.test(model)) return null;
	return { name: preset.name, baseUrl, apiKey, keyStyle: preset.keyStyle, model };
}

/**
 * `model` (cheapModel's) asked once, by Anthropic's API (DeepSeek's is that too): `system`, then `content` said by the
 * user; its words (its text blocks; its thinking left out). Refused: an error saying the service and status.
 * @param {CheapModel} model
 * @param {{ system: string, content: string, maxTokens: number, timeout: number, fetch?: typeof fetch }} asked
 */
export async function askModel(model, { system, content, maxTokens, timeout, fetch: fetchImpl = globalThis.fetch }) {
	const headers = { 'content-type': 'application/json', 'anthropic-version': '2023-06-01', ...(model.keyStyle === 'bearer' ? { authorization: `Bearer ${model.apiKey}` } : { 'x-api-key': model.apiKey }) };
	const response = await fetchImpl(`${model.baseUrl.replace(/\/+$/u, '')}/v1/messages`, {
		method: 'POST',
		headers,
		body: JSON.stringify({ model: model.model, max_tokens: maxTokens, temperature: 0, system, messages: [{ role: 'user', content }] }),
		signal: AbortSignal.timeout(timeout),
	});
	const body = await response.text();
	if (!response.ok) throw new Error(`${model.name} ${response.status}: ${body.slice(0, 200)}`);
	const parsed = JSON.parse(body);
	return (parsed.content ?? []).map((block) => (block?.type === 'text' ? block.text : '')).join('');
}
