import type { Conversation } from '@blog/agent-protocol/conversation.ts';

/**
 * How long each conversation of the left column has been at work, and how long its last turn took: what OpenChamber's
 * row shows beside its activity mark (components/session/SessionActivityDuration.tsx). The list of conversations says
 * only whether one is at work and when its turn ended, so the start is when this page first saw it at work (a page
 * opened in the middle of a turn counts from then); kept for this page only.
 */

const started = new Map<string, number>();
const took = new Map<string, number>();

/** The conversations as listed now: those begun at work since, timed; those stopped, how long they took kept. */
export function noteWork(chats: readonly Conversation[], now = Date.now()): void {
	for (const chat of chats) {
		const working = chat.state === 'running' || chat.state === 'starting';
		const start = started.get(chat.id);
		if (working && start === undefined) {
			started.set(chat.id, now);
			took.delete(chat.id);
		} else if (!working && start !== undefined) {
			started.delete(chat.id);
			const ended = chat.lastTurn?.endedAt ?? now;
			if (ended >= start) took.set(chat.id, ended - start);
		}
	}
}

/** When `id` was first seen at work (ms), while it is. */
export const workingSince = (id: string): number | undefined => started.get(id);
/** How long `id`'s last turn took, when this page saw it begin. */
export const lastTook = (id: string): number | undefined => took.get(id);
