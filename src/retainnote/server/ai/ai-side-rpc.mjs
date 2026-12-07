import { t } from '@blog/i18n/index.mjs';

import { conversationHandle } from './conversation-handle.mjs';

/**
 * The AI side as the main side asks it across processes (agent-process/ai-side-client.mjs; docs/plans/agent-process.md):
 * what assembleAi returns for the main side (its AiSide), its own capabilities run here (`registry`: remote-registry.mjs),
 * a call's context found by its reference (`contexts`).
 * @param {{
 *   ai: ReturnType<typeof import('./assemble.mjs').assembleAi>,
 *   registry: ReturnType<typeof import('./remote-registry.mjs').remoteRegistry>,
 *   contexts: ReturnType<typeof import('./remote-registry.mjs').callContexts>,
 *   pages: () => Promise<any[]>,
 * }} side
 */
export function aiSideMethods({ ai, registry, contexts, pages }) {
	const { conversations } = ai.parts;
	const handle = (id) => conversationHandle(conversations.get(id));
	return {
		methods: {
			approveCapability: (request, crossing, { signal }) => ai.approveCapability({ ...request, context: contexts.resolve(crossing, signal) }),
			'context.canWrite': async (crossing) => {
				const context = contexts.resolve(crossing);
				return context?.canWrite ? (await context.canWrite()) !== false : true;
			},
			'capability.execute': (operation, input, crossing, { signal }) => registry.runner.execute(operation, input, contexts.resolve(crossing, signal)),
			'capability.select': (packageId, path, value) => registry.runner.select(packageId, path, value),
			'capability.input': (packageId, path, value) => registry.runner.input(packageId, path, value),
			'conversation.describe': (id) => {
				const found = handle(id);
				return { id: found.id, page: found.page };
			},
			'conversation.item': (id, itemId) => handle(id).item(itemId),
			'conversation.uploaded': (id, path) => handle(id).uploaded(path),
			'conversation.addItem': (id, item) => handle(id).addItem(item),
			'conversation.putItem': (id, item) => handle(id).putItem(item),
			/** Whether `token` is the conversation's own (the RetainNote MCP's 改装 tools), and the conversation then. */
			'turn.of': (id, token) => {
				const turn = ai.turnOf(id, token);
				return turn ? { id: turn.conversation.id, page: turn.conversation.page } : null;
			},
			'turn.atDesk': (id, token) => ai.turnOf(id, token)?.atDesk() ?? false,
			'turn.askAuthor': (id, token, asked, { signal }) => {
				const turn = ai.turnOf(id, token);
				if (!turn) throw Object.assign(new Error(t('对话的令牌不对，或者不是这个对话的')), { statusCode: 403 });
				return turn.askAuthor(asked, signal);
			},
			notify: (notice) => ai.notify(notice),
			pagesChanged: (changes) => ai.pagesChanged(changes, pages),
			onPageStarted: () => ai.onPageStarted(),
		},
		streams: {
			/** What the AI side tells the page among the main side's /events: `{ data, name }` each. */
			events: (send) => ai.events.subscribe((data, name) => send({ data, name })),
		},
	};
}
