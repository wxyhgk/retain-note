import { randomUUID, createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { lstat, mkdir, open, readFile, rename, rm } from 'node:fs/promises';

import { t } from '@blog/i18n/index.mjs';
import writers from './agent-model-writers.json' with { type: 'json' };
import { serviceAddress, testProtocol } from './service-probe.mjs';

export const AGENT_MODEL_LIST = 'settings.agents.list';
export const AGENT_MODEL_SET = 'settings.agents.set_model';

const text = (value) => (typeof value === 'string' ? value.trim() : '');
const fail = (message, statusCode = 400, code = 'invalid_agent_model') => Object.assign(new Error(message), { statusCode, code });
const writerName = (writer) => writer.name || t('ACP Agent');

function atPath(object, path) {
	return path.split('.').reduce((value, key) => value?.[key], object);
}

function putAtPath(object, path, value) {
	const parts = path.split('.');
	const leaf = parts.pop();
	let parent = object;
	for (const part of parts) {
		if (!parent[part] || typeof parent[part] !== 'object' || Array.isArray(parent[part])) parent[part] = {};
		parent = parent[part];
	}
	parent[leaf] = value;
}

function normalizedBaseUrl(value) {
	const url = serviceAddress(value);
	if (!url || url.search) throw fail(t('模型地址必须是有效的 HTTP 或 HTTPS 地址'));
	return url.href.replace(/\/+$/u, '');
}

function providerId(baseUrl) {
	return 'retainnote-' + createHash('sha256').update(baseUrl).digest('hex').slice(0, 12);
}

function environmentKey(baseUrl, writer) {
	const url = new URL(baseUrl);
	const host = url.host.toUpperCase().replace(/[^A-Z0-9]+/gu, '_').replace(/^_+|_+$/gu, '').slice(0, 64) || 'PROVIDER';
	const hash = createHash('sha256').update(baseUrl).digest('hex').slice(0, 10).toUpperCase();
	return writer.keyNamePrefix + host + '_' + hash;
}

async function readJsonSnapshot(path, name = t('ACP Agent')) {
	let handle;
	try {
		handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
	} catch (error) {
		if (error?.code === 'ENOENT') return { config: {}, source: null };
		if (error?.code === 'ELOOP') throw fail(t('{agent} 设置是符号链接；没有跟随它读取', { agent: name }), 409, 'unsafe_agent_config');
		throw error;
	}
	try {
		if (!(await handle.stat()).isFile()) throw fail(t('{agent} 设置不是普通文件', { agent: name }), 409, 'unsafe_agent_config');
		const source = await handle.readFile('utf8');
	try {
		const parsed = JSON.parse(source);
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('settings root is not an object');
		return { config: parsed, source };
	} catch {
		throw fail(t('{agent} 设置不是有效 JSON；没有改动它', { agent: name }), 409, 'invalid_agent_config');
	}
	} finally {
		await handle.close();
	}
}

const readJson = async (path, name) => (await readJsonSnapshot(path, name)).config;

async function writeAtomic(path, value, expectedSource, name) {
	const directory = dirname(path);
	await mkdir(directory, { recursive: true, mode: 0o700 });
	const directoryInfo = await lstat(directory);
	if (!directoryInfo.isDirectory() || directoryInfo.isSymbolicLink()) throw fail(t('{agent} 设置目录不可用', { agent: name }), 409, 'unsafe_agent_config');
	try {
		const current = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
		try {
			if (!(await current.stat()).isFile()) throw fail(t('{agent} 设置不是普通文件；没有改动它', { agent: name }), 409, 'unsafe_agent_config');
		} finally {
			await current.close();
		}
	} catch (error) {
		if (error?.code === 'ELOOP') throw fail(t('{agent} 设置是符号链接；没有跟随它修改', { agent: name }), 409, 'unsafe_agent_config');
		if (error?.code !== 'ENOENT') throw error;
	}
	const existing = await readFile(path, 'utf8').catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error));
	if (existing !== expectedSource) throw fail(t('{agent} 设置在配置期间已被其他程序修改；刷新后重试', { agent: name }), 409, 'agent_config_changed');
	if (existing !== null) {
		const backup = path + '.retainnote-' + new Date().toISOString().replaceAll(':', '-') + '.bak';
		const backupHandle = await open(backup, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
		try {
			await backupHandle.writeFile(existing, 'utf8');
			await backupHandle.sync();
		} finally {
			await backupHandle.close();
		}
	}
	const temporary = path + '.' + randomUUID() + '.tmp';
	const handle = await open(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
	try {
		await handle.writeFile(JSON.stringify(value, null, 2) + '\n', 'utf8');
		await handle.sync();
	} catch (error) {
		await handle.close();
		await rm(temporary, { force: true });
		throw error;
	}
	await handle.close();
	try {
		const beforeReplace = await readFile(path, 'utf8').catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error));
		if (beforeReplace !== expectedSource) throw fail(t('{agent} 设置在配置期间已被其他程序修改；刷新后重试', { agent: name }), 409, 'agent_config_changed');
		await rename(temporary, path);
	} catch (error) {
		await rm(temporary, { force: true });
		throw error;
	}
}

function publicWriter(agentId, writer, config) {
	const providers = atPath(config, writer.providersPath);
	const selectedModel = atPath(config, writer.selectedModelPath) ?? {};
	const activeModel = selectedModel[writer.selectedModelNameField];
	let activeBaseUrl = '';
	try {
		activeBaseUrl = normalizedBaseUrl(selectedModel[writer.selectedModelBaseUrlField] ?? '');
	} catch {
		// No default provider has been selected yet.
	}
	return {
		id: agentId,
		managed: false,
		modelConfig: { file: writer.configFile, path: writer.providersPath },
		services: (Array.isArray(providers) ? providers : []).flatMap((provider) => {
			if (!provider || typeof provider !== 'object' || typeof provider[writer.baseUrlField] !== 'string') return [];
			const baseUrl = normalizedBaseUrl(provider[writer.baseUrlField]);
			const protocol = Object.entries(writer.protocols).find(([, wireApi]) => wireApi === provider[writer.protocolField])?.[0];
			return protocol ? [{
				baseUrl,
				model: baseUrl === activeBaseUrl && typeof activeModel === 'string' ? activeModel : provider[writer.providerIdField],
				protocol,
				default: baseUrl === activeBaseUrl,
			}] : [];
		}),
	};
}

/** Configures an unmanaged ACP agent through its declared native settings writer. */
export class AgentModelSettings {
	constructor({ home = homedir(), fetch: fetchImpl = globalThis.fetch } = {}) {
		this.home = home;
		this.fetch = fetchImpl;
	}

	#path(writer) {
		return join(this.home, writer.configFile.replace(/^~\//u, ''));
	}

	supports(agentId) {
		return Object.hasOwn(writers, agentId);
	}

	async list() {
		return Promise.all(Object.entries(writers).map(async ([id, writer]) => publicWriter(id, writer, await readJson(this.#path(writer), writerName(writer)))));
	}

	async setModel({ agentId, name, baseUrl: baseAddress, apiKey, protocol: askedProtocol, model: modelId }, { signal } = {}) {
		const writer = writers[agentId];
		if (!writer) throw fail(t('这个 ACP Agent 没有可用的模型配置适配器'), 404, 'agent_writer_unavailable');
		const nameForApproval = writerName(writer);
		const baseUrl = normalizedBaseUrl(baseAddress);
		const model = text(modelId);
		const label = text(name) || new URL(baseUrl).host;
		const key = text(apiKey);
		if (!model || model.length > 256 || /[\p{Cc}\p{Cf}]/u.test(model + label + key)
			|| label.length > 120 || (key && [model, label, baseUrl].some((value) => value.includes(key)))) {
			throw fail(t('模型名、服务名或 API Key 格式不正确'));
		}
		const protocols = Object.keys(writer.protocols);
		const candidates = askedProtocol ? [askedProtocol] : protocols;
		if (candidates.some((item) => !protocols.includes(item))) throw fail(t('{agent} 不支持这个模型接口协议', { agent: nameForApproval }));
		const timeout = AbortSignal.timeout(25_000);
		const fetchImpl = (url, options) => this.fetch(url, {
			...options,
			signal: AbortSignal.any([options?.signal, timeout, ...(signal ? [signal] : [])]),
		});
		const path = this.#path(writer);
		const { config: current, source: expectedSource } = await readJsonSnapshot(path, nameForApproval);
		const providers = atPath(current, writer.providersPath);
		if (providers !== undefined && !Array.isArray(providers)) throw fail(t('{agent} 的供应商配置格式不符合预期；没有改动它', { agent: nameForApproval }), 409, 'invalid_agent_config');
		const entries = Array.isArray(providers) ? providers : [];
		const previousIndex = entries.findIndex((entry) => {
			try { return normalizedBaseUrl(entry?.[writer.baseUrlField] ?? '') === baseUrl; } catch { return false; }
		});
		const previous = previousIndex >= 0 ? entries[previousIndex] : null;
		const envKey = previous?.[writer.keyReferenceField] || environmentKey(baseUrl, writer);
		const effectiveKey = key || text(current[writer.keyValuesPath]?.[envKey]);
		if (!effectiveKey) throw fail(t('需要提供这个服务的 API Key'));
		const tested = await Promise.all(candidates.map(async (protocol) => ({
			protocol,
			result: await testProtocol({ baseUrl, apiKey: effectiveKey }, protocol, model, fetchImpl),
		})));
		if (signal?.aborted) throw fail(t('模型配置请求已取消，没有改动 {agent} 设置', { agent: nameForApproval }), 409, 'aborted');
		const accepted = tested.find(({ result }) => result.ok);
		if (!accepted) {
			const cause = tested.map(({ protocol, result }) => protocol + ': ' + (result.why ?? result.code)).join('；');
			throw fail(t('模型试调失败，没有改 {agent} 配置：{cause}', { agent: nameForApproval, cause }), 502, tested.some(({ result }) => result.code === 'unauthorized') ? 'unauthorized' : 'endpoint_unsupported');
		}

		const id = previous?.[writer.providerIdField] || providerId(baseUrl);
		const provider = {
			...previous,
			[writer.providerIdField]: id,
			[writer.providerNameField]: label,
			[writer.baseUrlField]: baseUrl,
			[writer.protocolField]: writer.protocols[accepted.protocol],
			[writer.keyReferenceField]: envKey,
		};
		const next = structuredClone(current);
		const updated = previousIndex >= 0
			? entries.map((entry, index) => index === previousIndex ? provider : entry)
			: [...entries, provider];
		putAtPath(next, writer.providersPath, updated);
		next[writer.keyValuesPath] = { ...(next[writer.keyValuesPath] ?? {}), [envKey]: effectiveKey };
		const selectedModel = atPath(next, writer.selectedModelPath);
		putAtPath(next, writer.selectedModelPath, {
			...(selectedModel && typeof selectedModel === 'object' && !Array.isArray(selectedModel) ? selectedModel : {}),
			[writer.selectedModelNameField]: model,
			[writer.selectedModelBaseUrlField]: baseUrl,
		});
		await writeAtomic(path, next, expectedSource, nameForApproval);
		return {
			agent: agentId,
			wrote: previous ? 'replaced' : 'appended',
			file: writer.configFile,
			providersPath: writer.providersPath,
			model,
			verifiedModel: accepted.result.model ?? model,
			protocol: accepted.protocol,
			verified: true,
			...(previous ? { existing: id } : {}),
		};
	}
}

export const agentModelTools = [
	{
		name: 'agents.list',
		description: 'List model endpoints configured for unmanaged ACP agents, without API keys. Includes the config file and native provider path.',
		inputSchema: { type: 'object', properties: {}, additionalProperties: false },
	},
	{
		name: 'agents.set_model',
		description: 'Verify and configure a model for an unmanaged ACP agent using its declared native settings writer. The API key is written only to that agent config after local approval.',
		inputSchema: {
			type: 'object',
			properties: {
				agentId: { type: 'string', enum: Object.keys(writers) },
				name: { type: 'string', maxLength: 120 },
				baseUrl: { type: 'string', minLength: 1, maxLength: 2048 },
				apiKey: { type: 'string', minLength: 1, maxLength: 4096 },
				protocol: { type: 'string', enum: [...new Set(Object.values(writers).flatMap((writer) => Object.keys(writer.protocols)))] },
				model: { type: 'string', minLength: 1, maxLength: 256 },
			},
			required: ['agentId', 'baseUrl', 'model'],
			additionalProperties: false,
		},
	},
];
