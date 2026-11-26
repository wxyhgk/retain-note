import type { AsideRecord, Conversation, ConversationItem, ServerConversationEvent } from '@blog/agent-protocol/conversation.ts';

export type TranscriptEvent = Extract<ServerConversationEvent, { type: 'item' | 'append' }>;
export type ConversationListener = (event: ServerConversationEvent) => void;

/** Sends the initial state to each follower, then changes from the session and transcript. */
export class ConversationEvents {
	#listeners = new Set<ConversationListener>();
	#changed: () => void;

	constructor(changed: () => void) {
		this.#changed = changed;
	}

	subscribe(listener: ConversationListener, session: Conversation, items: ConversationItem[], asides: AsideRecord[]): () => boolean {
		listener({ type: 'all', session, items, asides });
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	transcript(event: TranscriptEvent): void {
		this.#publish(event);
	}

	session(session: Conversation, titled?: true): void {
		this.#publish(titled ? { type: 'session', session, titled } : { type: 'session', session });
	}

	aside(aside: AsideRecord): void {
		this.#publish({ type: 'aside', aside });
	}

	gone(ids: string[]): void {
		this.#publish({ type: 'gone', ids });
	}

	#publish(event: Exclude<ServerConversationEvent, { type: 'all' }>): void {
		this.#changed();
		for (const listener of this.#listeners) {
			try {
				listener(event);
			} catch {
				// A page gone: its stream is closed by the route.
			}
		}
	}
}
