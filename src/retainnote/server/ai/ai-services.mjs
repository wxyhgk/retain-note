import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { chmod, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';
import presets from './model-presets.json' with { type: 'json' };
import { fail, probeService, PROTOCOLS, trimmed, anthropicAt, chatModelEndpoints, listModels, listProtocolModels, serviceAddress, testProtocol } from './service-probe.mjs';
import { t } from '@blog/i18n/index.mjs';
import { CodexServiceCatalog } from './codex-service-catalog.mjs';
import { matchesPresetEndpoint } from './model-metadata.mjs';

/**
 * The services the AI panel's AIs talk to besides their own setting: added on an AI's own page of 设置 › AI (Claude Code's,
 * Codex's, pi's, OpenCode's: 「加一个」), kept in one list underneath — its name, its address, its key, the APIs it speaks
 * (found by asking it: service-probe.mjs), its models (listed by it, a few typed by hand where it lists none, some hidden
 * from the menu), the AIs it was added for (`kinds`; none said, by one saved before 2026-12-03: every AI that can) — one
 * key given to a second AI is the same service (「用已存的 key」), taken from one AI it stays with the others, the key
 * going once no AI has it. Each AI talks to it by the API it speaks, several at once:
 *
 * - Claude Code by Anthropic's Messages API (its ANTHROPIC_* environment);
 * - Codex by OpenAI's Responses API (a model provider of RetainNote's own in CODEX_CONFIG, the key in an environment
 *   variable of its own);
 * - pi by any of the three (a provider registered in pi's model runtime: pi-agent.mjs, pi-services.mjs);
 * - OpenCode by Chat Completions or Anthropic's API (a provider in OPENCODE_CONFIG_CONTENT).
 * DeepSeek Harness has its account only. Each AI also has its own setting (`OWN`): the Claude account, Codex's own
 * login or ~/.codex, pi's ~/.pi, OpenCode's free models.
 *
 * Each conversation keeps the service it runs on (its record's `serviceId`, and the model, `serviceModel`), so two run
 * on two services at once; a new one begins on the one its AI used last (`last`). A service deleted is said so by the
 * conversations on it, not swapped for another.
 *
 * Kept as `aiServices` in the RetainNote's settings (out of git, readable by the author alone):
 * `{ services: [{ id, preset, name, baseUrl, anthropicUrl, apiKey, keyStyle, protocols, protocolsBy, models, extraModels,
 * hidden, model, fast, checked, legacy, kinds? }], last: { claude, codex, pi, opencode } }`. The page sees whether a key is there,
 * never the key. Settings of before (Claude Code's one service, pi's keys, Codex's services: `panelModels`) are read
 * once, turned into this (the same address and key once), and written so.
 */

/** The kinds of service offered (model-presets.json). */
export const SERVICE_PRESETS = Object.freeze(presets.services);
export { PROTOCOLS };
/** What each AI speaks to a service with, in the order it would rather. */
export const SPEAKS = Object.freeze({ claude: ['anthropic'], codex: ['responses'], pi: ['chat', 'anthropic', 'responses'], opencode: ['chat', 'anthropic'] });
/** The AIs that take a service, by their kind. */
export const KINDS = Object.freeze(Object.keys(SPEAKS));
/** Each AI's own setting, by the id a conversation on it has. */
export const OWN = Object.freeze({ claude: 'claude-account', codex: 'codex-own', pi: 'pi-own', opencode: 'opencode-own' });
/** The model provider Codex is given (its id in Codex's config), and the variable its key is read from. */
export const CODEX_PROVIDER = 'retainnote';
export const CODEX_KEY_ENV = 'RETAINNOTE_CODEX_API_KEY';
/** OpenCode's: its provider's id, the variable its key is read from (`{env:…}` in its config). */
export const OPENCODE_PROVIDER = 'retainnote';
export const OPENCODE_KEY_ENV = 'RETAINNOTE_OPENCODE_API_KEY';
/** pi's: the service a conversation begins on and its model (`service/model`), read by pi-agent.mjs. */
export const PI_SERVICE_ENV = 'RETAINNOTE_PI_SERVICE';
export const PI_MODEL_ENV = 'RETAINNOTE_PI_MODEL';

const text = (value) => (typeof value === 'string' ? value.trim() : '');
const strings = (value) => [...new Set((Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[\n,，]/u) : []).map(text).filter(Boolean))];
const object = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
export const presetOf = (id) => SERVICE_PRESETS.find((entry) => entry.id === id) ?? SERVICE_PRESETS.find((entry) => entry.id === 'custom');
const catalogDefault = (service) => service.preset === 'openai' ? 'builtin' : 'provider';
const catalogSource = (service) => service.codexCatalogSource ?? catalogDefault(service);
const catalogError = () => ({ code: 'catalog_rejected', why: t('Codex 无法读取这个模型目录，请刷新后重试') });

function catalogChoice(value) {
	if (value === undefined) return {};
	if (value !== 'builtin' && value !== 'provider') throw fail(t('请选择 Codex 内置或供应商模型目录'));
	return { codexCatalogSource: value };
}

function requireProtocol(protocol) {
	if (!PROTOCOLS.includes(protocol)) throw fail(t('请选择 Chat Completions、Responses 或 Anthropic Messages'));
	return protocol;
}

function changedDuringRequest() {
	return Object.assign(fail(t('服务在请求期间已修改，请刷新后重试'), 409), { code: 'service-changed' });
}

function modelLimitsOf(value) {
	return Object.fromEntries(Object.entries(object(value)).flatMap(([id, limits]) => {
		const fields = ['contextWindow', 'maxOutputTokens'].filter((key) => Number.isSafeInteger(limits?.[key]) && limits[key] > 0 && limits[key] <= 100_000_000);
		return fields.length ? [[id, Object.fromEntries(fields.map((key) => [key, limits[key]]))]] : [];
	}));
}

/** Each AI's own setting, as the page names it. */
export function ownNames() {
	return { claude: t('Claude 账号'), codex: t('Codex 自己的设置'), pi: t('pi 自己的设置（~/.pi）'), opencode: t('OpenCode 免费模型') };
}

/**
 * @typedef {'chat' | 'responses' | 'anthropic'} Protocol
 * @typedef {'claude' | 'codex' | 'pi' | 'opencode'} Kind
 * @typedef {{ id: string, preset: string, name: string, baseUrl: string, anthropicUrl: string, apiKey: string, keyStyle: 'bearer' | 'x-api-key', protocols: Record<Protocol, boolean>, protocolsBy: 'check' | 'author' | 'known', models: string[], extraModels: string[], hidden: string[], model: string, fast: string, checked: string | null, legacy: string[], kinds?: Kind[] }} Service
 * @typedef {{ service: string, model?: string }} Last
 */

/** A service as kept, whatever was there (one written by hand, by an older RetainNote). */
function serviceOf(raw) {
	const entry = object(raw);
	const preset = presetOf(text(entry.preset));
	const protocols = object(entry.protocols);
	return {
		id: text(entry.id),
		preset: preset.id,
		name: text(entry.name) || preset.name,
		baseUrl: trimmed(entry.baseUrl),
		anthropicUrl: trimmed(entry.anthropicUrl),
		apiKey: text(entry.apiKey),
		keyStyle: entry.keyStyle === 'x-api-key' ? 'x-api-key' : 'bearer',
		protocols: Object.fromEntries(PROTOCOLS.map((name) => [name, protocols[name] === true])),
		protocolsBy: ['check', 'author'].includes(entry.protocolsBy) ? entry.protocolsBy : 'known',
		models: strings(entry.models),
		extraModels: strings(entry.extraModels),
		hidden: strings(entry.hidden),
		model: text(entry.model),
		fast: text(entry.fast),
		checked: typeof entry.checked === 'string' ? entry.checked : null,
		legacy: strings(entry.legacy),
		...(entry.modelLimits ? { modelLimits: modelLimitsOf(entry.modelLimits) } : {}),
		...(['builtin', 'provider'].includes(entry.codexCatalogSource) ? { codexCatalogSource: entry.codexCatalogSource } : {}),
		...(entry.codexPublished && typeof entry.codexPublished === 'object' ? { codexPublished: entry.codexPublished } : {}),
		...(entry.codexCatalogError && typeof entry.codexCatalogError === 'object' ? { codexCatalogError: entry.codexCatalogError } : {}),
		...(Array.isArray(entry.kinds) ? { kinds: KINDS.filter((kind) => entry.kinds.includes(kind)) } : {}),
	};
}

/** An address's host (as typed, when it is not one). */
const hostOf = (address) => {
	try {
		return new URL(address).host;
	} catch {
		return address;
	}
};

/** Whether two are the same service: the same key at the same address. */
const sameService = (one, other) => one.apiKey === other.apiKey && ((one.baseUrl && one.baseUrl === other.baseUrl) || (one.anthropicUrl && one.anthropicUrl === other.anthropicUrl));

// What the settings of before named their services, as the kinds offered now.
const CLAUDE_BEFORE = { anthropic: 'anthropic', deepseek: 'deepseek', kimi: 'moonshot', glm: 'zhipu', qwen: 'qwen', minimax: 'minimax', custom: 'custom' };
const CLAUDE_KEY_STYLE = { anthropic: 'x-api-key', deepseek: 'x-api-key' };
const PI_BEFORE = { deepseek: 'deepseek', 'moonshotai-cn': 'moonshot', 'kimi-coding': 'kimi-coding', 'zai-coding-cn': 'zhipu-coding', 'minimax-cn': 'minimax', 'qwen-token-plan-cn': 'qwen-token-plan', 'xiaomi-token-plan-cn': 'mimo-token-plan', openrouter: 'openrouter', openai: 'openai', google: 'gemini', anthropic: 'anthropic', xai: 'xai' };
const CODEX_BEFORE = { openai: 'openai', openrouter: 'openrouter', custom: 'custom' };

/** Whether the settings still have those of before (`panelModels`) and none of now. */
const before = (settings) => !settings.aiServices && hasOld(settings);
/** Whether the settings still have those of before at all (beside those of now: a migration cut off, never done twice). */
const hasOld = (settings) => Boolean(settings.panelModels && typeof settings.panelModels === 'object');

/**
 * Where the settings are kept as they were before their services were taken in (`panelModels`, with its keys): beside
 * them, named as settings are (out of git: `.*-settings.json`; kept from the AIs' commands as the settings are).
 */
export const backupFileOf = (settingsFile) => join(dirname(settingsFile), '.retainnote-before-services-settings.json');

/**
 * The settings file copied as it is, once, before it is first written as now: readable by the author alone, as it is;
 * never written over (a later run, the settings changed since, leaves the first copy). Not made: the migration is not
 * done (a key could be lost).
 */
export async function backUpBefore(settingsFile) {
	const backup = backupFileOf(settingsFile);
	const [text, { mode }] = await Promise.all([readFile(settingsFile, 'utf8'), stat(settingsFile)]);
	try {
		await writeFile(backup, text, { mode: 0o600, flag: 'wx' });
	} catch (error) {
		if (error?.code === 'EEXIST') return backup;
		throw error;
	}
	// The umask aside: as the settings file's own.
	await chmod(backup, mode & 0o777);
	return backup;
}

/**
 * The services of the settings of before (Claude Code's, pi's, Codex's), as one list: the same address and key once,
 * named by what they were (`legacy`: `claude:<id>`, `pi:<id>`, Codex's ids kept as they were, its conversations name
 * them); which each AI used, its `last`.
 * @returns {{ services: Service[], last: Partial<Record<Kind, Last>> }}
 */
function fromBefore(settings) {
	const panel = object(settings.panelModels);
	/** @type {Service[]} */
	const services = [];
	/** @type {Partial<Record<Kind, Last>>} */
	const last = {};
	const taken = new Set();
	const idFor = (preset) => {
		let id = `svc-${preset}`;
		for (let at = 2; taken.has(id); at += 1) id = `svc-${preset}-${at}`;
		return id;
	};
	const add = (raw) => {
		const service = serviceOf(raw);
		const same = services.find((entry) => sameService(entry, service));
		if (same) {
			same.legacy = [...new Set([...same.legacy, ...service.legacy])];
			for (const name of PROTOCOLS) same.protocols[name] ||= service.protocols[name];
			same.models = [...new Set([...same.models, ...service.models])];
			same.anthropicUrl ||= service.anthropicUrl;
			same.model ||= service.model;
			same.fast ||= service.fast;
			if (service.legacy.some((name) => name.startsWith('claude:'))) same.keyStyle = service.keyStyle;
			return same;
		}
		service.id ||= idFor(service.preset);
		taken.add(service.id);
		services.push(service);
		return service;
	};
	const known = (preset) => Object.fromEntries(PROTOCOLS.map((name) => [name, preset.protocols.includes(name)]));
	// Codex's first: their ids are named by its conversations.
	const codex = object(panel.codex);
	for (const raw of Array.isArray(codex.services) ? codex.services : []) {
		const entry = object(raw);
		if (!text(entry.id).startsWith('codex-') || !text(entry.baseUrl)) continue;
		const preset = presetOf(CODEX_BEFORE[entry.preset] ?? 'custom');
		add({ id: text(entry.id), preset: preset.id, name: entry.name, baseUrl: entry.baseUrl, anthropicUrl: preset.id === 'custom' ? '' : preset.anthropic, apiKey: entry.apiKey, keyStyle: preset.keyStyle, protocols: { ...known(preset), responses: true }, models: entry.models, model: entry.model });
	}
	if (text(codex.last) === OWN.codex) last.codex = { service: OWN.codex };
	else if (services.some((entry) => entry.id === text(codex.last))) last.codex = { service: text(codex.last) };
	// Claude Code's: the one chosen, and any other a key was saved for.
	for (const [id, raw] of Object.entries(object(panel.services))) {
		const own = object(raw);
		if (id === OWN.claude || !text(own.apiKey) || !CLAUDE_BEFORE[id]) continue;
		const preset = presetOf(CLAUDE_BEFORE[id]);
		const anthropicUrl = trimmed(own.baseUrl) || preset.anthropic;
		const service = add({ preset: preset.id, name: preset.id === 'custom' ? hostOf(anthropicUrl) : preset.name, baseUrl: preset.id === 'custom' ? anthropicUrl : preset.openai, anthropicUrl, apiKey: own.apiKey, keyStyle: CLAUDE_KEY_STYLE[id] ?? 'bearer', protocols: { ...(preset.id === 'custom' ? {} : known(preset)), anthropic: true }, model: text(own.main), fast: text(own.fast), legacy: [`claude:${id}`] });
		if (panel.provider === id) last.claude = { service: service.id };
	}
	if (panel.provider === OWN.claude) last.claude = { service: OWN.claude };
	// pi's keys, each of a service of pi's catalog.
	const pi = object(panel.pi);
	for (const [id, key] of Object.entries(object(pi.keys))) {
		if (!text(key) || !PI_BEFORE[id]) continue;
		const preset = presetOf(PI_BEFORE[id]);
		const service = add({ preset: preset.id, name: preset.name, baseUrl: preset.openai, anthropicUrl: preset.anthropic, apiKey: key, keyStyle: preset.keyStyle, protocols: known(preset), legacy: [`pi:${id}`] });
		if (pi.provider === id) last.pi = { service: service.id };
	}
	if (pi.provider === OWN.pi) last.pi = { service: OWN.pi };
	return { services, last };
}

/** A choice of `last` as kept: a service and a model, or the AI's own setting. */
function lastOf(raw) {
	const entry = object(raw);
	const service = text(entry.service);
	return service ? { service, ...(text(entry.model) ? { model: text(entry.model) } : {}) } : null;
}

/**
 * The services as the settings have them (those of before taken in, not written).
 * @returns {{ services: Service[], last: Partial<Record<Kind, Last>> }}
 */
export function servicesIn(settings) {
	if (before(settings ?? {})) return fromBefore(settings);
	const kept = object(settings?.aiServices);
	const services = (Array.isArray(kept.services) ? kept.services : []).map(serviceOf).filter((entry) => entry.id && entry.baseUrl);
	const last = Object.fromEntries(KINDS.map((kind) => [kind, lastOf(object(kept.last)[kind])]).filter(([, value]) => value));
	return { services, last };
}

/**
 * The settings with those of before written as now (`aiServices`), `panelModels` let go; the cheap model's choice of a
 * service of before named by the service it is now.
 */
export function migrateSettings(settings) {
	if (!hasOld(settings)) return settings;
	const { panelModels: _gone, ...rest } = settings;
	// Both there (written as now, the old not let go): those of now as they are, the old not taken in again.
	if (settings.aiServices) return rest;
	const { services, last } = fromBefore(settings);
	const cheap = object(settings.cheapModel);
	const named = cheap.use === 'service' ? services.find((entry) => entry.legacy.includes(text(cheap.service))) : null;
	return { ...rest, aiServices: { services, last }, ...(named ? { cheapModel: { ...cheap, service: named.id } } : {}) };
}

/** A service found by its id, or by what it was named before (a conversation's, a cheap model's of then). */
export const findService = (services, id, kind = null) => services.find((entry) => entry.id === id) ?? services.find((entry) => entry.legacy.includes(id) || (kind && entry.legacy.includes(`${kind}:${id}`)));

/** The models a service offers in the model menu: the default first, those it listed and those typed, none hidden. */
export function choicesOf(service) {
	const hidden = new Set(service.hidden);
	const all = [...new Set([service.model, ...service.models, ...service.extraModels].filter(Boolean))];
	return all.filter((model) => model === service.model || !hidden.has(model));
}

/** The API `kind` talks to `service` by (none: it cannot). */
export function protocolFor(kind, service) {
	const speaks = SPEAKS[kind] ?? [];
	// pi: by its catalog's own for the services it knows (OpenAI's Responses, Anthropic's Messages).
	const order = kind === 'pi' && service.preset === 'anthropic' ? ['anthropic', 'chat', 'responses'] : kind === 'pi' && service.preset === 'openai' ? ['responses', 'chat', 'anthropic'] : speaks;
	return order.find((name) => speaks.includes(name) && service.protocols[name]) ?? null;
}

/** The AIs that could use `service`: those that speak one of the APIs it speaks. */
export const kindsAble = (service) => KINDS.filter((kind) => protocolFor(kind, service));

/** Whether `kind` uses `service`: it was added for it (or for every AI, one saved before) and it speaks what it speaks. */
export const takes = (kind, service) => Boolean(protocolFor(kind, service)) && (!service.kinds || service.kinds.includes(kind));

/** `kinds` with `kind` (none: as they are), in the order of KINDS. */
const withKind = (kinds, kind) => KINDS.filter((each) => kinds.includes(each) || each === kind);

/** The AIs that use `service`. */
export const kindsFor = (service) => KINDS.filter((kind) => takes(kind, service));

/** A model of a service as the AI's model option names it (pi's `service/model`, OpenCode's `retainnote/model`). */
export function valueFor(kind, service, model) {
	if (kind === 'pi') return `${service.id}/${model}`;
	if (kind === 'opencode') return `${OPENCODE_PROVIDER}/${model}`;
	return model;
}

/** The model a value of an AI's model option names (`valueFor` undone). */
export function modelOfValue(kind, serviceId, value) {
	const said = text(value);
	if (kind === 'pi' && serviceId && said.startsWith(`${serviceId}/`)) return said.slice(serviceId.length + 1);
	if (kind === 'opencode' && said.startsWith(`${OPENCODE_PROVIDER}/`)) return said.slice(OPENCODE_PROVIDER.length + 1);
	return said;
}

/** Text in pi's settings taken as it is (pi reads `$NAME` as a variable, `!…` as a command). */
const literalForPi = (value) => value.replace(/\$/gu, '$$$$').replace(/^!/u, '$!');

const PI_APIS = { chat: 'openai-completions', responses: 'openai-responses', anthropic: 'anthropic-messages' };

/**
 * A service as a provider of pi's (its model runtime's `registerProvider`): its address, its key, the API pi speaks to
 * it by, and its models. Shared metadata supplements pi's native catalog for the same provider.
 * @param {Service} service
 * @param {Record<string, Record<string, any>>} [catalog] pi's (@earendil-works/pi-ai's MODELS)
 */
export function piProviderOf(service, catalog = {}, metadata = () => undefined) {
	const protocol = protocolFor('pi', service);
	if (!protocol) return null;
	const api = PI_APIS[protocol];
	const baseUrl = serviceAddressFor(service, protocol);
	const preset = presetOf(service.preset);
	const own = matchesPresetEndpoint(baseUrl, preset, protocol) ? catalog[preset.pi] ?? {} : {};
	const models = choicesOf(service).map((id) => {
		const known = Object.hasOwn(own, id) ? own[id] : undefined;
		const shared = metadata(id);
		const same = known && known.api === api;
		const limits = Object.hasOwn(service.modelLimits ?? {}, id) ? service.modelLimits[id] : {};
		const contextWindow = limits.contextWindow ?? known?.contextWindow ?? shared?.limit?.context ?? 128_000;
		const input = shared?.modalities?.input;
		const cost = shared?.cost;
		return {
			id,
			name: known?.name ?? shared?.name ?? id,
			reasoning: known?.reasoning ?? shared?.reasoning ?? false,
			input: known?.input ?? (input?.includes('image') ? ['text', 'image'] : ['text']),
			cost: known?.cost ?? { input: cost?.input ?? 0, output: cost?.output ?? 0, cacheRead: cost?.cache_read ?? 0, cacheWrite: cost?.cache_write ?? 0 },
			contextWindow,
			maxTokens: Math.min(limits.maxOutputTokens ?? known?.maxTokens ?? shared?.limit?.output ?? 16_384, contextWindow),
			...(same && known.thinkingLevelMap ? { thinkingLevelMap: known.thinkingLevelMap } : {}),
			...(same && known.compat ? { compat: known.compat } : {}),
		};
	});
	return {
		name: service.name,
		baseUrl,
		api,
		apiKey: literalForPi(service.apiKey || 'none'),
		models,
	};
}

const serviceAddressFor = (service, protocol) => protocol === 'anthropic' ? anthropicAt(service) : service.baseUrl;

/** The services pi can use, read from the settings file and registered by the subagent extension. */
export async function piProvidersIn(settingsFile, catalog = {}, metadata = null) {
	let settings = {};
	try {
		settings = JSON.parse(readFileSync(settingsFile, 'utf8'));
	} catch {
		return [];
	}
	const services = servicesIn(settings).services.filter((service) => takes('pi', service));
	const providers = await Promise.all(services.map(async (service) => {
		const protocol = protocolFor('pi', service);
		const lookup = await metadata?.forService(serviceAddressFor(service, protocol), presetOf(service.preset), protocol);
		return [service.id, piProviderOf(service, catalog, lookup)];
	}));
	return providers.filter(([, provider]) => provider && provider.models.length);
}

/**
 * @typedef {{ id: string, name: string, preset?: string, choices: Array<{ value: string, name: string }>, current: string }} ServiceModels
 * the service a conversation runs on, as AgentSession keeps it (`models`): its models as its AI's model option names them
 */

export class AiServices {
	/** @param {string} settingsFile the RetainNote's settings (.retainnote-settings.json) */
	constructor(settingsFile, { fetch: fetchImpl = globalThis.fetch, codexCatalog = null, modelMetadata = null } = {}) {
		this.settingsFile = settingsFile;
		this.fetch = fetchImpl;
		this.codexCatalog = typeof codexCatalog === 'string' ? new CodexServiceCatalog(codexCatalog) : codexCatalog;
		this.modelMetadata = modelMetadata;
	}

	modelMetadataFor(service, kind) {
		const protocol = protocolFor(kind, service);
		return this.modelMetadata?.forService(serviceAddressFor(service, protocol), presetOf(service.preset), protocol);
	}

	/** The services as kept; those of before taken in and written as now, once. */
	async kept() {
		const settings = await readSettings(this.settingsFile);
		if (!hasOld(settings)) return servicesIn(settings);
		// Copied first (once), then written as now in one go (the whole file put in place of the old: settings-file.mjs).
		await backUpBefore(this.settingsFile);
		await updateSettings(this.settingsFile, migrateSettings);
		return servicesIn(await readSettings(this.settingsFile));
	}

	async #write(change) {
		await updateSettings(this.settingsFile, (settings) => {
			const now = migrateSettings(settings);
			const { services, last } = servicesIn(now);
			return { ...now, aiServices: change({ services, last }) };
		});
	}

	/**
	 * What the page may see: the kinds of service offered, each service as saved but its key (whether it has one
	 * instead), the models the menu offers of it and the AIs that can use it; each AI's own setting and the one its
	 * new conversations begin on.
	 */
	async shown() {
		const { services, last } = await this.kept();
		const own = ownNames();
		const codexBuiltin = await this.codexCatalog?.builtins().catch(() => []) ?? [];
		return {
			presets: SERVICE_PRESETS,
			own: Object.fromEntries(KINDS.map((kind) => [kind, { id: OWN[kind], name: own[kind] }])),
			speaks: SPEAKS,
			// As chosen: one gone since said so (设置 says the AI's service is gone), not its own setting instead.
			last: Object.fromEntries(KINDS.map((kind) => [kind, last[kind] ?? { service: OWN[kind] }])),
			codexBuiltin,
			services: services.map(({ apiKey, legacy: _legacy, codexCatalogSource, codexPublished, codexCatalogError, ...service }) => {
				const source = catalogSource({ ...service, codexCatalogSource });
				const codexCatalog = protocolFor('codex', service) ? {
					source,
					defaultSource: catalogDefault(service),
					format: source === 'provider' ? codexPublished?.format ?? null : null,
					models: source === 'provider' ? codexPublished?.models ?? [] : codexBuiltin.map((model) => ({ ...model, from: 'official' })),
					publishedAt: source === 'provider' ? codexPublished?.publishedAt ?? null : null,
					error: codexCatalogError ?? null,
				} : undefined;
				return { ...service, hasKey: Boolean(apiKey), choices: choicesOf(service), usedBy: kindsFor(service), able: kindsAble(service), ...(codexCatalog ? { codexCatalog } : {}) };
			}),
		};
	}

	/**
	 * A service as asked for (`id`: one saved, changed by what is given; a key left out or empty is the one saved), its
	 * address checked.
	 */
	async #draft(change) {
		if (!change || typeof change !== 'object') throw fail(t('要给出服务的设置'));
		for (const key of ['id', 'preset', 'name', 'baseUrl', 'anthropicUrl', 'apiKey', 'model', 'fast']) {
			if (change[key] !== undefined && typeof change[key] !== 'string') throw fail(t('{key} 要是文字', { key }));
		}
		const { services } = await this.kept();
		const was = change.id ? services.find((entry) => entry.id === change.id) ?? null : null;
		if (change.id && !was) throw fail(t('没有这个服务'), 404);
		const preset = presetOf(change.preset ?? was?.preset);
		const baseUrl = trimmed(change.baseUrl) || was?.baseUrl || preset.openai;
		if (!baseUrl) throw fail(t('要填接口地址'));
		if (!serviceAddress(baseUrl)) throw fail(t('接口地址要以 http:// 或 https:// 开头'));
		const anthropicUrl = change.anthropicUrl !== undefined ? trimmed(change.anthropicUrl) : was ? was.anthropicUrl : preset.anthropic;
		if (anthropicUrl && !serviceAddress(anthropicUrl)) throw fail(t('接口地址要以 http:// 或 https:// 开头'));
		if (change.keyStyle !== undefined && !['bearer', 'x-api-key'].includes(change.keyStyle)) throw fail(t('请选择 Bearer 或 x-api-key 鉴权'));
		const apiKey = text(change.apiKey) || was?.apiKey || '';
		if (!apiKey && !preset.noKey && preset.id !== 'custom') throw fail(t('要填 API key'));
		const host = hostOf(baseUrl);
		/** @type {Service} */
		const draft = {
			...(was ?? serviceOf({ preset: preset.id })),
			id: was?.id ?? `svc-${randomBytes(4).toString('hex')}`,
			preset: preset.id,
			name: text(change.name) || was?.name || (preset.id === 'custom' ? host : preset.name),
			baseUrl,
			anthropicUrl,
			apiKey,
			keyStyle: change.keyStyle ?? was?.keyStyle ?? (preset.keyStyle === 'x-api-key' ? 'x-api-key' : 'bearer'),
			model: change.model !== undefined ? text(change.model) : was?.model ?? '',
			fast: change.fast !== undefined ? text(change.fast) : was?.fast ?? '',
			extraModels: change.extraModels !== undefined ? strings(change.extraModels) : was?.extraModels ?? [],
			hidden: change.hidden !== undefined ? strings(change.hidden) : was?.hidden ?? [],
		};
		const asked = change.protocols && typeof change.protocols === 'object' ? Object.fromEntries(PROTOCOLS.map((name) => [name, change.protocols[name] === true])) : null;
		return { draft, was, preset, asked };
	}

	/**
	 * Saves the service the user configured. The optional directory lookup and model test have their own actions. Added
	 * on an AI's page (`kind`): only one that AI can drive by the APIs chosen, and for it (a new one its alone; the key
	 * and address of one saved: that one, given to `kind` too).
	 */
	async configure(change) {
		const kind = KINDS.includes(change?.kind) ? change.kind : null;
		const { draft, was, preset, asked } = await this.#draft(change);
		const source = catalogChoice(change.codexCatalog);
		const protocols = asked ?? was?.protocols ?? Object.fromEntries(PROTOCOLS.map((name) => [name, preset.protocols.includes(name)]));
		if (!PROTOCOLS.some((name) => protocols[name])) throw fail(t('请至少选择一种接口'));
		if (kind && !protocolFor(kind, { ...draft, protocols })) throw fail(t('{ai} 用不了「{name}」：{ai} 要 {needs}', { ai: aiName(kind), name: draft.name, needs: SPEAKS[kind].map(protocolName).join(t('或')) }), 409);
		const same = was ? null : (await this.kept()).services.find((entry) => sameService(entry, draft));
		if (same) {
			const joined = { ...same, ...source, protocols: Object.fromEntries(PROTOCOLS.map((name) => [name, same.protocols[name] || protocols[name]])), ...(same.kinds && kind ? { kinds: withKind(same.kinds, kind) } : {}) };
			await this.#write(({ services, last }) => {
				if (!isDeepStrictEqual(same, services.find((entry) => entry.id === same.id))) throw changedDuringRequest();
				return { last, services: services.map((entry) => (entry.id === same.id ? joined : entry)) };
			});
			return { ...(await this.shown()), saved: same.id };
		}
		const protocolsBy = asked ? 'author' : was?.protocolsBy ?? 'known';
		const catalogChanged = !was || ['baseUrl', 'anthropicUrl', 'apiKey', 'keyStyle', 'preset'].some((key) => was[key] !== draft[key]) || !isDeepStrictEqual(was.protocols, protocols);
		const testChanged = catalogChanged || was.model !== draft.model;
		const kinds = was ? (was.kinds && kind ? withKind(was.kinds, kind) : was.kinds) : kind ? [kind] : undefined;
		const service = { ...draft, ...source, protocols, protocolsBy, models: catalogChanged ? [] : draft.models, checked: testChanged ? null : draft.checked, ...(kinds ? { kinds } : {}) };
		if (catalogChanged) delete service.codexPublished;
		if (catalogChanged || source.codexCatalogSource !== undefined) delete service.codexCatalogError;
		await this.#write(({ services, last }) => {
			const current = services.find((entry) => entry.id === draft.id);
			if (was ? !isDeepStrictEqual(was, current) : current) throw changedDuringRequest();
			return { last, services: was ? services.map((entry) => entry.id === draft.id ? service : entry) : [...services, service] };
		});
		return { ...(await this.shown()), saved: service.id };
	}

	/** Adds a model from an approved conversation, and optionally selects it, in the same settings write. */
	async configureModel({ kind, name, baseUrl, anthropicUrl, apiKey, protocol, model, keyStyle, contextWindow, maxOutputTokens, setDefault }, canWrite, signal) {
		const { base, anthropic } = chatModelEndpoints({ baseUrl, anthropicUrl });
		const label = text(name);
		let modelId = text(model);
		const key = text(apiKey);
		const validModel = (id) => id.length > 0 && id.length <= 256 && !/[\p{Cc}\p{Cf}]/u.test(id) && (!key || !id.includes(key));
		if (!label || (model !== undefined && !validModel(modelId)) || /[\p{Cc}\p{Cf}]/u.test(label + key) ||
			(key && [label, base.href, anthropic?.href].some((value) => value?.includes(key)))) throw fail(t('模型服务的名称、地址、模型 ID 或密钥格式不正确'));
		if (kind && !KINDS.includes(kind)) throw fail(t('这个 AI 不用这里的服务'));
		const targets = kind ? [kind] : KINDS;
		const candidates = PROTOCOLS.filter((each) => (!protocol || each === protocol) && targets.some((target) => SPEAKS[target].includes(each)));
		if (!candidates.length) throw fail(t('{ai} 不支持 {protocol} 接口', { ai: aiName(kind), protocol: protocolName(protocol) }));
		if ((contextWindow || maxOutputTokens) && kind && !['pi', 'opencode'].includes(kind)) throw fail(t('手填上下文和输出上限目前适用于 Pi 或 OpenCode'));
		if (contextWindow && maxOutputTokens && maxOutputTokens > contextWindow) throw fail(t('输出上限不能大于上下文长度'));
		const address = trimmed(base.href);
		const anthropicBase = trimmed((anthropic ?? base).href).replace(/\/v1$/u, '');
		const { draft } = await this.#draft({
			preset: 'custom', name: label, baseUrl: address, anthropicUrl: candidates.includes('anthropic') ? anthropicBase : '',
			apiKey: key, model: modelId, keyStyle: candidates.includes('anthropic') ? keyStyle ?? 'x-api-key' : 'bearer',
		});
		const assertWritable = () => {
			if (signal?.aborted || canWrite?.() !== true) throw fail(t('当前对话不能配置模型服务'), 403);
		};
		assertWritable();
		const verify = !(kind && protocol && modelId);
		const checks = {};
		if (verify) {
			const budget = AbortSignal.timeout(25_000);
			const fetchImpl = (url, options) => this.fetch(url, {
				...options, signal: AbortSignal.any([options.signal, budget, ...(signal ? [signal] : [])]),
			});
			if (!modelId) {
				const catalogProtocols = [candidates.find((each) => each !== 'anthropic'), candidates.includes('anthropic') && 'anthropic'].filter(Boolean);
				const catalogs = await Promise.all(catalogProtocols.map(async (each) => {
					const listing = await listProtocolModels(draft, each, fetchImpl);
					if (each !== 'anthropic' || keyStyle || !key || listing.ok || listing.code !== 'unauthorized') return listing;
					return listProtocolModels({ ...draft, keyStyle: 'bearer' }, each, fetchImpl);
				}));
				modelId = catalogs.flatMap((catalog) => catalog.ok ? catalog.models : []).find(validModel) ?? '';
				assertWritable();
				if (!modelId) return { saved: null, code: 'model_required', message: t('服务没有列出可试调的模型，请提供模型 ID 后重试') };
			}
			await Promise.all(candidates.map(async (each) => {
				const result = await testProtocol(draft, each, modelId, fetchImpl);
				checks[each] = result.ok ? { ok: true } : { ok: false, code: result.code ?? 'test_failed', ...(result.status ? { status: result.status } : {}) };
				if (each === 'anthropic' && result.ok) draft.keyStyle = result.keyStyle;
			}));
			assertWritable();
		}
		const protocols = Object.fromEntries(PROTOCOLS.map((each) => [each, candidates.includes(each) && (!verify || checks[each].ok)]));
		const bindings = Object.fromEntries(targets.map((target) => [target, protocolFor(target, { ...draft, protocols })]).filter(([, selected]) => selected));
		const kinds = Object.keys(bindings);
		const skipped = targets.filter((target) => !bindings[target]);
		if (!kinds.length) return { saved: null, code: 'no_verified_protocol', model: modelId, bindings, skipped, checks };
		if (!protocols.anthropic) draft.anthropicUrl = '';
		let saved;
		await this.#write(({ services, last }) => {
			assertWritable();
			const existing = services.find((entry) => entry.apiKey === key && trimmed(entry.baseUrl) === address
				&& trimmed(entry.anthropicUrl) === draft.anthropicUrl && (!protocols.anthropic || entry.keyStyle === draft.keyStyle)
				&& isDeepStrictEqual(entry.protocols, protocols) && kinds.every((target) => protocolFor(target, entry) === bindings[target]));
			const service = existing ? { ...existing } : { ...draft, model: modelId, protocols, protocolsBy: verify ? 'check' : 'author', kinds };
			if (service.kinds) service.kinds = KINDS.filter((target) => service.kinds.includes(target) || kinds.includes(target));
			service.extraModels = strings([...service.extraModels, modelId]);
			service.hidden = service.hidden.filter((id) => id !== modelId);
			if (contextWindow || maxOutputTokens) {
				const limits = { ...(Object.hasOwn(service.modelLimits ?? {}, modelId) ? service.modelLimits[modelId] : {}) };
				if (contextWindow) limits.contextWindow = contextWindow;
				if (maxOutputTokens) limits.maxOutputTokens = maxOutputTokens;
				if (limits.contextWindow && limits.maxOutputTokens > limits.contextWindow) throw fail(t('输出上限不能大于上下文长度'));
				service.modelLimits = { ...service.modelLimits, [modelId]: limits };
			}
			saved = service.id;
			return {
				services: existing ? services.map((entry) => entry.id === saved ? service : entry) : [...services, service],
				last: setDefault ? { ...last, ...Object.fromEntries(kinds.map((target) => [target, { service: saved, model: modelId }])) } : last,
			};
		});
		return { saved, ...(kind ? { kind } : {}), model: modelId, bindings, skipped, checks, hasKey: Boolean(key), defaultForNewChats: setDefault === true };
	}

	/** Reads a directory for the form, including an unsaved service. A saved directory is updated via refresh. */
	async models(change) {
		const protocol = requireProtocol(change?.protocol);
		const { draft } = await this.#draft(change);
		const runtime = this.codexCatalog && protocol === 'responses' && change.kind === 'codex'
			? await this.codexCatalog.official().catch(() => null)
			: null;
		const { catalog, ...listing } = await listProtocolModels(draft, protocol, this.fetch, { codexVersion: runtime?.version });
		return { protocol, ...listing, ...(catalog ? { format: catalog.format } : {}) };
	}

	/** Tests one model on one protocol. The result belongs to this request, including when a draft is being edited. */
	async testModel(change) {
		const protocol = requireProtocol(change?.protocol);
		const { draft } = await this.#draft(change);
		const model = text(change.model);
		if (!model) throw fail(t('请选择或填写要测试的模型'));
		const result = { protocol, model, ...(await testProtocol(draft, protocol, model, this.fetch)) };
		// A saved one tried as it is (nothing else given): that it answers kept with it, its row no longer 「没测过」.
		const asSaved = change.id && Object.keys(change).every((key) => ['id', 'protocol', 'model', 'kind'].includes(key));
		if (result.ok && asSaved) {
			await this.#write(({ services, last }) => ({ last, services: services.map((entry) => (entry.id === change.id ? { ...entry, checked: new Date().toISOString() } : entry)) })).catch(() => undefined);
		}
		return result;
	}

	/**
	 * Tries a service (one saved, or as typed and not saved yet): its models listed, a word asked by each API. Nothing
	 * saved; what works and what does not said for each.
	 */
	async check(change) {
		const { draft, preset } = await this.#draft(change);
		const checked = await probeService(draft, { fetch: this.fetch, suggested: preset.model });
		return { ...checked, usedBy: kindsAble({ ...draft, protocols: worked(checked) }) };
	}

	/**
	 * Saves a service (a new one without `id`) once it is tried: the APIs that worked (or those the author said, over
	 * what was found: `protocols`), how it took the key, the models it listed. Not saved when none of the three works,
	 * nor when the AI it is added for (`kind`) speaks none of them: what is wrong said. A new one with the key and the
	 * address of one saved is that one, now for `kind` too.
	 */
	async save(change) {
		const kind = KINDS.includes(change?.kind) ? change.kind : null;
		const { draft, was, asked, preset } = await this.#draft(change);
		const checked = await probeService(draft, { fetch: this.fetch, suggested: preset.model });
		const found = worked(checked);
		const protocols = asked ?? found;
		const why = () => PROTOCOLS.map((name) => `${protocolName(name)} ${checked.protocols[name].ok ? t('能用') : checked.protocols[name].why}`).join('；');
		if (!PROTOCOLS.some((name) => protocols[name])) throw fail(t('{name} 三种接口都用不了，没有保存：{why}', { name: draft.name, why: why() }), 409);
		if (kind && !protocolFor(kind, { ...draft, protocols })) throw fail(t('{ai} 用不了「{name}」：{ai} 要 {needs}，它没有。{why}', { ai: aiName(kind), name: draft.name, needs: SPEAKS[kind].map(protocolName).join(t('或')), why: why() }), 409);
		const { services: all } = await this.kept();
		const same = was ? null : all.find((entry) => sameService(entry, draft));
		const base = same ?? draft;
		// Its AIs: those it had and `kind`; a new one, `kind`'s alone; one saved before AIs were said (every AI that can), so.
		const kinds = base.kinds ? withKind(base.kinds, kind) : !was && !same && kind ? [kind] : undefined;
		/** @type {Service} */
		const service = { ...base, ...(same ? {} : { name: draft.name }), protocols, protocolsBy: asked ? 'author' : 'check', keyStyle: checked.keyStyle, models: checked.models.length ? checked.models : draft.models, model: base.model || draft.model || checked.model, checked: new Date().toISOString(), ...(kinds ? { kinds } : {}) };
		await this.#write(({ services, last }) => {
			const at = services.findIndex((entry) => entry.id === service.id);
			const before = was ?? same;
			if (before ? !isDeepStrictEqual(before, services[at]) : at >= 0) throw changedDuringRequest();
			return { last, services: at < 0 ? [...services, service] : services.map((entry, index) => (index === at ? service : entry)) };
		});
		return { ...(await this.shown()), saved: service.id, checked: { ...checked, usedBy: kindsAble(service) } };
	}

	/**
	 * A service saved (for another AI) given to `kind` too (「用已存的 key」): its key not typed again. Asked again first
	 * when it does not speak what `kind` speaks as saved (its Anthropic address the kind's own where it had none).
	 */
	async addTo(id, kind) {
		if (!KINDS.includes(kind)) throw fail(t('这个 AI 不用这里的服务'));
		const { services } = await this.kept();
		const was = services.find((entry) => entry.id === id);
		if (!was) throw fail(t('没有这个服务'), 404);
		let service = { ...was };
		if (!protocolFor(kind, service)) {
			const preset = presetOf(service.preset);
			const draft = { ...service, anthropicUrl: service.anthropicUrl || preset.anthropic };
			const checked = await probeService(draft, { fetch: this.fetch, suggested: preset.model });
			service = { ...draft, protocols: worked(checked), protocolsBy: 'check', keyStyle: checked.keyStyle, checked: new Date().toISOString() };
			if (!protocolFor(kind, service)) throw fail(t('{ai} 用不了「{name}」：{ai} 要 {needs}，它没有', { ai: aiName(kind), name: service.name, needs: SPEAKS[kind].map(protocolName).join(t('或')) }), 409);
		}
		if (service.kinds && !service.kinds.includes(kind)) service.kinds = withKind(service.kinds, kind);
		await this.#write(({ services: all, last }) => ({ last, services: all.map((entry) => (entry.id === id ? service : entry)) }));
		return { ...(await this.shown()), saved: id };
	}

	/**
	 * What is changed of a service without asking it again: its name, the APIs the author says it speaks, the models
	 * typed by hand, those hidden from the menu, the default and fast ones.
	 */
	async update(id, change) {
		const { services } = await this.kept();
		const was = services.find((entry) => entry.id === id);
		if (!was) throw fail(t('没有这个服务'), 404);
		const next = { ...was };
		if (typeof change?.name === 'string' && change.name.trim()) next.name = change.name.trim();
		if (change?.hidden !== undefined) next.hidden = strings(change.hidden);
		if (change?.extraModels !== undefined) next.extraModels = strings(change.extraModels);
		if (typeof change?.model === 'string') next.model = change.model.trim();
		if (typeof change?.fast === 'string') next.fast = change.fast.trim();
		if (change?.protocols && typeof change.protocols === 'object') {
			next.protocols = Object.fromEntries(PROTOCOLS.map((name) => [name, change.protocols[name] === true]));
			next.protocolsBy = 'author';
		}
		await this.#write(({ services: all, last }) => ({ last, services: all.map((entry) => (entry.id === id ? next : entry)) }));
		return this.shown();
	}

	/** Its models listed again (刷新模型): those it lists now, the others kept as they were. */
	async refresh(id, protocol, kind) {
		const { services } = await this.kept();
		const service = services.find((entry) => entry.id === id);
		if (!service) throw fail(t('没有这个服务'), 404);
		if (takes('opencode', service) || takes('pi', service)) void this.modelMetadata?.refresh();
		if (protocol !== undefined) {
			requireProtocol(protocol);
			if (!serviceAddress(service.baseUrl) || (service.anthropicUrl && !serviceAddress(service.anthropicUrl))) throw fail(t('接口地址要以 http:// 或 https:// 开头'));
			if (kind === 'codex' && protocol === 'responses') return this.#refreshCodex(service, protocol);
			const catalog = await listProtocolModels(service, protocol, this.fetch);
			if (!catalog.ok) return { ...catalog, protocol };
			await this.#write(({ services: all, last }) => {
				if (!isDeepStrictEqual(service, all.find((entry) => entry.id === id))) throw changedDuringRequest();
				return { last, services: all.map((entry) => entry.id === id ? { ...entry, models: catalog.models } : entry) };
			});
			return { ...(await this.shown()), ...catalog, protocol, listed: catalog.models.length };
		}
		const listing = await listModels(service, this.fetch);
		if (listing.refused) throw fail(t('{name} 不认这个 key（{status}）：{message}', { name: service.name, status: listing.refused.status, message: listing.refused.said }), 502);
		if (!listing.listed) throw fail(t('{name} 没有列出模型：它不支持 GET /models，在「手填的模型」里填', { name: service.name }), 502);
		await this.#write(({ services: all, last }) => {
			if (!isDeepStrictEqual(service, all.find((entry) => entry.id === id))) throw changedDuringRequest();
			return { last, services: all.map((entry) => entry.id === id ? { ...entry, models: listing.models } : entry) };
		});
		return { ...(await this.shown()), listed: listing.models.length };
	}

	async #refreshCodex(service, protocol) {
		const write = async (change) => this.#write(({ services, last }) => {
			if (!isDeepStrictEqual(service, services.find((entry) => entry.id === service.id))) throw changedDuringRequest();
			return { last, services: services.map((entry) => entry.id === service.id ? change(entry) : entry) };
		});
		const failed = async ({ code, why, status }) => {
			await write((entry) => ({ ...entry, codexCatalogError: { code, why } }));
			return { ok: false, protocol, code, why, ...(status === undefined ? {} : { status }) };
		};
		const runtime = await this.codexCatalog?.official().catch(() => null);
		if (!runtime) return failed(catalogError());
		if (catalogSource(service) === 'builtin') {
			const models = (await this.codexCatalog.builtins()).map(({ slug }) => slug);
			await write((entry) => ({ ...entry, codexCatalogError: null }));
			return { ...(await this.shown()), ok: true, protocol, models, listed: models.length };
		}
		const listing = await listProtocolModels(service, protocol, this.fetch, { codexVersion: runtime.version });
		if (!listing.ok) return failed(listing);
		// Provider metadata is reduced to safe data fields before Codex opens it. Hand-entered IDs get the same templates.
		const byId = new Map(listing.catalog.entries.map((entry) => [entry.id, entry]));
		for (const id of [service.model, ...service.extraModels]) if (id && !byId.has(id)) byId.set(id, { id });
		const published = await this.codexCatalog.publish([...byId.values()], listing.catalog.format, service.apiKey).catch(() => null);
		if (!published) return failed(catalogError());
		await write((entry) => ({ ...entry, models: listing.models, codexPublished: published, codexCatalogError: null }));
		return { ...(await this.shown()), ok: true, protocol, models: listing.models, listed: listing.models.length };
	}

	async #codexChoices(service) {
		if (!this.codexCatalog) return choicesOf(service);
		if (catalogSource(service) === 'provider') {
			const published = service.codexPublished;
			if (!published) return choicesOf(service);
			return choicesOf({ ...service, models: published.models.map(({ slug }) => slug) });
		}
		const models = await this.codexCatalog.builtins().catch(() => []);
		return choicesOf({ ...service, models: models.map(({ slug }) => slug) });
	}

	/**
	 * A service taken from `kind` (the others keep it), or from all (none given); let go, its key with it, once no AI
	 * has it. The AIs whose new conversations began on it begin on their own setting.
	 */
	async remove(id, kind = null) {
		const { services } = await this.kept();
		const was = services.find((entry) => entry.id === id);
		if (!was) throw fail(t('没有这个服务'), 404);
		const from = KINDS.includes(kind) ? kind : null;
		const left = from ? (was.kinds ?? kindsAble(was)).filter((each) => each !== from) : [];
		const gone = !left.length;
		await this.#write(({ services: all, last }) => ({
			services: gone ? all.filter((entry) => entry.id !== id) : all.map((entry) => (entry.id === id ? { ...entry, kinds: left } : entry)),
			last: Object.fromEntries(Object.entries(last).map(([each, choice]) => [each, choice.service === id && (gone || each === from) ? { service: OWN[each] } : choice])),
		}));
		return { ...(await this.shown()), gone };
	}

	/** The service (and model) a new conversation of `kind` begins on, from now on. */
	async use(kind, service, model = '') {
		if (!KINDS.includes(kind)) throw fail(t('这个 AI 不用这里的服务'));
		const { services } = await this.kept();
		if (service !== OWN[kind]) {
			const found = services.find((entry) => entry.id === service);
			if (!found) throw fail(t('没有这个服务'), 404);
			if (!protocolFor(kind, found)) throw fail(t('「{name}」没有 {ai} 能用的接口', { name: found.name, ai: aiName(kind) }), 409);
			if (!takes(kind, found)) throw fail(t('{ai} 没有加「{name}」', { name: found.name, ai: aiName(kind) }), 409);
		}
		await this.#write(({ services: all, last }) => ({ services: all, last: { ...last, [kind]: { service, ...(text(model) ? { model: modelOfValue(kind, service, model) } : {}) } } }));
		return this.shown();
	}

	/** The service a new conversation of `kind` begins on (its own setting when the one chosen is gone). */
	async last(kind) {
		const { services, last } = await this.kept();
		const chosen = last[kind];
		if (!chosen || chosen.service === OWN[kind] || !services.some((entry) => entry.id === chosen.service)) return { service: OWN[kind] };
		return chosen;
	}

	/**
	 * What the model menu offers `kind`: its own setting, and each service it can use with the models it offers (as the
	 * AI's model option names them), the one its new conversations begin on.
	 */
	async forAgent(kind) {
		if (!KINDS.includes(kind)) return { own: null, last: null, services: [] };
		const { services, last } = await this.kept();
		return {
			own: { id: OWN[kind], name: ownNames()[kind] },
			// As chosen: one gone since is said so (the welcome says the AI cannot answer), not its own setting instead.
			last: last[kind] ?? { service: OWN[kind] },
			services: await Promise.all(services.filter((service) => takes(kind, service)).map(async (service) => ({
				id: service.id,
				name: service.name,
				preset: service.preset,
				logo: presetOf(service.preset).logo || '',
				protocol: protocolFor(kind, service),
				models: (kind === 'codex' ? await this.#codexChoices(service) : choicesOf(service)).map((model) => ({ value: valueFor(kind, service, model), name: model })),
			}))),
		};
	}

	/** Whether `service` is one `kind` can be given (its own setting, or one saved that speaks what it speaks). */
	async usable(kind, service) {
		if (service === OWN[kind]) return true;
		const found = findService((await this.kept()).services, service, kind);
		return Boolean(found && takes(kind, found));
	}

	/**
	 * What `kind` is started with for a conversation on `service` (none given: the one its AI used last; its own
	 * setting: nothing), with the model `wanted` if the service has it (else the one it used last, the default, the first):
	 * the environment, and the service it runs on with the models it offers (null on its own setting). A service deleted,
	 * or one that does not speak what the AI speaks: said so.
	 * @param {Kind} kind
	 * @param {string | null | undefined} service
	 * @param {string | null | undefined} [wanted]
	 * @param {{ named?: string | null }} [options] the name the conversation kept of it (said when it is gone)
	 * @returns {Promise<{ env: Record<string, string>, models: ServiceModels | null }>}
	 */
	async start(kind, service, wanted, { named = null } = {}) {
		const { services } = await this.kept();
		const lastChosen = await this.last(kind);
		const asked = text(service) || lastChosen.service;
		if (asked === OWN[kind]) return { env: {}, models: null };
		const any = findService(services, asked, kind);
		// Taken from this AI since (its other AIs keep it): for this one, gone.
		const found = any && (!any.kinds || any.kinds.includes(kind)) ? any : null;
		if (!found) throw fail(named ? t('这个对话用的服务「{name}」已经删掉了：在模型菜单里换一个', { name: named }) : t('这个对话用的服务已经删掉了：在模型菜单里换一个'), 409);
		const protocol = protocolFor(kind, found);
		if (!protocol) throw fail(t('「{name}」没有 {ai} 能用的接口：在模型菜单里换一个', { name: found.name, ai: aiName(kind) }), 409);
		const choices = kind === 'codex' ? await this.#codexChoices(found) : choicesOf(found);
		const plain = modelOfValue(kind, found.id, wanted);
		const lastModel = !text(service) || lastChosen.service === found.id ? lastChosen.model : '';
		const model = (plain && choices.includes(plain) ? plain : '') || (lastModel && choices.includes(lastModel) ? lastModel : '') || found.model || choices[0];
		if (!model) throw fail(t('服务「{name}」还没有模型：在「设置 › AI › {ai}」里刷新模型，或者手填一个', { name: found.name, ai: aiName(kind) }), 409);
		const models = { id: found.id, name: found.name, preset: found.preset, choices: choices.map((value) => ({ value: valueFor(kind, found, value), name: value })), current: valueFor(kind, found, model) };
		let catalogPath = null;
		if (kind === 'codex' && this.codexCatalog && catalogSource(found) === 'provider') {
			try {
				if (found.codexPublished) {
					const { digest, models: listed } = found.codexPublished;
					const missing = choices.filter((id) => !listed.some(({ slug }) => slug === id));
					catalogPath = missing.length ? await this.codexCatalog.extend(digest, missing, found.apiKey) : await this.codexCatalog.verifiedPath(digest);
				} else {
					const { digest } = await this.codexCatalog.publish(choices.map((id) => ({ id })), 'openai', found.apiKey);
					catalogPath = await this.codexCatalog.verifiedPath(digest);
				}
			} catch {
				throw fail(catalogError().why, 409);
			}
			if (!catalogPath) throw fail(catalogError().why, 409);
		}
		const metadata = kind === 'opencode' ? await this.modelMetadataFor(found, kind) : undefined;
		return { env: { ...envFor(kind, found, protocol, model, catalogPath, metadata), ...(catalogPath ? this.codexCatalog.launchEnv(catalogPath) : {}) }, models };
	}
}

/** Which of the three worked, as a check found them. */
const worked = (checked) => Object.fromEntries(PROTOCOLS.map((name) => [name, checked.protocols[name].ok === true]));

/** The three as the page names them. */
export const protocolName = (name) => ({ chat: 'Chat Completions', responses: 'Responses', anthropic: 'Anthropic Messages' })[name] ?? name;

const aiName = (kind) => ({ claude: 'Claude Code', codex: 'Codex', pi: 'pi', opencode: 'OpenCode' })[kind] ?? kind;

/**
 * The environment `kind` is started in on `service` with `model`, as each is given a service: Claude Code by its
 * ANTHROPIC_* variables, Codex by CODEX_CONFIG (a provider of RetainNote's own, its key in a variable of its own), pi by
 * the service's id and model (its provider registered in pi's runtime by pi-agent.mjs, the key read there from the
 * settings), OpenCode by OPENCODE_CONFIG_CONTENT (its key in a variable of its own).
 */
function envFor(kind, service, protocol, model, catalogPath = null, metadata = () => undefined) {
	const apiKey = service.apiKey;
	if (kind === 'claude') {
		const preset = presetOf(service.preset);
		const choices = choicesOf(service);
		const fast = service.fast || (preset.fast && choices.includes(preset.fast) ? preset.fast : '') || model;
		const key = service.keyStyle === 'bearer' ? { ANTHROPIC_AUTH_TOKEN: apiKey, ANTHROPIC_API_KEY: '' } : { ANTHROPIC_API_KEY: apiKey, ANTHROPIC_AUTH_TOKEN: '' };
		return {
			ANTHROPIC_BASE_URL: anthropicAt(service),
			...key,
			ANTHROPIC_MODEL: model,
			ANTHROPIC_DEFAULT_OPUS_MODEL: model,
			ANTHROPIC_DEFAULT_SONNET_MODEL: model,
			ANTHROPIC_DEFAULT_HAIKU_MODEL: fast,
			CLAUDE_CODE_SUBAGENT_MODEL: fast,
			API_TIMEOUT_MS: '600000',
			CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
		};
	}
	if (kind === 'codex') {
		const provider = { name: service.name, base_url: service.baseUrl, wire_api: 'responses', ...(apiKey ? { env_key: CODEX_KEY_ENV } : {}) };
		return {
			CODEX_CONFIG: JSON.stringify({ model, model_providers: { [CODEX_PROVIDER]: provider }, ...(catalogPath ? { model_catalog_json: catalogPath } : {}) }),
			MODEL_PROVIDER: CODEX_PROVIDER,
			...(apiKey ? { [CODEX_KEY_ENV]: apiKey } : {}),
		};
	}
	if (kind === 'pi') return { [PI_SERVICE_ENV]: service.id, [PI_MODEL_ENV]: valueFor('pi', service, model) };
	// OpenCode: a provider of its config, by the AI SDK's OpenAI-compatible provider (Chat Completions) or Anthropic's.
	const chat = protocol === 'chat';
	const config = {
		provider: {
			[OPENCODE_PROVIDER]: {
				npm: chat ? '@ai-sdk/openai-compatible' : '@ai-sdk/anthropic',
				name: service.name,
				options: { baseURL: chat ? service.baseUrl : `${anthropicAt(service)}/v1`, ...(apiKey ? { apiKey: `{env:${OPENCODE_KEY_ENV}}` } : {}) },
				models: Object.fromEntries(choicesOf(service).map((id) => [
					id, openCodeModel(id, metadata(id), Object.hasOwn(service.modelLimits ?? {}, id) ? service.modelLimits[id] : undefined),
				])),
			},
		},
		model: valueFor('opencode', service, model),
	};
	return { OPENCODE_CONFIG_CONTENT: JSON.stringify(config), ...(apiKey ? { [OPENCODE_KEY_ENV]: apiKey } : {}) };
}

function openCodeModel(id, metadata, limits) {
	const model = { name: metadata?.name ?? id };
	const context = limits?.contextWindow ?? metadata?.limit?.context ?? (limits ? 128_000 : undefined);
	const output = limits?.maxOutputTokens ?? metadata?.limit?.output ?? (limits ? 16_384 : undefined);
	if (context && output) {
		const input = metadata?.limit?.input;
		model.limit = { context, output: Math.min(output, context), ...(input ? { input: Math.min(input, context) } : {}) };
	}
	if (!metadata) return model;
	for (const field of ['reasoning', 'tool_call', 'attachment']) {
		if (typeof metadata[field] === 'boolean') model[field] = metadata[field];
	}
	if (metadata.modalities?.input && metadata.modalities?.output) model.modalities = metadata.modalities;
	if (metadata.cost?.input !== undefined && metadata.cost?.output !== undefined) model.cost = metadata.cost;
	return model;
}
