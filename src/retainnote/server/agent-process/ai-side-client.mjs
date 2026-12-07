import { crossingOf, remoteConversation } from './main-side-rpc.mjs';

/**
 * The AI side as the main side has it once the AI has a process of its own (docs/plans/agent-process.md): what
 * assembleAi returns for the main side (its AiSide), each asked of that process (`ai`: rpc.mjs's client of it;
 * ai/ai-side-rpc.mjs answers).
 * @param {ReturnType<typeof import('../rpc.mjs').rpcClient>} ai
 */
export function aiSideClient(ai) {
	return {
		/** Whether the author lets a capability be used: the registry asks this, the AI's process asks the author. */
		approveCapability: ({ id, access, args, context }) => ai.callWith('approveCapability', [{ id, access, args }, crossingOf(context)], { signal: context?.signal }),
		/**
		 * What the AI side tells the page among /events, `(data, name)` each. Followed again when the AI's process is started
		 * again (its stream ended): each follower told `conversation-list` then, as at the start.
		 */
		events: {
			subscribe(listener) {
				let stop = () => {};
				let closed = false;
				let timer = null;
				const open = () => {
					stop = ai.stream('events', [], ({ data, name }) => listener(data, name), () => {
						if (!closed) timer = setTimeout(open, 1000);
					});
				};
				open();
				return () => {
					closed = true;
					clearTimeout(timer);
					stop();
				};
			},
		},
		notify: (notice) => ai.call('notify', notice),
		/** A conversation as the main side's routes see it (改装's 撤销). */
		conversation: (id) => remoteConversation(ai, { id }),
		/** A conversation's turn, its token its own (the RetainNote MCP's 改装 tools); null when it is not. */
		async turnOf(id, token) {
			const found = await ai.call('turn.of', id, token);
			if (!found) return null;
			return {
				conversation: remoteConversation(ai, found),
				atDesk: () => ai.call('turn.atDesk', id, token),
				askAuthor: (asked, signal) => ai.callWith('turn.askAuthor', [id, token, asked], { signal }),
			};
		},
		pagesChanged: (changes) => ai.call('pagesChanged', changes),
		onPageStarted: () => void ai.call('onPageStarted').catch(() => {}),
	};
}
