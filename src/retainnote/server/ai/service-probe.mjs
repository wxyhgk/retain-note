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
const MAX_REPLY_BYTES = 2 * 1024 * 1024;
const WAIT = 60_000;
/** What a service is asked, a word long: what it answers is said back in 设置. */
const ASKED = '只回答一个字：好'; // i18n-ignore: for the AI

export const ADDRESS = /^https?:\/\/[^\s/]+(\/\S*)?$/u;
export const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const text = (value) => (typeof value === 'string' ? value.trim() : '');
export const trimmed = (address) => text(address).replace(/\/+$/u, '');

export function serviceAddress(address) {
	try {
		const url = new URL(address);
		if (ADDRESS.test(address) && !url.username && !url.password && !url.hash) return url;
	} catch {
		// The draft reports an invalid address.
	}
	return null;
}

/** All model setup probes for one supplied key must use the approved origin. */
export function chatModelEndpoints({ baseUrl, anthropicUrl }) {
	const base = serviceAddress(text(baseUrl));
	const anthropic = anthropicUrl ? serviceAddress(text(anthropicUrl)) : null;
	if (!base || base.search || (anthropicUrl && (!anthropic || anthropic.search || anthropic.origin !== base.origin))) {
		throw fail(t('模型服务地址必须为同源且不含凭据、查询参数和片段的 HTTP 或 HTTPS 地址'));
	}
	return { base, anthropic };
}

function endpoint(base, path) {
	const url = new URL(base);
	url.pathname = `${url.pathname.replace(/\/+$/u, '')}/${path}`;
	return url.href;
}

function messagesEndpoint(base, path) {
	return endpoint(base, /\/v1\/?$/u.test(new URL(base).pathname) ? path : `v1/${path}`);
}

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
	return parseModels(body) ?? [];
}

function parseModels(body) {
	let parsed;
	try {
		parsed = JSON.parse(body);
	} catch {
		return null;
	}
	const entries = Array.isArray(parsed?.data) ? parsed.data : Array.isArray(parsed?.models) ? parsed.models : Array.isArray(parsed) ? parsed : null;
	if (!entries || parsed?.error) return null;
	const ids = entries.map((entry) => (typeof entry === 'string' ? entry : entry?.id ?? entry?.slug ?? entry?.name)).filter((id) => typeof id === 'string' && id.trim());
	if (entries.length && !ids.length) return null;
	// Gemini's OpenAI listing names them `models/gemini-…`, asked without it.
	return [...new Set(ids.map((id) => id.trim().replace(/^models\//u, '')).filter((id) => !NOT_CHAT.test(id)))].slice(0, MAX_MODELS);
}

function codexEntries(body) {
	const parsed = JSON.parse(body);
	const native = Array.isArray(parsed?.models) && parsed.models.length > 0;
	const list = native ? parsed.models : parsed?.data;
	if (parsed?.error || !Array.isArray(list) || !list.length) return null;
	const entries = new Map();
	const seen = new Set();
	for (const model of list) {
		const raw = native ? model?.slug : model?.id;
		if (typeof raw !== 'string' || !raw.trim()) return null;
		const id = raw.trim().replace(/^models\//u, '');
		if (seen.has(id)) {
			if (native) return null;
			continue;
		}
		seen.add(id);
		if (NOT_CHAT.test(id)) continue;
		const contextWindow = [model.context_window, model.context_length, model.max_context_length, model.max_model_len].find((value) => Number.isSafeInteger(value) && value > 0);
		entries.set(id, {
			id, contextWindow, native,
			name: native && typeof model.display_name === 'string' ? model.display_name.trim().slice(0, 256) : '',
			hidden: native && model.visibility === 'hide',
		});
	}
	return { format: native ? 'native' : 'openai', entries: [...entries.values()].slice(0, MAX_MODELS) };
}

/**
 * Where its Anthropic API is: the one given, else (an address typed for a service of no kind known) the address
 * without its `/v1`, where such services usually have it beside their OpenAI one.
 * @param {{ baseUrl: string, anthropicUrl?: string, preset?: string }} service
 */
export function anthropicAt(service) {
	const given = trimmed(service.anthropicUrl);
	if (given) return given;
	if (service.preset !== 'custom') return '';
	const url = serviceAddress(service.baseUrl);
	if (!url || !/\/v1\/?$/u.test(url.pathname)) return url ? trimmed(service.baseUrl) : '';
	url.pathname = url.pathname.replace(/\/v1\/?$/u, '');
	return trimmed(url.href);
}

/**
 * @typedef {{ baseUrl: string, anthropicUrl?: string, apiKey: string, keyStyle?: 'bearer' | 'x-api-key', preset?: string, name: string }} Probed
 * @typedef {{ ok: true, answered: string } | { ok: false, why: string, keyRefused?: boolean, unsupported?: boolean }} Tried
 */

/** Asks `url` (none answering, said so), `fetchImpl` the server's fetch. */
async function reach(fetchImpl, url, options) {
	try {
		const response = await fetchImpl(url, { ...options, redirect: 'manual', signal: AbortSignal.timeout(WAIT) });
		const reader = response.body?.getReader();
		if (!reader) return { response, body: '' };
		const decoder = new TextDecoder();
		let bytes = 0;
		let body = '';
		try {
			for (;;) {
				const { done, value } = await reader.read();
				if (done) return { response, body: body + decoder.decode() };
				bytes += value.byteLength;
				if (bytes > MAX_REPLY_BYTES) {
					void reader.cancel().catch(() => {});
					return { response, body: '', error: t('服务返回的内容超过 2 MB'), code: 'response_too_large' };
				}
				body += decoder.decode(value, { stream: true });
			}
		} finally {
			reader.releaseLock();
		}
	} catch {
		return { response: null, body: '', error: t('连不上服务或等待超时'), code: 'network_error' };
	}
}

const requestFailed = ({ error, code, response }) => ({ ok: /** @type {const} */ (false), code, why: error, ...(response ? { status: response.status } : {}) });

function hideKey(value, key) {
	if (!key) return value;
	const variants = new Set([key, encodeURIComponent(key.toWellFormed()), JSON.stringify(key).slice(1, -1)]);
	for (const secret of variants) value = value.replaceAll(secret, '[redacted]');
	return value;
}

const pathOf = (url) => {
	try {
		return new URL(url).pathname;
	} catch {
		return url;
	}
};

/** A refusal said: the key, the model, an API it has not, or what it said. */
function refused(status, body, url, model, key) {
	const said = saidBy(body);
	const message = hideKey(said, key);
	if (status === 401 || status === 403) return { ok: false, code: 'unauthorized', status, keyRefused: true, why: t('不认这个 key（{status}）：{message}', { status, message }) };
	// A model it has not (OpenAI says so with a 404 too), told apart from an address it has not.
	if (unavailableModel(status, said, body)) return { ok: false, code: 'model_unavailable', status, why: t('{status}：{message}（模型 {model}）', { status, message, model }) };
	if ([404, 405, 501].includes(status)) return { ok: false, code: 'unsupported', status, unsupported: true, why: t('没有这个接口（POST {path} 回答 {status}）', { path: pathOf(url), status }) };
	return { ok: false, code: 'http_error', status, why: t('{status}：{message}', { status, message }) };
}

function unavailableModel(status, said, body) {
	return /model_not_found|model_not_available|unsupported_model/iu.test(body) ||
		([400, 404, 422, 503].includes(status) && /\bmodel\b|模型/iu.test(said) &&
			!(/page not found|no route|unknown (url|path|endpoint)|cannot post|not found for url/iu.test(said)) &&
			(status === 404 || /not found|does not exist|not (available|supported)|no available|没有|不支持/iu.test(said)));
}

/** Lists models for only the selected protocol. Chat and Responses share the OpenAI catalog. */
export async function listProtocolModels(service, protocol, fetchImpl, { codexVersion = '' } = {}) {
	const anthropic = protocol === 'anthropic';
	const base = anthropic ? anthropicAt(service) : service.baseUrl;
	if (!base) return { ok: false, code: 'unsupported', why: t('没有 Anthropic 接口的地址') };
	const key = service.apiKey;
	const headers = { accept: 'application/json' };
	if (anthropic) headers['anthropic-version'] = '2023-06-01';
	if (key) {
		if (anthropic && service.keyStyle === 'x-api-key') headers['x-api-key'] = key;
		else headers.authorization = `Bearer ${key}`;
	}
	let url = anthropic ? messagesEndpoint(base, 'models') : endpoint(base, 'models');
	const fallback = anthropic ? endpoint(base, 'models') :
		/\/v\d+(?:beta\d*)?(?:\/|$)/u.test(new URL(base).pathname) ? url : endpoint(base, 'v1/models');
	const ask = (address) => {
		const target = new URL(address);
		if (codexVersion) target.searchParams.set('client_version', codexVersion);
		return reach(fetchImpl, target.href, { headers });
	};
	let answer = await ask(url);
	if (!answer.error && [404, 405].includes(answer.response.status) && fallback !== url) {
		url = fallback;
		answer = await ask(url);
	}
	if (answer.error) return requestFailed(answer);
	const { response: { ok, status }, body } = answer;
	if (ok) {
		if (codexVersion) {
			let catalog;
			try {
				catalog = codexEntries(body);
			} catch {
				// The catalog error below also covers invalid JSON.
			}
			if (catalog?.entries.length) return { ok: true, models: catalog.entries.filter((model) => !model.hidden && model.id !== key).map((model) => model.id), catalog };
			return { ok: false, code: 'catalog_rejected', status, why: t('服务没有返回可用的 Codex 模型目录或 OpenAI 模型列表') };
		}
		const models = parseModels(body);
		if (models) return { ok: true, models: models.filter((model) => model !== key) };
		return { ok: false, code: 'invalid_response', status, why: t('GET {path} 没有返回模型目录格式的 JSON', { path: pathOf(url) }) };
	}
	if ([404, 405, 501].includes(status)) return { ok: false, code: 'unsupported', status, why: t('没有模型目录接口（GET {path} 回答 {status}）', { path: pathOf(url), status }) };
	const message = hideKey(saidBy(body), key);
	if (status === 401 || status === 403) return { ok: false, code: 'unauthorized', status, why: t('模型目录拒绝鉴权（{status}）：{message}', { status, message }) };
	return { ok: false, code: 'http_error', status, why: t('模型目录请求失败（{status}）：{message}', { status, message }) };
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
	const asks = [reach(fetchImpl, endpoint(baseUrl, 'models'), { headers: { accept: 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) } })];
	if (anthropic) asks.push(reach(fetchImpl, messagesEndpoint(anthropic, 'models'), { headers: { accept: 'application/json', 'anthropic-version': '2023-06-01', ...(key ? { 'x-api-key': key, authorization: `Bearer ${key}` } : {}) } }));
	const answers = await Promise.all(asks);
	const catalogs = answers.map(({ response, body }) => response?.ok ? parseModels(body) : null).filter((models) => models !== null);
	const models = [...new Set(catalogs.flat())].slice(0, MAX_MODELS);
	const refusedAll = answers.every(({ response }) => response && (response.status === 401 || response.status === 403));
	return { models, listed: catalogs.length > 0, refused: refusedAll ? { status: answers[0].response.status, said: hideKey(saidBy(answers[0].body), key) } : null };
}

/** A word asked by Chat Completions, as pi and OpenCode ask (some take `max_completion_tokens` only: asked so again). */
async function tryChat(service, model, fetchImpl) {
	const url = endpoint(service.baseUrl, 'chat/completions');
	const key = text(service.apiKey);
	const ask = (limit) => reach(fetchImpl, url, {
		method: 'POST',
		headers: { 'content-type': 'application/json', accept: 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
		body: JSON.stringify({ model, messages: [{ role: 'user', content: ASKED }], stream: false, ...limit }),
	});
	let answer = await ask({ max_tokens: 16 });
	if (!answer.error && answer.response.status === 400 && /max_tokens/iu.test(answer.body)) answer = await ask({ max_completion_tokens: 16 });
	if (answer.error) return requestFailed(answer);
	const { response, body } = answer;
	if (!response.ok) return refused(response.status, body, url, model, key);
	try {
		const parsed = JSON.parse(body);
		if (!Array.isArray(parsed?.choices)) throw new Error('no choices');
		const said = parsed.choices[0]?.message?.content;
		return { ok: true, answered: typeof said === 'string' ? hideKey(said.trim(), key) : '', model: typeof parsed.model === 'string' ? parsed.model : model };
	} catch {
		return { ok: false, code: 'invalid_response', unsupported: true, why: t('回答不是这个接口的格式（POST {path}）', { path: pathOf(url) }) };
	}
}

/** A word asked of its Responses API as Codex asks: streamed, nothing kept by the service. */
async function tryResponses(service, model, fetchImpl) {
	const url = endpoint(service.baseUrl, 'responses');
	const key = text(service.apiKey);
	const answer = await reach(fetchImpl, url, {
		method: 'POST',
		headers: { 'content-type': 'application/json', accept: 'text/event-stream', ...(key ? { authorization: `Bearer ${key}` } : {}) },
		body: JSON.stringify({ model, input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: ASKED }] }], stream: true, store: false }),
	});
	if (answer.error) return requestFailed(answer);
	const { response, body } = answer;
	if (!response.ok) return refused(response.status, body, url, model, key);
	const notIt = { ok: false, code: 'invalid_response', unsupported: true, why: t('回答不是这个接口的格式（POST {path}）', { path: pathOf(url) }) };
	if (!(response.headers.get('content-type') ?? '').includes('text/event-stream')) {
		try {
			const parsed = JSON.parse(body);
			if (parsed?.object === 'response' || Array.isArray(parsed?.output)) return { ok: false, code: 'stream_required', why: t('不会一点一点地回答（stream），Codex 用不了') };
		} catch {
			// Not JSON either.
		}
		return notIt;
	}
	// Its events: Responses' (response.created, response.output_text.delta, response.completed…), or a failure said.
	let answered = '';
	let seen = false;
	let completed = false;
	let actualModel = '';
	for (const line of body.split('\n')) {
		if (!line.startsWith('data:')) continue;
		let event;
		try {
			event = JSON.parse(line.slice(5).trim());
		} catch {
			continue;
		}
		if (typeof event?.type !== 'string') continue;
		if (typeof event.model === 'string') actualModel = event.model;
		if (typeof event.response?.model === 'string') actualModel = event.response.model;
		if (['error', 'response.failed', 'response.incomplete'].includes(event.type)) {
			const upstream = event.error ?? event.response?.error;
			const said = String(upstream?.message ?? event.message ?? event.response?.incomplete_details?.reason ?? event.type);
			const code = unavailableModel(400, said, String(upstream?.code ?? event.code ?? '')) ? 'model_unavailable' : 'response_failed';
			return { ok: false, code, why: t('回答出错：{message}（模型 {model}）', { message: hideKey(said, key).slice(0, 300), model }) };
		}
		if (event.type.startsWith('response.')) seen = true;
		if (event.type === 'response.completed') completed = true;
		if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') answered += event.delta;
	}
	if (completed) return { ok: true, answered: hideKey(answered.trim(), key), model: actualModel || model };
	return seen ? { ok: false, code: 'response_incomplete', why: t('回答流已关闭，未收到 Responses 完成事件') } : notIt;
}

/**
 * A word asked of its Anthropic API as Claude Code asks it: the key as `x-api-key` (ANTHROPIC_API_KEY), else as a
 * bearer token (ANTHROPIC_AUTH_TOKEN) — the one it took is how Claude Code is given it.
 */
async function tryAnthropic(service, model, fetchImpl) {
	const base = anthropicAt(service);
	if (!base) return { ok: false, code: 'unsupported', unsupported: true, why: t('没有 Anthropic 接口的地址') };
	const url = messagesEndpoint(base, 'messages');
	const key = text(service.apiKey);
	const ask = (style) => reach(fetchImpl, url, {
		method: 'POST',
		headers: { 'content-type': 'application/json', 'anthropic-version': '2023-06-01', ...(key ? (style === 'bearer' ? { authorization: `Bearer ${key}` } : { 'x-api-key': key }) : {}) },
		body: JSON.stringify({ model, max_tokens: 16, messages: [{ role: 'user', content: ASKED }] }),
	});
	const first = service.keyStyle === 'bearer' ? 'bearer' : 'x-api-key';
	let style = first;
	let answer = await ask(style);
	if ([401, 403].includes(answer.response?.status) && key) {
		const alternate = first === 'bearer' ? 'x-api-key' : 'bearer';
		const again = await ask(alternate);
		if (again.response?.ok || (again.response && ![401, 403].includes(again.response.status))) {
			style = alternate;
			answer = again;
		}
	}
	if (answer.error) return requestFailed(answer);
	const { response, body } = answer;
	if (!response.ok) return refused(response.status, body, url, model, key);
	try {
		const parsed = JSON.parse(body);
		if (!Array.isArray(parsed?.content)) throw new Error('no content');
		return { ok: true, answered: hideKey(parsed.content.map((block) => (typeof block?.text === 'string' ? block.text : '')).join('').trim(), key), keyStyle: style };
	} catch {
		return { ok: false, code: 'invalid_response', unsupported: true, why: t('回答不是这个接口的格式（POST {path}）', { path: pathOf(url) }) };
	}
}

const TESTS = { chat: tryChat, responses: tryResponses, anthropic: tryAnthropic };

/** Tries the chosen model through the chosen API, without a catalog lookup. */
export function testProtocol(service, protocol, model, fetchImpl) {
	return TESTS[protocol](service, model, fetchImpl);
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
