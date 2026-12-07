import { randomUUID } from 'node:crypto';

import { packageRunner } from '../capabilities/remote-package.mjs';
import { conversationHandle } from './conversation-handle.mjs';

/**
 * The capability registry as the AI's process has it (docs/plans/agent-process.md): the main side's, asked across
 * processes. What the AI registers (its own capabilities) runs here and is described there (remote-package.mjs).
 *
 * A call's context (pi's: its conversation, whether the author began the turn here, its 允许/拒绝 card) cannot cross:
 * it is kept here while the call goes on, and the main side is told what it needs of it (`describe`) and a reference
 * to it (`ref`); asked back (whether the author lets it, whether it may still write, an AI capability run), the context
 * is found by its reference. A context the main side made (改装's MCP tools) is made here again from its conversation.
 */

/**
 * The contexts of the calls going on from here.
 * @param {{ conversations: { get(id: string): any } }} where where a conversation is found
 */
export function callContexts({ conversations }) {
	const live = new Map();
	return {
		/** `context` kept while `work(described)` goes on; `described` is what crosses. */
		async around(context, work) {
			if (!context) return work(null);
			const ref = randomUUID();
			live.set(ref, context);
			try {
				return await work(this.describe(context, ref));
			} finally {
				live.delete(ref);
			}
		},
		/** What the main side is told of a context: its reference, its conversation, what it may do. */
		describe(context, ref = null) {
			const conversation = context.conversation ?? (context.session ? conversationHandle(context.session) : null);
			return {
				ref,
				conversation: conversation ? { id: conversation.id, page: conversation.page ?? null } : null,
				desktop: context.desktop === true,
				readOnly: context.readOnly === true,
			};
		},
		/**
		 * A context described, as the AI's code needs it: the one kept, or one made of its conversation (a context the main
		 * side made: its 允许/拒绝 card is the conversation's).
		 */
		resolve(described, signal) {
			if (!described) return undefined;
			const kept = described.ref ? live.get(described.ref) : null;
			if (kept) return { ...kept, ...(signal ? { signal } : {}) };
			if (!described.conversation) return { desktop: described.desktop, readOnly: described.readOnly, signal };
			const session = conversations.get(described.conversation.id);
			return {
				session,
				conversation: conversationHandle(session),
				desktop: described.desktop,
				readOnly: described.readOnly,
				signal,
				requestApproval: (asked) => session.askAuthor(asked, signal),
			};
		},
	};
}

/**
 * The registry, the main side's (`main`: rpc.mjs's client of it), as CapabilityRegistry's callers use it: each answer
 * a promise. `contexts`: callContexts().
 */
export function remoteRegistry(main, contexts) {
	const runner = packageRunner();
	/** What this process registered, described: registered again with a main side started again. */
	const described = new Map();
	const disposers = new Map();
	const call = (name, args, context) => contexts.around(context, (crossing) => main.callWith(name, [...args, crossing], { signal: context?.signal }));
	return {
		runner,
		/** The packages registered here, registered with the main side again (one started again knows none of them). */
		async registerAgain() {
			for (const package_ of described.values()) await main.call('capabilities.register', package_);
		},
		register(definition) {
			const package_ = runner.add(definition);
			described.set(definition.id, package_);
			const registered = main.call('capabilities.register', package_);
			disposers.set(definition.id, registered);
			void registered.catch(() => {});
			const dispose = () => {
				described.delete(definition.id);
				runner.remove(definition.id);
				void main.call('capabilities.unregister', definition.id).catch(() => {});
				return true;
			};
			dispose.drain = async () => {};
			dispose.registered = registered;
			return dispose;
		},
		list: () => main.call('capabilities.list'),
		listControls: (path, options) => main.call('capabilities.listControls', path, options ?? {}),
		controlStateOperations: async () => new Set(await main.call('capabilities.controlStateOperations')),
		packages: () => main.call('capabilities.packages'),
		invoke: (id, args, context, options) => call('capabilities.invoke', [id, args ?? {}, options ?? {}], context),
		readControl: (path, context, options) => call('capabilities.readControl', [path, options ?? {}], context),
		writeControl: (path, value, context, options) => call('capabilities.writeControl', [path, value, options ?? {}], context),
	};
}
