import { randomUUID } from 'node:crypto';
import type { AsideRecord, Conversation, ConversationItem, ServerConversationEvent } from '@blog/agent-protocol/conversation.ts';

export type TranscriptEvent = Extract<ServerConversationEvent, { type: 'item' | 'append' }>;
/** `cursor`: where this event is in the conversation's (`<epoch>.<seq>`), given as `since` to go on after it. */
export type ConversationListener = (event: ServerConversationEvent, cursor?: string) => void;

/** How many of the latest events are kept to be sent again to a follower back after losing its connection. */
export const KEPT_EVENTS = 2000;
/** And how long they are together, at most (characters of their JSON). */
export const KEPT_CHARS = 1024 * 1024;

type Kept = { seq: number; json: string };

/**
 * Sends the initial state to each follower, then changes from the session and transcript.
 *
 * Each change is numbered (`seq`, in this object's `epoch`: a session read again, or the server started again, is
 * another), and the latest are kept as they were sent (JSON, at once: an item is changed in place as words stream in).
 * A follower back after losing its connection (`since`: the cursor of the last it had) is sent only those it missed,
 * then `resumed`; one whose cursor is of another epoch, or older than what is kept, all of it again (`all`).
 */
export class ConversationEvents {
	#listeners = new Set<ConversationListener>();
	#changed: () => void;
	readonly epoch = randomUUID().slice(0, 8);
	#seq = 0;
	#kept: Kept[] = [];
	#keptChars = 0;

	constructor(changed: () => void) {
		this.#changed = changed;
	}

	/** Where the conversation's events are now: the cursor of the latest. */
	get cursor(): string {
		return `${this.epoch}.${this.#seq}`;
	}

	subscribe(listener: ConversationListener, session: Conversation, items: ConversationItem[], asides: AsideRecord[], { since }: { since?: string | null } = {}): () => boolean {
		const missed = since ? this.#after(since) : null;
		if (missed) {
			for (const { seq, json } of missed) listener(JSON.parse(json) as ServerConversationEvent, `${this.epoch}.${seq}`);
			listener({ type: 'resumed', session }, this.cursor);
		} else listener({ type: 'all', session, items, asides }, this.cursor);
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

	/** The events after `since` (its cursor), all kept: null when it is of another epoch, or some of them are not kept. */
	#after(since: string): Kept[] | null {
		const found = /^([0-9a-f]{8})\.(\d{1,15})$/u.exec(since);
		if (!found || found[1] !== this.epoch) return null;
		const seq = Number(found[2]);
		if (seq > this.#seq) return null;
		if (seq === this.#seq) return [];
		const first = this.#kept[0];
		if (!first || first.seq > seq + 1) return null;
		return this.#kept.filter((entry) => entry.seq > seq);
	}

	#publish(event: Exclude<ServerConversationEvent, { type: 'all' | 'resumed' }>): void {
		this.#changed();
		const seq = ++this.#seq;
		this.#keep(seq, event);
		const cursor = `${this.epoch}.${seq}`;
		for (const listener of this.#listeners) {
			try {
				listener(event, cursor);
			} catch {
				// A page gone: its stream is closed by the route.
			}
		}
	}

	#keep(seq: number, event: ServerConversationEvent): void {
		const json = JSON.stringify(event);
		// One too large to keep: none before it can be gone on from either (a follower then is sent all of it).
		if (json.length > KEPT_CHARS) {
			this.#kept = [];
			this.#keptChars = 0;
			return;
		}
		this.#kept.push({ seq, json });
		this.#keptChars += json.length;
		while (this.#kept.length > KEPT_EVENTS || this.#keptChars > KEPT_CHARS) this.#keptChars -= this.#kept.shift()!.json.length;
	}
}
