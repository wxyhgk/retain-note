import { t } from '@blog/i18n/index.mjs';

/**
 * What a service of 设置 › AI › 服务 speaks, found by asking it (ai-services.mjs): its models listed (OpenAI's `GET
 * /models`, Anthropic's `GET /v1/models`), and a word asked by each of the three APIs the panel's AIs speak — OpenAI's
 * Chat Completions (`POST /chat/completions`), OpenAI's Responses (`POST /responses`, streamed, as Codex asks) and
 * Anthropic's Messages (`POST /v1/messages`, as Claude Code asks). Each said plainly: works, or why not (no such API
 * there, the key refused, the model unknown).
 */

/** The three APIs, by the names the settings keep them under. */
export const PROTOCOLS = Object.freeze(['chat', 'responses', 'anthropic']);

/** Not models to talk with (a key lists them all): left out of the model menu. */
export const NOT_CHAT = /embed|tts|whisper|dall-e|gpt-image|imagen|image-gen|-image\b|moderation|transcribe|audio|realtime|davinci|babbage|sora|rerank|speech|\bocr\b|-ocr|seedream|seedance|seededit|flux|stable-diffusion|cogview|cogvideo|kolors|video|text-to|\bwan\d/iu;
const MAX_MODELS = 400;
const WAIT = 60_000;
/** What a service is asked, a word long: what it answers is said back in 设置. */
const ASKED = '只回答一个字：好'; // i18n-ignore: for the AI

export const ADDRESS = /^https?:\/\/[^\s/]+(\/\S*)?$/u;
export const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const text = (value) => (typeof value === 'string' ? value.trim() : '');
export const trimmed = (address) => text(address).replace(/\/+$/u, '');

/** What a service said in a refusal: its message, else the start of what it sent. */
export function saidBy(body) {
	try {
		const parsed = JSON.parse(body);
		const said = parsed?.error?.message ?? parsed?.message ?? parsed?.detail ?? parsed?.error ?? parsed?.msg;
		if (typeof said === 'string' && said) return said.slice(0, 300);
	} catch {
		// Not JSON: as it came.
	}
	return String(body ?? '').replace(/\s+/gu, ' ').trim().slice(0, 200);
}

/** The models of a listing (OpenAI's `data`, Anthropic's `data`, some others' `models`), those to talk with. */
export function modelsOf(body) {
	let parsed;
	try {
		parsed = JSON.parse(body);
	} catch {
		return [];
	}
	const entries = Array.isArray(parsed?.data) ? parsed.data : Array.isArray(parsed?.models) ? parsed.models : Array.isArray(parsed) ? parsed : [];
	const ids = entries.map((entry) => (typeof entry === 'string' ? entry : entry?.id ?? entry?.name)).filter((id) => typeof id === 'string' && id.trim());
	// Gemini's OpenAI listing names them `models/gemini-…`, asked without it.
	return [...new Set(ids.map((id) => id.trim().replace(/^models\//u, '')).filter((id) => !NOT_CHAT.test(id)))].slice(0, MAX_MODELS);
}

/**
 * Where its Anthropic API is: the one given, else (an address typed for a service of no kind known) the address
 * without its `/v1`, where such services usually have it beside their OpenAI one.
 * @param {{ baseUrl: string, anthropicUrl?: string, preset?: string }} service
 */
export function anthropicAt(service) {
	const given = trimmed(service.anthropicUrl);
	if (given) return given;
	return service.preset === 'custom' ? trimmed(service.baseUrl).replace(/\/v1$/u, '') : '';
}

/**
 * @typedef {{ baseUrl: string, anthropicUrl?: string, apiKey: string, keyStyle?: 'bearer' | 'x-api-key', preset?: string, name: string }} Probed
 * @typedef {{ ok: true, answered: string } | { ok: false, why: string, keyRefused?: boolean, unsupported?: boolean }} Tried
 */

/** Asks `url` (none answering, said so), `fetchImpl` the server's fetch. */
async function reach(fetchImpl, url, options) {
	try {
		const response = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(WAIT) });
		return { response, body: await response.text() };
	} catch (error) {
		return { response: null, body: '', error: t('连不上：{error}', { error: error instanceof Error ? error.message : String(error) }) };
	}
}

const pathOf = (url) => {
	try {
		return new URL(url).pathname;
	} catch {
		return url;
	}
};

/** A refusal said: the key, the model, an API it has not, or what it said. */
function refused(status, body, url, model) {
	const said = saidBy(body);
	if (status === 401 || status === 403) return { ok: false, keyRefused: true, why: t('不认这个 key（{status}）：{message}', { status, message: said }) };
	// A model it has not (OpenAI says so with a 404 too), told apart from an address it has not.
	if (/model/iu.test(said) && !/page not found|no route|unknown (url|path|endpoint)|cannot post|not found for url/iu.test(said)) return { ok: false, why: t('{status}：{message}（模型 {model}）', { status, message: said, model }) };
	if ([404, 405, 501].includes(status) || /not (found|supported|implemented)|no route|unknown (url|path|endpoint)|cannot post/iu.test(said)) return { ok: false, unsupported: true, why: t('没有这个接口（POST {path} 回答 {status}）', { path: pathOf(url), status }) };
	return { ok: false, why: t('{status}：{message}', { status, message: said }) };
}

/**
 * Its models, as it lists them: by OpenAI's API at its address, and by Anthropic's where it has one (with the key
 * sent both ways it may take it). `refused`: every listing refused the key.
 * @param {Probed} service
 * @param {typeof fetch} fetchImpl
 */
export async function listModels(service, fetchImpl) {
	const baseUrl = trimmed(service.baseUrl);
	const anthropic = anthropicAt(service);
	const key = text(service.apiKey);
	const asks = [reach(fetchImpl, `${baseUrl}/models`, { headers: { accept: 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) } })];
	if (anthropic) asks.push(reach(fetchImpl, `${anthropic}/v1/models`, { headers: { accept: 'application/json', 'anthropic-version': '2023-06-01', ...(key ? { 'x-api-key': key, authorization: `Bearer ${key}` } : {}) } }));
	const answers = await Promise.all(asks);
	const models = [...new Set(answers.flatMap(({ response, body }) => (response?.ok ? modelsOf(body) : [])))].slice(0, MAX_MODELS);
	const refusedAll = answers.every(({ response }) => response && (response.status === 401 || response.status === 403));
	return { models, listed: answers.some(({ response }) => response?.ok), refused: refusedAll ? { status: answers[0].response?.status ?? 401, said: saidBy(answers[0].body) } : null };
}

/** A word asked by Chat Completions, as pi and OpenCode ask (some take `max_completion_tokens` only: asked so again). */
async function tryChat(service, model, fetchImpl) {
	const url = `${trimmed(service.baseUrl)}/chat/completions`;
	const key = text(service.apiKey);
	const ask = (limit) => reach(fetchImpl, url, {
		method: 'POST',
		headers: { 'content-type': 'application/json', accept: 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
		body: JSON.stringify({ model, messages: [{ role: 'user', content: ASKED }], stream: false, ...limit }),
	});
	let { response, body, error } = await ask({ max_tokens: 16 });
	if (!response) return { ok: false, why: error };
	if (response.status === 400 && /max_tokens/iu.test(body)) ({ response, body, error } = await ask({ max_completion_tokens: 16 }));
	if (!response) return { ok: false, why: error };
	if (!response.ok) return refused(response.status, body, url, model);
	try {
		const parsed = JSON.parse(body);
		if (!Array.isArray(parsed?.choices)) throw new Error('no choices');
		const said = parsed.choices[0]?.message?.content;
		return { ok: true, answered: typeof said === 'string' ? said.trim() : '' };
	} catch {
		return { ok: false, unsupported: true, why: t('回答不是这个接口的格式（POST {path}）', { path: pathOf(url) }) };
	}
}

/** A word asked of its Responses API as Codex asks: streamed, nothing kept by the service. */
async function tryResponses(service, model, fetchImpl) {
	const url = `${trimmed(service.baseUrl)}/responses`;
	const key = text(service.apiKey);
	const { response, body, error } = await reach(fetchImpl, url, {
		method: 'POST',
		headers: { 'content-type': 'application/json', accept: 'text/event-stream', ...(key ? { authorization: `Bearer ${key}` } : {}) },
		body: JSON.stringify({ model, input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: ASKED }] }], stream: true, store: false }),
	});
	if (!response) return { ok: false, why: error };
	if (!response.ok) return refused(response.status, body, url, model);
	const notIt = { ok: false, unsupported: true, why: t('回答不是这个接口的格式（POST {path}）', { path: pathOf(url) }) };
	if (!(response.headers.get('content-type') ?? '').includes('text/event-stream')) {
		try {
			const parsed = JSON.parse(body);
			if (parsed?.object === 'response' || Array.isArray(parsed?.output)) return { ok: false, why: t('不会一点一点地回答（stream），Codex 用不了') };
		} catch {
			// Not JSON either.
		}
		return notIt;
	}
	// Its events: Responses' (response.created, response.output_text.delta, response.completed…), or a failure said.
	let answered = '';
	let seen = false;
	for (const line of body.split('\n')) {
		if (!line.startsWith('data:')) continue;
		let event;
		try {
			event = JSON.parse(line.slice(5).trim());
		} catch {
			continue;
		}
		if (typeof event?.type !== 'string') continue;
		if (event.type === 'error' || event.type === 'response.failed') {
			const said = event.error?.message ?? event.message ?? event.response?.error?.message ?? event.type;
			return { ok: false, why: t('回答出错：{message}（模型 {model}）', { message: String(said).slice(0, 300), model }) };
		}
		if (event.type.startsWith('response.')) seen = true;
		if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') answered += event.delta;
	}
	return seen ? { ok: true, answered: answered.trim() } : notIt;
}

/**
 * A word asked of its Anthropic API as Claude Code asks it: the key as `x-api-key` (ANTHROPIC_API_KEY), else as a
 * bearer token (ANTHROPIC_AUTH_TOKEN) — the one it took is how Claude Code is given it.
 */
async function tryAnthropic(service, model, fetchImpl) {
	const base = anthropicAt(service);
	if (!base) return { ok: false, unsupported: true, why: t('没有 Anthropic 接口的地址') };
	const url = `${base}/v1/messages`;
	const key = text(service.apiKey);
	const ask = (style) => reach(fetchImpl, url, {
		method: 'POST',
		headers: { 'content-type': 'application/json', 'anthropic-version': '2023-06-01', ...(key ? (style === 'bearer' ? { authorization: `Bearer ${key}` } : { 'x-api-key': key }) : {}) },
		body: JSON.stringify({ model, max_tokens: 16, messages: [{ role: 'user', content: ASKED }] }),
	});
	const first = service.keyStyle === 'bearer' ? 'bearer' : 'x-api-key';
	let style = first;
	let { response, body, error } = await ask(style);
	if (response && (response.status === 401 || response.status === 403) && key) {
		style = first === 'bearer' ? 'x-api-key' : 'bearer';
		const again = await ask(style);
		if (again.response && again.response.ok) ({ response, body, error } = again);
		else style = first;
	}
	if (!response) return { ok: false, why: error };
	if (!response.ok) return refused(response.status, body, url, model);
	try {
		const parsed = JSON.parse(body);
		if (!Array.isArray(parsed?.content)) throw new Error('no content');
		return { ok: true, answered: parsed.content.map((block) => (typeof block?.text === 'string' ? block.text : '')).join('').trim(), keyStyle: style };
	} catch {
		return { ok: false, unsupported: true, why: t('回答不是这个接口的格式（POST {path}）', { path: pathOf(url) }) };
	}
}

/**
 * What a service speaks: its models listed, a word asked by each API with the model given (else the one its kind
 * suggests, if it lists it, else the first it lists, else the first typed by hand). Refused outright when it does not
 * take the key anywhere, or there is no model to ask with.
 * @param {Probed & { model?: string, extraModels?: string[] }} service
 * @param {{ fetch: typeof fetch, suggested?: string }} options
 * @returns {Promise<{ model: string, models: string[], listed: boolean, keyStyle: 'bearer' | 'x-api-key', protocols: Record<'chat' | 'responses' | 'anthropic', Tried> }>}
 */
export async function probeService(service, { fetch: fetchImpl, suggested = '' }) {
	const listing = await listModels(service, fetchImpl);
	const extra = Array.isArray(service.extraModels) ? service.extraModels.map(text).filter(Boolean) : [];
	const known = [...listing.models, ...extra];
	const model = text(service.model) || (suggested && (!listing.models.length || known.includes(suggested)) ? suggested : '') || known[0] || '';
	if (!model) {
		if (listing.refused) throw fail(t('{name} 不认这个 key（{status}）：{message}', { name: service.name, status: listing.refused.status, message: listing.refused.said }), 502);
		throw fail(t('{name} 没有列出模型：在「手填的模型」里填一个再检查', { name: service.name }), 502);
	}
	const [chat, responses, anthropic] = await Promise.all([tryChat(service, model, fetchImpl), tryResponses(service, model, fetchImpl), tryAnthropic(service, model, fetchImpl)]);
	const tried = [chat, responses, anthropic];
	if (tried.every((entry) => !entry.ok && entry.keyRefused)) throw fail(t('{name} 不认这个 key：{message}', { name: service.name, message: chat.why }), 502);
	const keyStyle = anthropic.ok && anthropic.keyStyle ? anthropic.keyStyle : service.keyStyle === 'x-api-key' ? 'x-api-key' : 'bearer';
	const plain = (entry) => (entry.ok ? { ok: true, answered: entry.answered } : entry);
	return { model, models: listing.models, listed: listing.listed, keyStyle, protocols: { chat: plain(chat), responses: plain(responses), anthropic: plain(anthropic) } };
}
