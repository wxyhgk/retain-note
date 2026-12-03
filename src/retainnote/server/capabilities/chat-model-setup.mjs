import { t } from '@blog/i18n/index.mjs';
import { KINDS, PROTOCOLS, protocolName } from '../ai/ai-services.mjs';
import { CapabilityError } from './registry.mjs';

export const CHAT_MODEL_SETUP = 'settings.configure_chat_model';
export const CHAT_MODEL_TOOL = 'configure_chat_model';

export const chatModelSetup = {
	description: 'Add a user-requested model service to RetainNote for Pi, OpenCode, Claude Code or Codex. Use the exact endpoint, protocol and model ID provided by the user. Pass apiKey only if the user already provided it for this endpoint. Save after local approval. Set setDefault only if requested. Applies to new or restarted conversations; verification is a separate action.',
	access: 'write',
	permission: 'confirm',
	inputSchema: {
		type: 'object',
		properties: {
			kind: { type: 'string', enum: [...KINDS] },
			name: { type: 'string', minLength: 1, maxLength: 120 },
			baseUrl: { type: 'string', minLength: 1, maxLength: 2048, description: 'API base URL, without /models or /chat/completions.' },
			apiKey: { type: 'string', minLength: 1, maxLength: 4096, description: 'Key for this endpoint, supplied by the user. Never repeat it in a reply.' },
			protocol: { type: 'string', enum: [...PROTOCOLS] },
			keyStyle: { type: 'string', enum: ['bearer', 'x-api-key'], description: 'Anthropic auth style. Defaults to x-api-key for Anthropic.' },
			model: { type: 'string', minLength: 1, maxLength: 256 },
			contextWindow: { type: 'integer', minimum: 1, maximum: 100_000_000, description: 'Optional explicit context size for Pi or OpenCode.' },
			maxOutputTokens: { type: 'integer', minimum: 1, maximum: 100_000_000, description: 'Optional explicit maximum output for Pi or OpenCode. Never infer it from the context limit.' },
			setDefault: { type: 'boolean' },
		},
		required: ['kind', 'name', 'baseUrl', 'protocol', 'model'],
		additionalProperties: false,
	},
};

export function chatModelApproval(args) {
	const clean = (value) => {
		const text = String(value ?? '');
		const key = args.apiKey?.trim();
		return (key ? text.replaceAll(key, '[redacted]') : text).replace(/[\p{Cc}\p{Cf}]/gu, ' ');
	};
	let address;
	try {
		const url = new URL(args.baseUrl);
		if (url.username || url.password || url.search || url.hash || !['https:', 'http:'].includes(url.protocol)) throw new Error();
		address = url.href;
	} catch {
		throw new CapabilityError('invalid_input', t('模型服务地址必须为不含凭据、查询参数和片段的 HTTP 或 HTTPS 地址'));
	}
	const details = { agent: args.kind, service: clean(args.name), model: clean(args.model), protocol: protocolName(args.protocol), address: clean(address) };
	return args.setDefault
		? t('为 {agent} 保存并设为新对话默认：{service} · {model}（{protocol}，{address}）', details)
		: t('为 {agent} 保存模型服务：{service} · {model}（{protocol}，{address}）', details);
}

export function mayConfigureChatModels(session, desktop) {
	return Boolean(desktop && session?.state === 'running' && !session.delegatedFrom && !session.readOnly);
}
