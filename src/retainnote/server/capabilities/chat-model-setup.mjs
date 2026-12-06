import { t } from '@blog/i18n/index.mjs';
import { KINDS, PROTOCOLS, protocolName } from '../ai/ai-services.mjs';
import { chatModelEndpoints } from '../ai/service-probe.mjs';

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

export const agentModelList = {
	description: 'List model services for unmanaged ACP agents. Results omit API keys and include each agent native config file and provider path.',
	access: 'read',
	inputSchema: { type: 'object', properties: {}, additionalProperties: false },
};

export const agentModelSet = {
	description: 'Verify and configure a model endpoint for an unmanaged ACP agent using its declared native settings writer. The local approval happens before the API is tested or the config is written. Qwen Code is currently supported.',
	access: 'write',
	permission: 'confirm',
	inputSchema: {
		type: 'object',
		properties: {
			agentId: { type: 'string', enum: ['qwen-code'] },
			name: { type: 'string', maxLength: 120 },
			baseUrl: { type: 'string', minLength: 1, maxLength: 2048 },
			apiKey: { type: 'string', minLength: 1, maxLength: 4096 },
			protocol: { type: 'string', enum: ['chat', 'responses'] },
			model: { type: 'string', minLength: 1, maxLength: 256 },
		},
		required: ['agentId', 'baseUrl', 'model'],
		additionalProperties: false,
	},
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

export function mayConfigureChatModels(session, desktop) {
	return Boolean(desktop && session?.state === 'running' && !session.delegatedFrom && !session.readOnly);
}
