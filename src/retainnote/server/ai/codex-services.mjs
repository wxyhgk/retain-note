import { randomBytes } from 'node:crypto';

import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';
import presets from './model-presets.json' with { type: 'json' };
import { t } from '@blog/i18n/index.mjs';

/**
 * The services the AI panel's Codex talks to besides its own setting: as many as the author adds (OpenAI with an API
 * key, OpenRouter, any other address), each speaking OpenAI's Responses API, the only one Codex speaks (its
 * `wire_api = "responses"`). Kept as `panelModels.codex` in the RetainNote's settings (out of git, readable by the author
 * alone): `{ last, services: [{ id, preset, name, baseUrl, apiKey, model, models }] }`; the page sees whether a key is
 * there, never the key.
 *
 * Each conversation keeps the service it runs on (its record's `serviceId`), so two can run on two services at once:
 * every conversation has its own codex-acp. A conversation is started on a service by its environment, as codex-acp
 * reads it: `CODEX_CONFIG` (merged into Codex's session config) names a model provider of RetainNote's own — its address,
 * `wire_api = "responses"`, the variable its key is read from (`env_key`) — and the model; `MODEL_PROVIDER` chooses it.
 * The key is in that variable alone, never in a file: the author's ~/.codex/config.toml and Codex's login are let be.
 * `codex-own` (Codex 自己的设置): nothing given, Codex as it is set up on this machine (its ChatGPT login, or whatever
 * ~/.codex says).
 *
 * Codex's model menu lists its own (OpenAI's) models, and takes no other: a service's models are those it listed when it
 * was saved (`GET /models`) and the one the author typed, shown in their place (AgentSession's `models.choices`); another
 * of them chosen starts Codex again with it, the conversation resumed.
 */

/** Codex as it is set up on this machine: nothing given to it. */
export const CODEX_OWN = 'codex-own';
/** The kinds of service offered first (model-presets.json): their address, where a key is got, a model suggested. */
export const CODEX_PRESETS = Object.freeze(presets.codex);
/** The model provider Codex is given (its id in Codex's config), and the variable its key is read from. */
export const CODEX_PROVIDER = 'retainnote';
export const CODEX_KEY_ENV = 'RETAINNOTE_CODEX_API_KEY';

/** Whether `id` names one of Codex's services (its own setting among them), not another AI's (Claude Code's, pi's). */
export const isCodexService = (id) => typeof id === 'string' && id.startsWith('codex-');

const ADDRESS = /^https?:\/\/[^\s/]+(\/\S*)?$/u;
/** Not models to talk with (an OpenAI key lists them all): left out of the model menu. */
const NOT_CHAT = /embed|tts|whisper|dall-e|gpt-image|moderation|transcribe|audio|realtime|davinci|babbage|sora/iu;
const MAX_MODELS = 400;
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const text = (value) => (typeof value === 'string' ? value.trim() : '');

/**
 * @typedef {{ id: string, preset: string, name: string, baseUrl: string, apiKey: string, model: string, models: string[] }} CodexService
 * @typedef {{ id?: string, preset?: string, name?: string, baseUrl?: string, apiKey?: string, model?: string }} CodexServiceChange
 */

/** The models a service offers in the model menu: the one typed first, then those it listed. */
export function choicesOf(service) {
	return [...new Set([text(service.model), ...(Array.isArray(service.models) ? service.models : [])].filter(Boolean))];
}

export class CodexServices {
	/** @param {string} settingsFile the RetainNote's settings (.retainnote-settings.json) */
	constructor(settingsFile, { fetch: fetchImpl = globalThis.fetch } = {}) {
		this.settingsFile = settingsFile;
		this.fetch = fetchImpl;
	}

	/** @returns {Promise<{ last: string, services: CodexService[] }>} */
	async #saved() {
		const saved = (await readSettings(this.settingsFile)).panelModels?.codex;
		const services = (Array.isArray(saved?.services) ? saved.services : []).filter((entry) => isCodexService(entry?.id) && entry.id !== CODEX_OWN && typeof entry.baseUrl === 'string');
		const last = typeof saved?.last === 'string' && (saved.last === CODEX_OWN || services.some((entry) => entry.id === saved.last)) ? saved.last : CODEX_OWN;
		return { last, services };
	}

	async #write(change) {
		await updateSettings(this.settingsFile, (settings) => {
			const panel = settings.panelModels && typeof settings.panelModels === 'object' ? settings.panelModels : {};
			const codex = panel.codex && typeof panel.codex === 'object' ? panel.codex : {};
			return { ...settings, panelModels: { ...panel, codex: change(codex) } };
		});
	}

	/** The service a new conversation begins on: the one used last. */
	async last() {
		return (await this.#saved()).last;
	}

	/**
	 * What the page may see: the service used last, Codex's own setting, the presets, and each service as saved but
	 * its key (whether it has one instead) and the models the menu offers of it.
	 */
	async shown() {
		const { last, services } = await this.#saved();
		return {
			last,
			own: { id: CODEX_OWN, name: t('Codex 自己的设置') },
			presets: CODEX_PRESETS,
			services: services.map(({ apiKey, ...service }) => ({ ...service, models: Array.isArray(service.models) ? service.models : [], hasKey: Boolean(text(apiKey)), choices: choicesOf(service) })),
		};
	}

	/**
	 * A service as asked for (`id`: one saved, changed by what is given; a key left out or empty is the one saved), its
	 * address checked.
	 * @param {CodexServiceChange} change
	 * @returns {Promise<{ draft: CodexService, before: CodexService | null }>}
	 */
	async #draft(change) {
		if (!change || typeof change !== 'object') throw fail(t('要给出服务的设置'));
		for (const key of ['id', 'preset', 'name', 'baseUrl', 'apiKey', 'model']) {
			if (change[key] !== undefined && typeof change[key] !== 'string') throw fail(t('{key} 要是文字', { key }));
		}
		const { services } = await this.#saved();
		const before = change.id ? services.find((entry) => entry.id === change.id) ?? null : null;
		if (change.id && !before) throw fail(t('没有这个 Codex 服务'), 404);
		const preset = CODEX_PRESETS.find((entry) => entry.id === (change.preset ?? before?.preset)) ?? CODEX_PRESETS.at(-1);
		const baseUrl = (text(change.baseUrl) || before?.baseUrl || preset.baseUrl).replace(/\/+$/u, '');
		if (!baseUrl) throw fail(t('要填接口地址'));
		if (!ADDRESS.test(baseUrl)) throw fail(t('接口地址要以 http:// 或 https:// 开头'));
		let host = baseUrl;
		try {
			host = new URL(baseUrl).host;
		} catch {
			// As typed.
		}
		const draft = {
			id: before?.id ?? `codex-${randomBytes(4).toString('hex')}`,
			preset: preset.id,
			name: text(change.name) || before?.name || (preset.baseUrl ? preset.name : host),
			baseUrl,
			apiKey: text(change.apiKey) || before?.apiKey || '',
			model: change.model !== undefined ? text(change.model) : before?.model ?? '',
			models: before?.models ?? [],
		};
		return { draft, before };
	}

	/**
	 * Tries a service (one saved, or as typed and not saved yet) as Codex would talk to it: its models listed (`GET
	 * /models`), and a word asked of its Responses API (`POST /responses`, streamed, as Codex asks). Says plainly when the
	 * service has no Responses API, or does not stream it: Codex could not use it.
	 * @param {CodexServiceChange} change
	 */
	async check(change) {
		const { draft } = await this.#draft(change);
		return this.#verify(draft);
	}

	/** @param {CodexService} service */
	async #verify(service) {
		const { name, baseUrl, apiKey } = service;
		const auth = apiKey ? { authorization: `Bearer ${apiKey}` } : {};
		const reach = async (path, options) => {
			try {
				return await this.fetch(`${baseUrl}${path}`, { ...options, signal: AbortSignal.timeout(60_000) });
			} catch (error) {
				throw fail(t('连不上 {baseUrl}：{error}', { baseUrl, error: error instanceof Error ? error.message : String(error) }), 502);
			}
		};
		const saidBy = (body) => {
			try {
				const parsed = JSON.parse(body);
				const said = parsed?.error?.message ?? parsed?.message ?? parsed?.detail ?? parsed?.error;
				if (typeof said === 'string' && said) return said.slice(0, 300);
			} catch {
				// Not JSON: as it came.
			}
			return body.replace(/\s+/gu, ' ').trim().slice(0, 200);
		};
		const keyRefused = (status, body) => fail(t('{name} 不认这个 key（{status}）：{message}', { name, status, message: saidBy(body) }), 502);

		// Its models, if it lists them (not all do: then the one typed).
		const listing = await reach('/models', { headers: { ...auth, accept: 'application/json' } });
		const listed = await listing.text();
		if (listing.status === 401 || listing.status === 403) throw keyRefused(listing.status, listed);
		let models = [];
		if (listing.ok) {
			try {
				const parsed = JSON.parse(listed);
				const entries = Array.isArray(parsed?.data) ? parsed.data : Array.isArray(parsed?.models) ? parsed.models : Array.isArray(parsed) ? parsed : [];
				models = [...new Set(entries.map((entry) => (typeof entry === 'string' ? entry : entry?.id)).filter((id) => typeof id === 'string' && id && !NOT_CHAT.test(id)))].slice(0, MAX_MODELS);
			} catch {
				// Not a listing: none.
			}
		}
		const preset = CODEX_PRESETS.find((entry) => entry.id === service.preset);
		const model = text(service.model) || (preset?.model && (!models.length || models.includes(preset.model)) ? preset.model : '') || models[0] || '';
		if (!model) throw fail(t('{name} 没有列出模型：填一个模型名再检查', { name }));

		// A word, asked as Codex asks: streamed, nothing kept by the service.
		const asked = await reach('/responses', {
			method: 'POST',
			headers: { ...auth, 'content-type': 'application/json', accept: 'text/event-stream' },
			body: JSON.stringify({ model, input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: '只回答一个字：好' }] }], stream: true, store: false }), // i18n-ignore: for the AI
		});
		const body = await asked.text();
		const path = new URL(`${baseUrl}/responses`).pathname;
		const notSupported = () => fail(t('这家服务不支持 Responses 接口，Codex 用不了（POST {path} 回答 {status}）', { path, status: asked.status }), 502);
		if (asked.status === 401 || asked.status === 403) throw keyRefused(asked.status, body);
		if (!asked.ok) {
			const said = saidBy(body);
			// A model it has not (OpenAI says so with a 404 too), told apart from an address it has not.
			if (/model/iu.test(said) && !/page not found|no route|unknown (url|path|endpoint)|cannot post/iu.test(said)) throw fail(t('{name} 回答 {status}：{message}（模型 {model}）', { name, status: asked.status, message: said, model }), 502);
			if ([404, 405, 501].includes(asked.status) || /not (found|supported|implemented)|no route|unknown (url|path|endpoint)|cannot post/iu.test(said)) throw notSupported();
			throw fail(t('{name} 回答 {status}：{message}', { name, status: asked.status, message: said }), 502);
		}
		const type = asked.headers.get('content-type') ?? '';
		if (!type.includes('text/event-stream')) {
			let responseLike = false;
			try {
				const parsed = JSON.parse(body);
				responseLike = parsed?.object === 'response' || Array.isArray(parsed?.output);
			} catch {
				// Not JSON either.
			}
			if (responseLike) throw fail(t('这家服务的 Responses 接口不会一点一点地回答（stream），Codex 用不了'), 502);
			throw fail(t('这家服务不支持 Responses 接口，Codex 用不了（POST {path} 的回答不是 Responses 接口的格式）', { path }), 502);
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
				throw fail(t('{name} 回答出错：{message}（模型 {model}）', { name, message: String(said).slice(0, 300), model }), 502);
			}
			if (event.type.startsWith('response.')) seen = true;
			if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') answered += event.delta;
		}
		if (!seen) throw fail(t('这家服务不支持 Responses 接口，Codex 用不了（POST {path} 的回答不是 Responses 接口的格式）', { path }), 502);
		return { ok: true, model, answered: answered.trim(), models };
	}

	/**
	 * Saves a service (a new one without `id`), once it is tried (`check`) and Codex can use it, with the models it listed;
	 * a new conversation of Codex begins on it from now on. Not saved when it cannot: what is wrong said.
	 * @param {CodexServiceChange} change
	 */
	async save(change) {
		const { draft } = await this.#draft(change);
		const checked = await this.#verify(draft);
		const service = { ...draft, model: draft.model || checked.model, models: checked.models };
		await this.#write((codex) => {
			const services = Array.isArray(codex.services) ? codex.services : [];
			const at = services.findIndex((entry) => entry?.id === service.id);
			return { ...codex, last: service.id, services: at < 0 ? [...services, service] : services.map((entry, index) => (index === at ? service : entry)) };
		});
		return { ...(await this.shown()), saved: service.id, checked };
	}

	/** A service let go (its key with it); a new conversation then begins on Codex's own setting if it was the last used. */
	async remove(id) {
		const { services } = await this.#saved();
		if (!services.some((entry) => entry.id === id)) throw fail(t('没有这个 Codex 服务'), 404);
		await this.#write((codex) => ({
			...codex,
			last: codex.last === id ? CODEX_OWN : codex.last,
			services: (Array.isArray(codex.services) ? codex.services : []).filter((entry) => entry?.id !== id),
		}));
		return this.shown();
	}

	/** The service a new conversation of Codex begins on (one chosen in a conversation, or in 设置). */
	async use(id) {
		const { services } = await this.#saved();
		if (id !== CODEX_OWN && !services.some((entry) => entry.id === id)) throw fail(t('没有这个 Codex 服务'), 404);
		await this.#write((codex) => ({ ...codex, last: id }));
		return this.shown();
	}

	/** Whether `id` can be chosen: Codex's own setting, or a service saved. */
	async usable(id) {
		return id === CODEX_OWN || (await this.#saved()).services.some((entry) => entry.id === id);
	}

	/**
	 * What Codex is started with for a conversation on the service `id` (one not Codex's — none yet, another AI's — the one
	 * used last), with the model `wanted` if the service has it (else the one typed for it, or the first it listed): the
	 * environment (none for Codex's own setting) and the service the conversation runs on, with the models it offers.
	 * @param {string | null | undefined} id
	 * @param {string | null | undefined} [wanted]
	 * @returns {Promise<{ env: Record<string, string>, models: { id: string, name: string, choices: Array<{ value: string, name: string }> } | null }>}
	 */
	async start(id, wanted) {
		const { last, services } = await this.#saved();
		const asked = isCodexService(id) ? id : last;
		if (asked === CODEX_OWN) return { env: {}, models: null };
		const service = services.find((entry) => entry.id === asked);
		if (!service) throw fail(t('这个对话用的 Codex 服务已经删掉了：在模型菜单里换一个'), 409);
		const choices = choicesOf(service);
		const model = typeof wanted === 'string' && choices.includes(wanted) ? wanted : choices[0];
		if (!model) throw fail(t('Codex 的服务「{name}」还没有模型：在「设置 › AI › Codex」里给它填一个', { name: service.name }), 409);
		const apiKey = text(service.apiKey);
		const provider = { name: service.name, base_url: service.baseUrl, wire_api: 'responses', ...(apiKey ? { env_key: CODEX_KEY_ENV } : {}) };
		return {
			env: {
				CODEX_CONFIG: JSON.stringify({ model, model_providers: { [CODEX_PROVIDER]: provider } }),
				MODEL_PROVIDER: CODEX_PROVIDER,
				...(apiKey ? { [CODEX_KEY_ENV]: apiKey } : {}),
			},
			models: { id: service.id, name: service.name, choices: choices.map((value) => ({ value, name: value })) },
		};
	}
}
