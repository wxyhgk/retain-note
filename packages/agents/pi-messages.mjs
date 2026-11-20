/**
 * What pi says to its model, mended where a service refuses it.
 *
 * Text an answer gave after one of its tool calls (said between two calls: 「我的命令老被截断，改用最短的命令查。」) is
 * kept by pi with its id from the Responses API (its textSignature: `{"v":1,"id":"rs_…","phase":"commentary"}`), and
 * sent back with it. opencode-go's Muse Spark refused every request after such an answer (400 「The request contains
 * invalid parameters」), compacted or not, for days; without that id, as plain text, it took it. Text before an
 * answer's calls, with its id, it takes: so only text after a call is sent without one.
 */

/** `messages` with the text after a tool call in each answer sent as plain text (its signature left out); as they were if none. */
export function plainTextAfterCalls(messages) {
	let changed = false;
	const mended = messages.map((message) => {
		if (message?.role !== 'assistant' || !Array.isArray(message.content)) return message;
		let called = false;
		let mendedHere = false;
		const content = message.content.map((part) => {
			if (part.type === 'toolCall') called = true;
			if (!called || part.type !== 'text' || !part.textSignature) return part;
			mendedHere = true;
			const { textSignature: _, ...plain } = part;
			return plain;
		});
		if (!mendedHere) return message;
		changed = true;
		return { ...message, content };
	});
	return changed ? mended : messages;
}
