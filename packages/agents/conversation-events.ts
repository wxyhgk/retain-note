import { randomUUID } from 'node:crypto';
import type { AsideRecord, Conversation, ConversationItem, ServerConversationEvent } from '@blog/agent-protocol/conversation.ts';
import { digestItem, pageBefore } from './conversation-pages.ts';

export type TranscriptEvent = Extract<ServerConversationEvent, { type: 'item' | 'append' | 'output' }>;
/** `cursor`: where this event is in the conversation's (`<epoch>.<seq>`), given as `since` to go on after it. */
export type ConversationListener = (event: ServerConversationEvent, cursor?: string) => void;

/** How many of the latest events are kept to be sent again to a follower back after losing its connection. */
export const KEPT_EVENTS = 2000;
/** And how long they are together, at most (characters of their JSON). */
export const KEPT_CHARS = 1024 * 1024;

type Kept = { seq: number; json: string };

/**
 * What a follower can take beyond the events every follower is sent (a page asks for them: routes/conversations.mjs):
 * `output`, what a command printed as `output` events (else the tool call whole, as an `item`); `pages`, only the
 * latest page of the items at first (`all`'s `older`); `digests`, long tool outputs and inputs in it as digests
 * (conversation-pages.ts). Every other follower (the RetainNote's own: notices, the assistant…) is told as before.
 */
export type Features = { output?: boolean; pages?: boolean; digests?: boolean };

/** The features a page names (`?features=output,pages,digests`), those known. */
export function featuresOf(named: string | null | undefined): Features {
	const said = new Set(String(named ?? '').split(',').map((name) => name.trim()));
	return { output: said.has('output'), pages: said.has('pages'), digests: said.has('digests') };
}

/**
 * Sends the initial state to each follower, then changes from the session and transcript.
 *
 * Each change is numbered (`seq`, in this object's `epoch`: a session read again, or the server started again, is
 * another), and the latest are kept as they were sent (JSON, at once: an item is changed in place as words stream in).
 * A follower back after losing its connection (`since`: the cursor of the last it had) is sent only those it missed,
 * then `resumed`; one whose cursor is of another epoch, or older than what is kept, all of it again (`all`).
 */
export class ConversationEvents {
	#listeners = new Map<ConversationListener, Features>();
	#changed: () => void;
	/** A tool call as it is now: what a follower not taking `output` is told in its place. */
	#find: (id: string) => ConversationItem | undefined;
	readonly epoch = randomUUID().slice(0, 8);
	#seq = 0;
	#kept: Kept[] = [];
	#keptChars = 0;

	constructor(changed: () => void, find: (id: string) => ConversationItem | undefined = () => undefined) {
		this.#changed = changed;
		this.#find = find;
	}

	/** Where the conversation's events are now: the cursor of the latest. */
	get cursor(): string {
		return `${this.epoch}.${this.#seq}`;
	}

	subscribe(listener: ConversationListener, session: Conversation, items: ConversationItem[], asides: AsideRecord[], { since, features = {} }: { since?: string | null; features?: Features } = {}): () => boolean {
		const missed = since ? this.#after(since) : null;
		if (missed) {
			for (const { seq, json } of missed) listener(this.#for(features, JSON.parse(json) as ServerConversationEvent), `${this.epoch}.${seq}`);
			listener({ type: 'resumed', session }, this.cursor);
		} else listener(this.#all(features, session, items, asides), this.cursor);
		this.#listeners.set(listener, features);
		return () => this.#listeners.delete(listener);
	}

	/** The conversation whole, as `features` take it: its latest page, its long tool outputs as digests. */
	#all(features: Features, session: Conversation, items: ConversationItem[], asides: AsideRecord[]): ServerConversationEvent {
		if (features.pages) {
			const page = pageBefore(items, null, { digests: features.digests })!;
			return { type: 'all', session, items: page.items, asides, older: page.older };
		}
		return { type: 'all', session, items: features.digests ? items.map(digestItem) : items, asides };
	}

	/** `event` as a follower taking `features` is told it: what a command printed, as the tool call whole to one not taking `output`. */
	#for(features: Features, event: ServerConversationEvent): ServerConversationEvent {
		if (event.type !== 'output' || features.output) return event;
		const item = this.#find(event.id);
		return item ? { type: 'item', item } : event;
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
		// The tool call whole, worked out once, for the followers not taking `output`.
		let whole: ServerConversationEvent | null = null;
		for (const [listener, features] of this.#listeners) {
			try {
				listener(event.type === 'output' && !features.output ? (whole ??= this.#for(features, event)) : event, cursor);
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
