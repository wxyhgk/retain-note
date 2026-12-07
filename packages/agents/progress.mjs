// @ts-check

import { AUTOMATION_VIA, splitQuiet } from './quiet.mjs';

/**
 * Where a conversation is, for its line in the list (the shell's chat list says 等你批准, 等你回答, 失败, 做完了没看
 * by it, for conversations not open too): what it waits for the author to answer while it works, and how its last turn
 * ended and when. Read from its items' end back to what began the turn going on: a conversation of thousands of items
 * costs a few steps.
 *
 * Of the last turn too, so that the page does not call the author for what would not be told them (attention-notices.ts):
 * `automated`, begun by a scheduled task or an AI's own timer (its user item `via: 'automation'`:
 * automation-dispatch.mjs), told of by the task itself (消息: automation-notices.mjs); `quiet`, its answer one of nothing
 * worth telling (begun with [quiet], or marked so: quiet.mjs). Each only when so (records before them: neither).
 */

/** @typedef {NonNullable<import('@blog/agent-protocol/conversation.ts').Conversation['lastTurn']>} LastTurn */

/**
 * @param {import('@blog/agent-protocol/conversation.ts').ConversationItem[] | null | undefined} items
 * @param {{ running?: boolean }} [options] `running`: it is at work (what it asks is waited for only then; one kept,
 *   its agent gone, waits for nothing however it was left)
 * @returns {{ waiting: 'permission' | 'question' | null, lastTurn: LastTurn | null }}
 */
export function progressOf(items, { running = false } = {}) {
	/** @type {'permission' | 'question' | null} */
	let waiting = null;
	/** @type {LastTurn | null} */
	let lastTurn = null;
	/** The turn's last words (the first met going back), whose start says whether it was quiet. */
	let said = null;
	const records = items ?? [];
	for (let at = records.length - 1; at >= 0; at -= 1) {
		const item = records[at];
		if (running && !waiting) {
			if (item.kind === 'permission' && item.chosen == null) waiting = 'permission';
			else if (item.kind === 'question' && item.answer == null) waiting = 'question';
		}
		if (!said && item.kind === 'message' && String(item.text ?? '').trim()) said = item;
		if (item.kind === 'user' && !item.steer) {
			const turn = item.turn;
			const quiet = said?.kind === 'message' && (typeof said.quiet === 'number' || splitQuiet(said.text).quiet);
			lastTurn = turn
				? { ended: turn.ended ?? null, endedAt: typeof turn.endedAt === 'number' ? turn.endedAt : null, ...(item.via === AUTOMATION_VIA ? { automated: /** @type {const} */ (true) } : {}), ...(quiet ? { quiet: /** @type {const} */ (true) } : {}) }
				: null;
			break;
		}
	}
	return { waiting, lastTurn };
}
