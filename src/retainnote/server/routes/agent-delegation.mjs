import { randomUUID } from 'node:crypto';

import { t } from '@blog/i18n/index.mjs';
import { refuse, reply } from '../api.mjs';

/**
 * The delegated tasks beyond what the panel shows of them (conversations.mjs): one tried again (重试), and the delegation
 * tools of the AIs that have them by the RetainNote MCP (bin/retainnote-mcp.mjs), the same as pi's.
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'conversations' | 'delegations' | 'panel'> & { delegationAccess?: import('../ai/delegation-access.mjs').DelegationAccess | null, delegationToolsFor?: ((session: any, options?: { readOnly?: boolean }) => Promise<any[]>) | null }} retainnote
 */
export function agentDelegationRoutes(api, { conversations, delegations = null, panel, delegationAccess = null, delegationToolsFor = null }) {
	/**
	 * A task that failed, was stopped or cut off, tried again (重试 on its card): the same task, AI, model, reading only or
	 * not and context, a new task (`retryOf` the old, which gets `retriedBy`); the limits, a paid AI's 同意 and the chain's
	 * rules as for any. From this computer only.
	 */
	api.post('/conversations/:id/delegations/:taskId/retry', async ({ params, request }) => {
		if (!delegations) throw refuse(503, t('委派任务暂不可用'));
		if (request.headers['x-retainnote-remote']) throw refuse(403, t('只能在这台电脑上重试委派任务'));
		const old = await delegations.get(params.taskId, params.id);
		if (!old) throw refuse(404, t('没有这个委派任务'));
		const agent = (await panel.agents()).find((candidate) => candidate.id === old.agentId);
		if (!agent) throw refuse(404, t('没有能在面板里用的 AI「{id}」', { id: old.agentId }));
		const parent = await conversations.find(params.id);
		return reply(201, await delegations.retry(params.taskId, params.id, { parentSession: parent, agent }));
	});
	/**
	 * The delegation tools of an AI that has them by the RetainNote MCP (bin/retainnote-mcp.mjs), the same as pi's
	 * (delegation-tools.mjs): its conversation named, with that conversation's token (delegation-access.mjs, in the
	 * header); called only while that conversation is at work, delegating only in a turn that may (the author's at the
	 * desktop, a 子 AI's at its task). From this computer only.
	 */
	const delegating = async (request, body) => {
		if (!delegations || !delegationAccess || !delegationToolsFor) throw refuse(503, t('委派任务暂不可用'));
		if (request.headers['x-retainnote-remote']) throw refuse(403, t('只能在这台电脑上委派'));
		const token = request.headers['x-retainnote-delegation-token'];
		const id = body?.conversation;
		if (!delegationAccess.verify(id, typeof token === 'string' ? token : '')) throw refuse(403, t('委派令牌不对，或者不是这个对话的'));
		return id;
	};
	// Listed as its agent starts (a conversation made ready beforehand is not among those going on yet): only what they are.
	api.post('/agent-delegation/tools', async ({ request, json }) => {
		const id = await delegating(request, await json());
		let session;
		try {
			session = conversations.get(id);
		} catch {
			session = { id };
		}
		const tools = await delegationToolsFor(session);
		return { tools: tools.map(({ name, description, parameters }) => ({ name, description, inputSchema: parameters })) };
	});
	api.post('/agent-delegation/call', async ({ request, response, json }) => {
		const body = await json();
		const session = conversations.get(await delegating(request, body));
		if (session.state !== 'running') throw refuse(409, t('这个对话现在没有在做事，不能用委派工具'));
		const tool = (await delegationToolsFor(session)).find((entry) => entry.name === body.name);
		if (!tool) throw refuse(404, t('没有这个委派工具：{name}', { name: String(body.name ?? '') }));
		// A status check waiting (waitMs): let go once the MCP is gone.
		const gone = new AbortController();
		response.once('close', () => {
			if (!response.writableEnded) gone.abort();
		});
		const result = await tool.execute(`mcp-${randomUUID()}`, body.arguments ?? {}, gone.signal);
		return { text: result.content.map((part) => part.text).join('\n'), details: result.details ?? null };
	});
}
