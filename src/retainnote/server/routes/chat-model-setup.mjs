import { conversationHandle } from '../ai/conversation-handle.mjs';
import { t } from '@blog/i18n/index.mjs';
import { refuse } from '../api.mjs';
import { AGENT_MODEL_LIST, AGENT_MODEL_SET, CHAT_MODEL_SETUP, CHAT_MODEL_TOOL, mayConfigureChatModels } from '../ai/chat-model-setup.mjs';
import { CapabilityError } from '../capabilities/registry.mjs';

/**
 * ACP Agents get just this confirmed write; the ordinary MCP control tree remains read-only.
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'conversations' | 'delegationAccess' | 'capabilities' | 'isDesktopTurn'>} retainnote
 */
export function chatModelSetupRoutes(api, { conversations, delegationAccess, capabilities, isDesktopTurn }) {
	api.post('/chat-model-setup', async ({ request, response, json }) => {
		if (request.headers['x-retainnote-remote']) throw refuse(403, t('只能从本机对话配置模型服务'));
		const body = await json();
		const token = request.headers['x-retainnote-delegation-token'];
		if (!delegationAccess?.verify(body?.conversation, token)) throw refuse(403, t('对话的令牌不对，或者不是这个对话的'));
		const session = conversations.get(body.conversation);
		const operation = (body.name ?? CHAT_MODEL_TOOL) === CHAT_MODEL_TOOL ? CHAT_MODEL_SETUP
			: body.name === 'agents.list' ? AGENT_MODEL_LIST
				: body.name === 'agents.set_model' ? AGENT_MODEL_SET
					: null;
		if (!operation) throw refuse(404, t('没有这个模型配置操作'));
		const canWriteChatModels = () => mayConfigureChatModels(session, isDesktopTurn?.(session));
		if (operation !== AGENT_MODEL_LIST && !canWriteChatModels()) throw refuse(403, t('当前对话不能配置模型服务'));
		const gone = new AbortController();
		response.once('close', () => {
			if (!response.writableEnded) gone.abort();
		});
		try {
			return await capabilities.invoke(operation, body.arguments ?? {}, {
				session,
				conversation: conversationHandle(session),
				signal: gone.signal,
				canWrite: canWriteChatModels,
				canWriteChatModels,
				requestApproval: (asked) => session.askAuthor(asked, gone.signal),
			});
		} catch (error) {
			if (error instanceof CapabilityError) error.statusCode = { denied: 403, unavailable: 404, invalid_input: 400, aborted: 409 }[error.code] ?? 400;
			throw error;
		}
	});
}
