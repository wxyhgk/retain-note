/**
 * When a conversation of the AI panel has settled: its last turn over, and nothing said in it for a while (`quiet`,
 * 30 minutes by default). Then what tidies it is told, once for that turn: its title and folder (chat-filing.mjs), its
 * 要点 (chat-digest.mjs). Turns of the scheduled tasks and those asked from QQ are told as any other: they settle too.
 *
 * Kept in memory: the RetainNote closed meanwhile, those not yet settled are not told (the nightly pass of each, and their
 * 现在整理, catch them up).
 */

/** How long after its last turn a conversation is settled. */
export const QUIET = 30 * 60_000;

export class ChatSettled {
	/** By conversation: the timer waiting for it to settle. */
	#timers = new Map();
	/** What is told. */
	#handlers = [];

	/** @param {{ quiet?: number }} [options] */
	constructor({ quiet = QUIET } = {}) {
		this.quiet = quiet;
	}

	/** `handler(session)` told of each conversation settled; it may be async, and its errors are its own. */
	on(handler) {
		this.#handlers.push(handler);
	}

	/** A turn of `session` over (AgentSessions' `turnOver`): waited on again, from now. */
	turnOver(session) {
		clearTimeout(this.#timers.get(session.id));
		const timer = setTimeout(() => {
			this.#timers.delete(session.id);
			// Spoken to again meanwhile: its next turn over waits anew.
			if (session.state === 'running' || session.state === 'starting') return;
			for (const handler of this.#handlers) {
				Promise.resolve()
					.then(() => handler(session))
					.catch((error) => console.warn(`[retainnote] settled: ${error instanceof Error ? error.message : error}`));
			}
		}, this.quiet);
		timer.unref?.();
		this.#timers.set(session.id, timer);
	}

	stop() {
		for (const timer of this.#timers.values()) clearTimeout(timer);
		this.#timers.clear();
	}
}
