import { t } from '@blog/i18n/index.mjs';
import presets from './model-presets.json' with { type: 'json' };
import { anthropicAt } from './service-probe.mjs';
import { choicesOf, findService, presetOf, servicesIn } from './ai-services.mjs';
import { AGENT_PRESETS } from './agent-settings.mjs';
import { onThisMachine } from '../on-this-machine.mjs';

/**
 * The cheap model the RetainNote asks for its own small jobs, the author's AIs aside: 记住这条？ (memory-suggest.mjs), 要点
 * (chat-digest.mjs), 对话整理 (chat-filing.mjs), 整理记忆 (memory-dream.mjs), 每天简报 (daily-brief.mjs), 论文推荐
 * (interest-finder.mjs), the scheduled runs (scheduled-run.mjs), the AI panel's welcome's suggestions
 * (welcome-suggestions.mjs), a database's AI 列 (articles/ai-columns.mjs).
 *
 * Which one is the author's choice (`cheapModel` of the RetainNote's settings, 设置 › 自动帮你做 › 便宜的模型):
 * - `auto` (the default): DeepSeek's fast one, with the key of a DeepSeek service of 设置 › AI › 服务 (cheapModel); none, none.
 * - `service`: a service of 设置 › AI › 服务 (or 识别图片's), a model of it: asked by Anthropic's API (/v1/messages) or
 *   OpenAI's (/chat/completions), as the service speaks.
 * - `agent`: one of the AI panel's AIs (DeepSeek Harness on the author's account, OpenCode's free models, pi, …),
 *   asked once in a session begun for it that only reads, never listed nor kept (InlineAi.once, given by the server:
 *   useCheapAgent), closed after.
 * How it is asked, whichever: askCheap; whether there is one and what it is: cheapReady.
 *
 * 识别图片 is not of it: the model for pictures is the one the author set for it (ai-vision.mjs).
 */

/** @typedef {{ name: string, baseUrl: string, apiKey: string, keyStyle: string, model: string, api?: 'anthropic' | 'openai' }} CheapModel */

/**
 * @typedef {{ use: 'auto' } | { use: 'service', service: string, model: string } | { use: 'agent', agent: string, model: string, modelName: string }} CheapChoice
 * what the author chose (settings.cheapModel)
 */

/**
 * @typedef {object} CheapReady whether there is a cheap model, and which
 * @property {boolean} ready
 * @property {'auto' | 'service' | 'agent'} use what the author chose
 * @property {'api' | 'agent' | null} via asked of a service's API, or of an AI of the panel
 * @property {string} name the service's or the AI's (DeepSeek, OpenCode…)
 * @property {string} model the model's ('': the AI's own)
 * @property {string} label as 设置 shows it: `name · model`
 * @property {null | 'no-key' | 'not-local' | 'no-model' | 'no-agent' | 'agent-off'} why why there is none
 * @property {CheapModel | { agent: string, model: string } | null} target what is asked
 */

/**
 * An AI of the panel asked once, as the server asks it (InlineAi.once): its words.
 * @typedef {(agentId: string, asked: { prompt: string, model: string, timeout: number }) => Promise<string>} AgentAsker
 */

/** How long an AI of the panel may take to start, besides the time given to answer. */
const AGENT_START = 60_000;
/** What an AI of the panel is told besides. */
const AGENT_TAIL = '这是一次性的小活：不要用任何工具，不要读写文件，不要运行命令，直接在回答里给出结果。'; // i18n-ignore: for the AI
/** What a model is told when JSON is wanted. */
const JSON_ONLY = '只回 JSON：不要解释，不要代码围栏，JSON 前后不要有别的字。'; // i18n-ignore: for the AI
/** Names of the panel's AIs where the panel's own would not say which is meant. */
const AGENT_NAMES = { 'deepseek-harness': 'DeepSeek Harness', claude: 'Claude Code' };

const text = (value) => (typeof value === 'string' ? value.trim() : '');

/** @type {AgentAsker | null} */
let agentAsker = null;

/**
 * How an AI of the panel is asked (the server's: routes/cheap-model.mjs gives InlineAi.once); null: none can be (unit
 * tests, a server without the AI panel). Returns the function that takes it back.
 * @param {AgentAsker | null} asker
 */
export function useCheapAgent(asker) {
	agentAsker = asker;
	return () => {
		if (agentAsker === asker) agentAsker = null;
	};
}

/**
 * The cheap model of the services the author has a key for: DeepSeek's fast one (its `fast` if one was said for the
 * service, else the one the kind suggests), by Anthropic's API (as Claude Code asks it), with the key of the first
 * DeepSeek service of 设置 › AI › 服务. None: null. What `auto` asks.
 * @param {Record<string, any>} settings the RetainNote's settings
 * @returns {CheapModel | null}
 */
export function cheapModel(settings) {
	const preset = presetOf('deepseek');
	const service = servicesIn(settings ?? {}).services.find((entry) => entry.preset === 'deepseek' && entry.apiKey);
	if (!service) return null;
	const model = service.fast || preset.cheap;
	// Never Kimi (dear), whatever was typed for the fast model.
	if (!model || /kimi/iu.test(model)) return null;
	return { name: preset.name, baseUrl: anthropicAt(service) || preset.anthropic, apiKey: service.apiKey, keyStyle: service.keyStyle, model };
}

/**
 * The services a cheap model can be asked of: those of 设置 › AI › 服务 that speak Chat Completions or Anthropic's API
 * (asked by the one, else the other), and 识别图片's (its own kind, a key saved). Each: its id (`vision` for 识别图片's),
 * its name, how it is asked, the models it suggests (the first taken when none is chosen); `legacy`, what it was named
 * before (a choice made then still finds it).
 * @param {Record<string, any>} settings
 * @returns {Array<{ id: string, name: string, api: 'anthropic' | 'openai', baseUrl: string, keyStyle: string, apiKey: string, models: string[], legacy?: string[] }>}
 */
export function cheapServices(settings) {
	const unique = (models) => [...new Set(models.map(text).filter(Boolean))];
	const found = [];
	for (const service of servicesIn(settings ?? {}).services) {
		const preset = presetOf(service.preset);
		const models = unique([service.fast, preset.cheap, preset.fast, ...choicesOf(service), preset.model]);
		if (service.protocols.chat) found.push({ id: service.id, name: service.name, api: 'openai', baseUrl: service.baseUrl, keyStyle: 'bearer', apiKey: service.apiKey, models, legacy: service.legacy });
		else if (service.protocols.anthropic && anthropicAt(service)) found.push({ id: service.id, name: service.name, api: 'anthropic', baseUrl: anthropicAt(service), keyStyle: service.keyStyle, apiKey: service.apiKey, models, legacy: service.legacy });
	}
	const vision = settings?.ai && typeof settings.ai === 'object' ? settings.ai : {};
	const visionKey = text(vision.apiKey);
	if (visionKey && vision.provider === 'openai' && text(vision.baseUrl)) {
		found.push({ id: 'vision', name: t('识别图片用的服务'), api: 'openai', baseUrl: text(vision.baseUrl), keyStyle: 'bearer', apiKey: visionKey, models: unique([vision.model]) });
	} else if (visionKey && vision.provider !== 'openai') {
		found.push({ id: 'vision', name: t('识别图片用的服务'), api: 'anthropic', baseUrl: text(vision.baseUrl) || 'https://api.anthropic.com', keyStyle: 'x-api-key', apiKey: visionKey, models: unique([presets.checkModel, vision.model]) });
	}
	return found;
}

/**
 * What the author chose (settings.cheapModel), as it is meant: what is not one of the three, `auto`.
 * @param {Record<string, any>} settings
 * @returns {CheapChoice}
 */
export function cheapChoice(settings) {
	const saved = settings?.cheapModel && typeof settings.cheapModel === 'object' ? settings.cheapModel : {};
	if (saved.use === 'service' && text(saved.service)) return { use: 'service', service: text(saved.service), model: text(saved.model) };
	if (saved.use === 'agent' && text(saved.agent)) return { use: 'agent', agent: text(saved.agent), model: text(saved.model), modelName: text(saved.modelName) };
	return { use: 'auto' };
}

/** An AI of the panel by its name (one the author connected, by the name it was connected with). */
export function cheapAgentName(settings, agentId) {
	const added = Array.isArray(settings?.agents?.list) ? settings.agents.list : [];
	return AGENT_NAMES[agentId] ?? AGENT_PRESETS.find((agent) => agent.id === agentId)?.name ?? (text(added.find((agent) => agent?.id === agentId)?.name) || agentId);
}

/**
 * Whether there is a cheap model as the author chose, and which: for 设置 (`label`: 「DeepSeek Harness · deepseek-v4」)
 * and for those that ask it (none: they skip). `localOnly` (the browser tests' server): a service only at an address of
 * this machine (a stand-in's), never a real one; the panel's AIs there are its stand-ins.
 * @param {Record<string, any>} settings
 * @param {{ localOnly?: boolean }} [options]
 * @returns {CheapReady}
 */
export function cheapReady(settings, { localOnly = false } = {}) {
	const choice = cheapChoice(settings);
	/** @returns {CheapReady} */
	const none = (why, name = '', model = '') => ({ ready: false, use: choice.use, via: null, name, model, label: [name, model].filter(Boolean).join(' · '), why, target: null });
	/** @returns {CheapReady} */
	const api = (model) => {
		if (localOnly && !onThisMachine(model.baseUrl)) return none('not-local', model.name, model.model);
		return { ready: true, use: choice.use, via: 'api', name: model.name, model: model.model, label: `${model.name} · ${model.model}`, why: null, target: model };
	};
	if (choice.use === 'service') {
		const service = findService(cheapServices(settings).map((entry) => ({ legacy: [], ...entry })), choice.service);
		if (!service) return none('no-key');
		const model = choice.model || service.models[0] || '';
		if (!model) return none('no-model', service.name);
		return api({ name: service.name, baseUrl: service.baseUrl, apiKey: service.apiKey, keyStyle: service.keyStyle, model, api: service.api });
	}
	if (choice.use === 'agent') {
		const name = cheapAgentName(settings, choice.agent);
		const shownModel = choice.modelName || choice.model;
		if (!agentAsker) return none('no-agent', name, shownModel);
		// Turned off in the panel since (pi is always there).
		const on = settings?.agents?.on;
		if (choice.agent !== 'pi' && Array.isArray(on) && !on.includes(choice.agent)) return none('agent-off', name, shownModel);
		return { ready: true, use: 'agent', via: 'agent', name, model: shownModel, label: [name, shownModel].filter(Boolean).join(' · '), why: null, target: { agent: choice.agent, model: choice.model } };
	}
	const model = cheapModel(settings);
	return model ? api(model) : none('no-key');
}

/**
 * The cheap model as the settings pages of the jobs show it (对话整理, 记忆, 简报…): `{ service, model }` (an AI of the
 * panel on its own model: 默认模型); none: null.
 * @param {CheapReady | null | undefined} ready
 */
export function cheapShown(ready) {
	return ready?.ready ? { service: ready.name, model: ready.model || t('默认模型') } : null;
}

/** What a job asked for by hand says when there is no cheap model (`then`: what it would have done, 「才能整理要点」). */
export function noCheapSaid(then = '') {
	return then
		? t('还没有便宜的模型：在「设置 › 自动帮你做 › 便宜的模型」里选一个，{then}', { then })
		: t('还没有便宜的模型：在「设置 › 自动帮你做 › 便宜的模型」里选一个');
}

/** Why there is no cheap model, as the settings pages of the jobs say it: `not-local` (the browser tests'), else `no-key`. */
export const cheapWhy = (ready) => (ready.ready ? null : ready.why === 'not-local' ? 'not-local' : 'no-key');

/**
 * The cheap model the author chose (cheapReady), asked once: `system`, then `content`. Resolves with its words (its
 * thinking left out); `json`: told to answer JSON only, and the JSON in what it said, parsed (none: rejects). None to
 * ask: rejects (statusCode 409, `why` as cheapReady's); a service that refuses: rejects saying the service and its
 * status; no answer within `timeout` (an AI of the panel: besides the time it takes to start): rejects. `maxTokens`: a
 * service's most (an AI of the panel has its own). `signal`: given up when it aborts (a service's request stopped; an
 * AI of the panel's answer not waited for). `localOnly`: as cheapReady's; `fetch`: for tests.
 * @param {Record<string, any>} settings the RetainNote's settings
 * @param {{ system: string, content: string, maxTokens?: number, timeout?: number, json?: boolean, localOnly?: boolean, signal?: AbortSignal, fetch?: typeof fetch }} asked
 * @returns {Promise<any>} its words (a string), or with `json` what the JSON in them is
 */
export async function askCheap(settings, { system, content, maxTokens = 1024, timeout = 60_000, json = false, localOnly = false, signal, fetch: fetchImpl = globalThis.fetch }) {
	const ready = cheapReady(settings, { localOnly });
	if (!ready.ready || !ready.target) throw Object.assign(new Error(t('还没有便宜的模型：在「设置 › 自动帮你做」里选一个')), { statusCode: 409, why: ready.why });
	const told = json ? `${system}\n\n${JSON_ONLY}` : system;
	let answer;
	if (ready.via === 'agent') {
		const { agent, model } = /** @type {{ agent: string, model: string }} */ (ready.target);
		const asker = /** @type {AgentAsker} */ (agentAsker);
		answer = await withDeadline(asker(agent, { prompt: `${told}\n\n${content}\n\n${AGENT_TAIL}`, model, timeout }), timeout + AGENT_START, ready.name, signal);
	} else {
		answer = await askModel(/** @type {CheapModel} */ (ready.target), { system: told, content, maxTokens, timeout, signal, fetch: fetchImpl });
	}
	if (!json) return answer;
	const parsed = jsonOf(answer);
	if (parsed === undefined) throw Object.assign(new Error(t('{name} 的回答里没有 JSON', { name: ready.name })), { statusCode: 502 });
	return parsed;
}

/** `promise`, or a rejection once `ms` have gone by (or `signal` aborts: its reason). */
function withDeadline(promise, ms, name, signal) {
	let timer;
	let stop = () => {};
	const late = new Promise((_, reject) => {
		timer = setTimeout(() => reject(Object.assign(new Error(t('{name} 太久没有回答', { name })), { statusCode: 504 })), ms);
		timer.unref?.();
		if (!signal) return;
		const abort = () => reject(signal.reason);
		if (signal.aborted) abort();
		signal.addEventListener('abort', abort, { once: true });
		stop = () => signal.removeEventListener('abort', abort);
	});
	return Promise.race([promise, late]).finally(() => {
		clearTimeout(timer);
		stop();
	});
}

/**
 * The JSON in what a model said: all of it, or in a fence (```json), or the first object or list in it that parses.
 * None: undefined.
 * @param {string} said
 */
export function jsonOf(said) {
	const whole = String(said ?? '').trim();
	const tries = [whole];
	const fenced = /```(?:json|JSON)?[ \t]*\n?([\s\S]*?)```/u.exec(whole);
	if (fenced) tries.push(fenced[1].trim());
	for (const each of tries) {
		try {
			return JSON.parse(each);
		} catch {
			// Not all of it: looked into below.
		}
	}
	for (let at = 0; at < whole.length; at += 1) {
		if (whole[at] !== '{' && whole[at] !== '[') continue;
		const end = closingOf(whole, at);
		if (end < 0) continue;
		try {
			return JSON.parse(whole.slice(at, end + 1));
		} catch {
			// Not JSON after all: the next one.
		}
	}
	return undefined;
}

/** Where the object or list opened at `from` closes (strings in it heeded); not closed: -1. */
function closingOf(said, from) {
	let depth = 0;
	let quoted = false;
	for (let at = from; at < said.length; at += 1) {
		const char = said[at];
		if (quoted) {
			if (char === '\\') at += 1;
			else if (char === '"') quoted = false;
		} else if (char === '"') quoted = true;
		else if (char === '{' || char === '[') depth += 1;
		else if (char === '}' || char === ']') {
			depth -= 1;
			if (depth === 0) return at;
		}
	}
	return -1;
}

/**
 * `model` asked once: `system`, then `content` said by the user; its words (its text; its thinking left out). By
 * Anthropic's API (/v1/messages, DeepSeek's is that too), or OpenAI's (`api: 'openai'`: /chat/completions under the
 * address given, as 识别图片 asks it). Refused: an error saying the service and status.
 * @param {CheapModel} model
 * @param {{ system: string, content: string, maxTokens: number, timeout: number, fetch?: typeof fetch }} asked
 */
export async function askModel(model, { system, content, maxTokens, timeout, signal, fetch: fetchImpl = globalThis.fetch }) {
	const base = model.baseUrl.replace(/\/+$/u, '');
	if (model.api === 'openai') {
		// OpenAI's own takes max_completion_tokens (and its reasoning models no temperature); the others (DeepSeek, 通义,
		// OpenRouter, Gemini's…) max_tokens.
		const official = /(^|\.)openai\.com$/u.test(hostOf(base));
		const messages = [...(system ? [{ role: 'system', content: system }] : []), { role: 'user', content }];
		const limits = official ? { max_completion_tokens: maxTokens } : { max_tokens: maxTokens, temperature: 0 };
		const body = await request(model, fetchImpl, `${base}/chat/completions`, { 'content-type': 'application/json', authorization: `Bearer ${model.apiKey}` }, { model: model.model, messages, ...limits }, timeout, signal);
		const said = body.choices?.[0]?.message?.content;
		if (Array.isArray(said)) return said.map((part) => (part?.type === 'text' ? part.text : '')).join('');
		return typeof said === 'string' ? said : '';
	}
	const headers = { 'content-type': 'application/json', 'anthropic-version': '2023-06-01', ...(model.keyStyle === 'bearer' ? { authorization: `Bearer ${model.apiKey}` } : { 'x-api-key': model.apiKey }) };
	const body = await request(model, fetchImpl, `${base}/v1/messages`, headers, { model: model.model, max_tokens: maxTokens, temperature: 0, system, messages: [{ role: 'user', content }] }, timeout, signal);
	return (body.content ?? []).map((block) => (block?.type === 'text' ? block.text : '')).join('');
}

const hostOf = (address) => {
	try {
		return new URL(address).hostname;
	} catch {
		return '';
	}
};

/** One request of a model's API: its answer, parsed. Refused: an error saying the service and status. Stopped by `signal` too. */
async function request(model, fetchImpl, url, headers, body, timeout, signal) {
	const late = AbortSignal.timeout(timeout);
	const response = await fetchImpl(url, { method: 'POST', headers, body: JSON.stringify(body), signal: signal ? AbortSignal.any([late, signal]) : late });
	const said = await response.text();
	if (!response.ok) throw new Error(`${model.name} ${response.status}: ${said.slice(0, 200)}`);
	return JSON.parse(said);
}
