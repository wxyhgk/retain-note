import { mkdir, readFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { atomicWriteText } from '@blog/agents/atomic-write.mjs';

const SOURCES = ['https://models.opencode.ai/api.json', 'https://models.dev/api.json'];
const DAY = 24 * 60 * 60 * 1000;
const RETRY_DELAY = 15 * 60 * 1000;
const MAX_BYTES = 16 * 1024 * 1024;
const object = (value) => value && typeof value === 'object' && !Array.isArray(value);
const string = (value) => typeof value === 'string' ? value.trim().slice(0, 256) : '';
const tokens = (value) => Number.isSafeInteger(value) && value > 0 ? value : undefined;
const price = (value) => Number.isFinite(value) && value >= 0 ? value : undefined;
const boolean = (value) => typeof value === 'boolean' ? value : undefined;
const MODALITIES = ['text', 'image', 'audio', 'video', 'pdf'];
const modalities = (value) => Array.isArray(value) ? MODALITIES.filter((type) => value.includes(type)) : [];
export const modelMetadataFile = (settingsFile) => join(dirname(settingsFile), '.retainnote-cache', 'model-metadata.json');

// The RetainNote preset names that differ from the upstream provider IDs.
const PROVIDER_IDS = {
	'kimi-coding': ['kimi-code-plan-cn'],
	zhipu: ['zhipuai'],
	'zhipu-coding': ['zhipuai-coding-plan', 'zai-coding-cn'],
	qwen: ['alibaba-cn'],
	'qwen-token-plan': ['alibaba-token-plan-cn'],
	siliconflow: ['siliconflow-cn'],
	gemini: ['google'],
};

function endpoint(value) {
	try {
		const url = new URL(value);
		if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return '';
		return `${url.origin}${url.pathname.replace(/\/+$/u, '')}`;
	} catch {
		return '';
	}
}

/** A known preset's metadata only applies while the selected API address still belongs to it. */
export function matchesPresetEndpoint(address, preset, protocol) {
	const actual = endpoint(address);
	return Boolean(actual && actual === endpoint(protocol === 'anthropic' ? preset.anthropic : preset.openai));
}

function normalizeCatalog(providers) {
	if (!object(providers)) throw new Error('Invalid model metadata catalog');
	const catalog = new Map();
	for (const [providerId, provider] of Object.entries(providers)) {
		if (!object(provider?.models) || !string(providerId)) continue;
		const models = new Map();
		for (const [modelId, model] of Object.entries(provider.models)) {
			if (!string(modelId) || !object(model) || (model.type && model.type !== 'chat')) continue;
			const input = modalities(model.modalities?.input);
			const output = modalities(model.modalities?.output);
			if (output.length && !output.includes('text')) continue;
			const data = {
				name: string(model.name) || undefined,
				reasoning: boolean(model.reasoning),
				tool_call: boolean(model.tool_call),
				attachment: boolean(model.attachment),
				...(input.length || output.length ? { modalities: { ...(input.length ? { input } : {}), ...(output.length ? { output } : {}) } } : {}),
				limit: { context: tokens(model.limit?.context), input: tokens(model.limit?.input), output: tokens(model.limit?.output) },
				cost: { input: price(model.cost?.input), output: price(model.cost?.output), cache_read: price(model.cost?.cache_read), cache_write: price(model.cost?.cache_write) },
			};
			if (data.name || data.reasoning !== undefined || data.tool_call !== undefined || data.limit.context || data.limit.output) models.set(modelId, data);
		}
		if (models.size) catalog.set(providerId, { api: endpoint(provider.api), models });
	}
	if (!catalog.size) throw new Error('Empty model metadata catalog');
	return catalog;
}

async function readBounded(response) {
	const reader = response.body?.getReader();
	if (!response.ok || !reader) {
		await reader?.cancel();
		throw new Error('Model metadata response unavailable');
	}
	const decoder = new TextDecoder();
	let body = '';
	let size = 0;
	try {
		for (;;) {
			const { value, done } = await reader.read();
			if (done) return body + decoder.decode();
			size += value.byteLength;
			if (size > MAX_BYTES) throw new Error('Model metadata response too large');
			body += decoder.decode(value, { stream: true });
		}
	} finally {
		void reader.cancel().catch(() => {});
		reader.releaseLock();
	}
}

/** Reads cached public metadata locally; refreshes on use, without making callers wait on the network. */
export class ModelMetadata {
	#loaded;
	#refreshing;
	#catalog = new Map();
	#updatedAt = 0;
	#retryAt = 0;
	#builtin;

	constructor(file, { fetch: fetchImpl = globalThis.fetch, now = Date.now, bundled = () => import('@earendil-works/pi-ai/providers/all') } = {}) {
		this.file = file;
		this.fetch = fetchImpl;
		this.now = now;
		this.bundled = bundled;
	}

	async #load() {
		try {
			if ((await stat(this.file)).size > MAX_BYTES) return;
			const { updatedAt, providers } = JSON.parse(await readFile(this.file, 'utf8'));
			this.#catalog = normalizeCatalog(providers);
			this.#updatedAt = Math.min(tokens(updatedAt) ?? 0, this.now());
		} catch {
			// A missing or invalid cache is replaced by the next successful download.
		}
	}

	async forService(address, preset, protocol) {
		const actual = endpoint(address);
		if (!actual) return () => undefined;
		await (this.#loaded ??= this.#load());
		void this.refresh();
		const presetMatches = matchesPresetEndpoint(address, preset, protocol);
		const ids = presetMatches ? [...new Set([...(PROVIDER_IDS[preset.id] ?? []), preset.pi, preset.id].filter(Boolean))] : [];
		let providers = ids.map((id) => this.#catalog.get(id)).filter(Boolean);
		if (!providers.length) {
			const sameAddress = [...this.#catalog.values()].filter(({ api }) => api === actual);
			if (sameAddress.length === 1) providers = sameAddress;
		}
		const pi = presetMatches && preset.pi ? await (this.#builtin ??= this.bundled().catch(() => null)) : null;
		return (modelId) => {
			for (const provider of providers) {
				const model = provider.models.get(modelId);
				if (model) return model;
			}
			const model = pi?.getBuiltinModel(preset.pi, modelId);
			if (model?.id !== modelId) return undefined;
			return {
				name: model.name,
				reasoning: model.reasoning,
				attachment: model.input.includes('image'),
				modalities: { input: model.input, output: ['text'] },
				limit: { context: model.contextWindow, output: model.maxTokens },
				cost: { input: model.cost.input, output: model.cost.output, cache_read: model.cost.cacheRead, cache_write: model.cost.cacheWrite },
			};
		};
	}

	async refresh() {
		await (this.#loaded ??= this.#load());
		if (this.#refreshing) return this.#refreshing;
		const now = this.now();
		if (!this.fetch || (this.#updatedAt && now - this.#updatedAt < DAY) || now < this.#retryAt) return false;
		this.#retryAt = now + RETRY_DELAY;
		this.#refreshing = this.#download().finally(() => { this.#refreshing = null; });
		return this.#refreshing;
	}

	async #download() {
		for (const url of SOURCES) {
			try {
				const response = await this.fetch(url, { headers: { accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(10_000) });
				const catalog = normalizeCatalog(JSON.parse(await readBounded(response)));
				const updatedAt = this.now();
				const providers = Object.fromEntries([...catalog].map(([id, provider]) => [id, { api: provider.api, models: Object.fromEntries(provider.models) }]));
				await mkdir(dirname(this.file), { recursive: true });
				await atomicWriteText(this.file, JSON.stringify({ updatedAt, providers }));
				this.#catalog = catalog;
				this.#updatedAt = updatedAt;
				return true;
			} catch {
				// Try the other upstream, keeping the last successful snapshot if both fail.
			}
		}
		return false;
	}
}
