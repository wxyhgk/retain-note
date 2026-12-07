/**
 * A conversation as the main side sees it (its capabilities: 改装's card, a rule extension's CSV; its routes: 改装's
 * 撤销): only this, each a promise, so that once the AI has a process of its own it can be asked across it
 * (docs/plans/agent-process.md). The AI side's own capabilities have the conversation itself (`context.session`).
 * @typedef {object} ConversationHandle
 * @property {string} id
 * @property {string | null} page the folder its files are kept in (chats/<id>/)
 * @property {(id: string) => Promise<any | null>} item one of its items
 * @property {(path: string) => Promise<boolean>} uploaded whether the author attached the file at `path` in it
 * @property {(item: object) => Promise<void>} addItem
 * @property {(item: object) => Promise<void>} putItem one of its items, changed
 */

/**
 * @param {import('@blog/agents/agent-session.mjs').AgentSession} session
 * @returns {ConversationHandle}
 */
export function conversationHandle(session) {
	return {
		id: session.id,
		get page() {
			return session.page ?? null;
		},
		item: async (id) => session.item(id) ?? null,
		uploaded: async (path) => session.items.some((entry) => entry.kind === 'user' && entry.files?.includes(path)),
		addItem: async (item) => {
			session.addItem(item);
		},
		putItem: async (item) => {
			session.putItem(item);
		},
	};
}
