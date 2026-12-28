import { t } from '@blog/i18n/index.mjs';
import { letWrite } from '../ai/note-tools.mjs';
import { refuse } from '../api.mjs';

/**
 * Whether an AI of the panel may write a note now: asked by its RetainNote MCP before each write, with the
 * conversation's token, and answered once the author has (ai/note-tools.mjs says when they are asked).
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'conversations' | 'delegationAccess' | 'isDesktopTurn'>} retainnote
 */
export function noteToolRoutes(api, { conversations, delegationAccess, isDesktopTurn }) {
	api.post('/note-tools/allow', async ({ request, response, json }) => {
		if (request.headers['x-retainnote-remote']) throw refuse(403, t('只能由这台电脑上的 AI 写笔记'));
		const body = (await json()) ?? {};
		if (!delegationAccess?.verify(body.conversation, request.headers['x-retainnote-delegation-token'])) throw refuse(403, t('对话的令牌不对，或者不是这个对话的'));
		const session = conversations.get(body.conversation);
		const gone = new AbortController();
		response.once('close', () => {
			if (!response.writableEnded) gone.abort();
		});
		await letWrite(session, { name: body.name, args: body.arguments ?? {}, atDesk: () => Boolean(isDesktopTurn?.(session)), signal: gone.signal });
		return { allowed: true };
	});
}
