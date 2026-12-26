import { remotePackage } from '../capabilities/remote-package.mjs';

/**
 * The main side as the AI's process asks it (ai/main-side-client.mjs; docs/plans/agent-process.md): the capability
 * registry, the pages read, 代码仓库, 待看. `ai` asks the AI's process back (rpc.mjs's client): a capability of its run
 * there, a call's context found there by its reference (ai/remote-registry.mjs).
 * @param {{
 *   capabilities: import('../capabilities/registry.mjs').CapabilityRegistry,
 *   appearanceSettings?: import('../appearance-settings.mjs').AppearanceSettings,
 *   articles: { list(): Promise<any[]>, read(slug: string): Promise<any>, readMacros(slug: string): Promise<any> },
 *   repositories: { list(): Promise<any[]> },
 *   toReview: { touched(slug: string, change: object): Promise<unknown>, undone(slug: string, paths: string[]): Promise<unknown> } | null,
 *   ai: ReturnType<typeof import('../rpc.mjs').rpcClient>,
 * }} main
 */
export function mainSideMethods({ capabilities, articles, repositories, toReview, ai, appearanceSettings }) {
	/** The AI's packages registered here, each by its id: taken away before one is registered again. */
	const registered = new Map();
	const run = {
		execute: (operation, input, context) => ai.callWith('capability.execute', [operation, input, crossingOf(context)], { signal: context?.signal }),
		select: (packageId, path, value) => ai.call('capability.select', packageId, path, value),
		input: (packageId, path, value) => ai.call('capability.input', packageId, path, value),
	};
	/** A call's context, as the AI's process sent it (`crossing`), for the registry and the main side's capabilities. */
	const contextOf = (crossing, signal) => crossing && {
		crossing,
		desktop: crossing.desktop,
		readOnly: crossing.readOnly,
		signal,
		conversation: crossing.conversation ? remoteConversation(ai, crossing.conversation) : null,
		// Whether it may still write once the author said yes: asked of the conversation, in the AI's process.
		canWrite: () => ai.callWith('context.canWrite', [crossing], { signal }),
	};
	return {
		'appearance.changed': () => appearanceSettings?.refresh(),
		'capabilities.register': (described) => {
			registered.get(described.id)?.();
			registered.set(described.id, capabilities.register(remotePackage(described, run), 'ai-process'));
		},
		'capabilities.unregister': (id) => {
			registered.get(id)?.();
			registered.delete(id);
		},
		'capabilities.list': () => capabilities.list(),
		'capabilities.listControls': (path, options) => capabilities.listControls(path, options),
		'capabilities.controlStateOperations': () => [...capabilities.controlStateOperations()],
		'capabilities.packages': () => capabilities.packages(),
		'capabilities.invoke': (id, args, options, crossing, { signal }) => capabilities.invoke(id, args, contextOf(crossing, signal), options),
		'capabilities.readControl': (path, options, crossing, { signal }) => capabilities.readControl(path, contextOf(crossing, signal), options),
		'capabilities.writeControl': (path, value, options, crossing, { signal }) => capabilities.writeControl(path, value, contextOf(crossing, signal), options),
		'articles.list': () => articles.list(),
		'articles.read': (slug) => articles.read(slug),
		'articles.readMacros': (slug) => articles.readMacros(slug),
		'repositories.list': () => repositories.list(),
		'toReview.touched': (slug, change) => toReview?.touched(slug, change),
		'toReview.undone': (slug, paths) => toReview?.undone(slug, paths),
	};
}

/**
 * What crosses to the AI's process of a context: the one it sent (its reference with it), or one made here (改装's MCP
 * tools: its conversation, whether the author began the turn here).
 */
export function crossingOf(context) {
	if (!context) return null;
	if (context.crossing) return context.crossing;
	const conversation = context.conversation ? { id: context.conversation.id, page: context.conversation.page ?? null } : null;
	return { ref: null, conversation, desktop: context.desktop === true, readOnly: context.readOnly === true };
}

/**
 * A conversation of the AI's process, as the main side's capabilities and routes see it (ai/conversation-handle.mjs).
 * @param {ReturnType<typeof import('../rpc.mjs').rpcClient>} ai
 * @param {{ id: string, page?: string | null }} conversation
 * @returns {import('../ai/conversation-handle.mjs').ConversationHandle}
 */
export function remoteConversation(ai, { id, page = null }) {
	return {
		id,
		page,
		item: (itemId) => ai.call('conversation.item', id, itemId),
		uploaded: (path) => ai.call('conversation.uploaded', id, path),
		addItem: (item) => ai.call('conversation.addItem', id, item),
		putItem: (item) => ai.call('conversation.putItem', id, item),
	};
}
