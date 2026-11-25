/**
 * Where a conversation is, for its line in the list (the shell's chat list says 等你批准, 等你回答, 失败, 做完了没看
 * by it, for conversations not open too): what it waits for the author to answer while it works, and how its last turn
 * ended and when. Read from its items' end back to what began the turn going on: a conversation of thousands of items
 * costs a few steps.
 */

/**
 * @param {Array<Record<string, any>>} items
 * @param {{ running?: boolean }} [options] `running`: it is at work (what it asks is waited for only then; one kept,
 *   its agent gone, waits for nothing however it was left)
 * @returns {{ waiting: 'permission' | 'question' | null, lastTurn: { ended: 'done' | 'stopped' | 'failed' | null, endedAt: number | null } | null }}
 */
export function progressOf(items, { running = false } = {}) {
	let waiting = null;
	let lastTurn = null;
	for (let at = (items?.length ?? 0) - 1; at >= 0; at -= 1) {
		const item = items[at];
		if (running && !waiting) {
			if (item.kind === 'permission' && item.chosen == null) waiting = 'permission';
			else if (item.kind === 'question' && item.answer == null) waiting = 'question';
		}
		if (item.kind === 'user' && !item.steer) {
			const turn = item.turn;
			lastTurn = turn ? { ended: turn.ended ?? null, endedAt: typeof turn.endedAt === 'number' ? turn.endedAt : null } : null;
			break;
		}
	}
	return { waiting, lastTurn };
}
