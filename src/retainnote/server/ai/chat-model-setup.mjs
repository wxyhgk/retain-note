import { t } from '@blog/i18n/index.mjs';
import { KINDS, PROTOCOLS, protocolName } from './ai-services.mjs';
import { chatModelEndpoints } from './service-probe.mjs';
import { agentModelTools } from './agent-model-settings.mjs';

/**
 * Setting models up by an AI: the settings capability's operations for it (configure_chat_model, agents.list,
 * agents.set_model), how each is asked of the author, and who may. Given to the settings capability
 * (capabilities/settings.mjs's `modelSetup`) by ai/assemble.mjs; the MCP's tools take their descriptions from here too.
 */

export const CHAT_MODEL_SETUP = 'settings.configure_chat_model';
export const CHAT_MODEL_TOOL = 'configure_chat_model';
export const AGENT_MODEL_LIST = 'settings.agents_list';
export const AGENT_MODEL_SET = 'settings.agents_set_model';

export const chatModelSetup = {
	description: 'Configure a user-requested model service for RetainNote-managed Pi, OpenCode, Claude Code or Codex. These are the four managed Harnesses. Other ACP agents have their own settings; use agents.list and agents.set_model to inspect or configure a declared adapter such as Qwen Code. Omit kind to target all compatible managed Harnesses, omit protocol for automatic detection, and omit model to select one from the provider catalog. Local approval covers short test requests and saving compatible bindings. Specify kind, protocol and model together to save a known single binding without probing. Set setDefault only if requested.',
	access: 'write',
	permission: 'confirm',
	inputSchema: {
		type: 'object',
		properties: {
			kind: { type: 'string', enum: [...KINDS], description: 'Optional. RetainNote manages these four Harnesses: Pi, OpenCode, Claude Code and Codex. For ACP agents such as Qwen Code use agents.set_model.' },
			name: { type: 'string', minLength: 1, maxLength: 120 },
			baseUrl: { type: 'string', minLength: 1, maxLength: 2048, description: 'API base URL, without /models or /chat/completions.' },
			anthropicUrl: { type: 'string', minLength: 1, maxLength: 2048, description: 'Optional Anthropic API base on the same origin when the provider uses a different path.' },
			apiKey: { type: 'string', minLength: 1, maxLength: 4096, description: 'Key for this endpoint, supplied by the user. Never repeat it in a reply.' },
			protocol: { type: 'string', enum: [...PROTOCOLS] },
			keyStyle: { type: 'string', enum: ['bearer', 'x-api-key'], description: 'Anthropic auth style. Defaults to x-api-key for Anthropic.' },
			model: { type: 'string', minLength: 1, maxLength: 256 },
			contextWindow: { type: 'integer', minimum: 1, maximum: 100_000_000, description: 'Optional explicit context size for Pi or OpenCode.' },
			maxOutputTokens: { type: 'integer', minimum: 1, maximum: 100_000_000, description: 'Optional explicit maximum output for Pi or OpenCode. Never infer it from the context limit.' },
			setDefault: { type: 'boolean' },
		},
		required: ['name', 'baseUrl'],
		additionalProperties: false,
	},
};

const [agentListTool, agentSetTool] = agentModelTools;
export const agentModelList = {
	description: agentListTool.description,
	access: 'read',
	inputSchema: agentListTool.inputSchema,
};

export const agentModelSet = {
	description: agentSetTool.description,
	access: 'write',
	permission: 'confirm',
	inputSchema: agentSetTool.inputSchema,
};

export function agentModelApproval(args) {
	const writer = String(args.agentId ?? '');
	const protocol = args.protocol === 'responses' ? 'Responses' : args.protocol === 'chat' ? 'Chat Completions' : t('自动识别');
	return t('配置 {agent}：{model} · {protocol}（{baseUrl}）', {
		agent: writer,
		model: String(args.model ?? '').slice(0, 200),
		protocol,
		baseUrl: String(args.baseUrl ?? '').slice(0, 500),
	});
}

export function chatModelApproval(args) {
	const clean = (value) => {
		const text = String(value ?? '');
		const key = args.apiKey?.trim();
		return (key ? text.replaceAll(key, '[redacted]') : text).replace(/[\p{Cc}\p{Cf}]/gu, ' ');
	};
	const { base, anthropic } = chatModelEndpoints(args);
	const address = [base.href, anthropic?.href].filter(Boolean).map(clean).join(' / ');
	const details = {
		agent: args.kind ?? 'Pi / OpenCode / Claude Code / Codex',
		service: clean(args.name),
		model: args.model ? clean(args.model) : t('从供应商目录选择'),
		protocol: args.protocol ? protocolName(args.protocol) : t('自动识别协议'),
		address,
	};
	if (!args.kind || !args.protocol || !args.model) {
		return args.setDefault
			? t('向 {address} 发送短试调，为通过的 {agent} 保存并设为新对话默认：{service} · {model}（{protocol}）', details)
			: t('向 {address} 发送短试调，为通过的 {agent} 保存：{service} · {model}（{protocol}）', details);
	}
	return args.setDefault
		? t('为 {agent} 保存并设为新对话默认：{service} · {model}（{protocol}，{address}）', details)
		: t('为 {agent} 保存模型服务：{service} · {model}（{protocol}，{address}）', details);
}

/**
 * The settings capability's nodes and operations that set models up (capabilities/settings.mjs's `modelSetup`): the
 * services' (`aiServices`: 设置 › AI › 服务), and the ACP agents' own (`agentModelSettings`); either left out, its none.
 * @param {{
 *   aiServices?: import('./ai-services.mjs').AiServices | null,
 *   agentModelSettings?: import('./agent-model-settings.mjs').AgentModelSettings | null,
 *   unmanagedModelAgents?: (() => Promise<object[]>) | null,
 * }} services
 */
export function modelSetupOperations({ aiServices = null, agentModelSettings = null, unmanagedModelAgents = null }) {
	return {
		nodes: {
			...(aiServices && { '/settings/configure-chat-model': { action: 'configure_chat_model' } }),
			...(agentModelSettings && { '/settings/agents': { action: 'agents_list' }, '/settings/agent-model': { action: 'agents_set_model' } }),
		},
		operations: {
			...(aiServices && {
				configure_chat_model: {
					...chatModelSetup,
					async execute(input, context) {
						const unmanagedAgents = !input.kind && unmanagedModelAgents ? await unmanagedModelAgents() : [];
						const result = await aiServices.configureModel(input, context?.canWriteChatModels, context?.signal);
						return { ...result, ...(unmanagedAgents.length ? { unmanagedAgents } : {}) };
					},
				},
			}),
			...(agentModelSettings ? {
				agents_list: {
					...agentModelList,
					async execute() {
						return { agents: await agentModelSettings.list() };
					},
				},
				agents_set_model: {
					...agentModelSet,
					async execute(input, context) {
						if (context?.canWriteChatModels?.() !== true) throw Object.assign(new Error(t('当前对话不能配置模型服务')), { statusCode: 403 });
						return agentModelSettings.setModel(input, { signal: context?.signal });
					},
				},
			} : {}),
		},
	};
}

export function mayConfigureChatModels(session, desktop) {
	return Boolean(desktop && session?.state === 'running' && !session.delegatedFrom && !session.readOnly);
}
