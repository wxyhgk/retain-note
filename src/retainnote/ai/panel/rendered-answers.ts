import { useEffect, useMemo, useSyncExternalStore } from 'react';

import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { hashText } from '@blog/answer-text/hash.ts';
import { RULES_VERSION } from '@blog/answer-text/rules.ts';
import { RENDERED_ANSWERS_AT_MOST, renderedAnswers, type RenderedAnswer } from '../../api/conversations.ts';

/**
 * Answers the server has drawn already (docs/backend-render.md, server/ai/answer-html.mjs): asked for once a
 * conversation's words are here, never waited for (Streamdown draws the words meanwhile, and whenever these are not
 * there, are not this answer's, or could not be had); kept a while by conversation, so one opened again is drawn from
 * them at once. Asked for: its latest 8 as it is opened; any other finished answer as its row comes near the screen
 * (the conversation draws only those: react-virtuoso), 16 at a time. Never one still being written.
 */

/** The server's renderer's version (server/ai/answer-rendering.mjs answerHtmlVersion): its DOM, classes, placeholders. */
export const RENDER_VERSION = 'r1';

/** The version the server's HTML of these words has to be, to be theirs: `r1.<RULES_VERSION>.<hashText(text)>`. */
export const htmlVersionOf = (text: string): string => `${RENDER_VERSION}.${RULES_VERSION}.${hashText(text)}`;

/** The conversation's states its last turn is over in, said before turns had their own record (server's the same). */
const SETTLED = new Set(['idle', 'saved', 'closed', 'failed']);

/**
 * The answers of turns that have ended (server/ai/answer-rendering.mjs completedMessageIds, the same rule, so none is
 * asked for that the server would refuse): a turn whose record says it ended; one said before turns had records, ended
 * once another was begun after it, or the conversation is at rest. In the order said.
 */
export function finishedAnswers(items: readonly ConversationItem[], state: string | undefined): string[] {
	const done: string[] = [];
	let answers: string[] = [];
	let turn: Extract<ConversationItem, { kind: 'user' }> | null = null;
	const finish = (atEnd: boolean) => {
		const legacy = turn !== null && !turn.turn;
		if (turn && (turn.turn?.endedAt || (legacy && (!atEnd || SETTLED.has(state ?? ''))))) done.push(...answers);
		answers = [];
	};
	for (const item of items) {
		if (item.kind === 'user' && !item.steer) {
			finish(false);
			turn = item;
		} else if (item.kind === 'message') answers.push(item.id);
	}
	finish(true);
	return done;
}

/** An answer drawn by the server, as kept: its version, what is inside its `.ai-message`, how big. */
export type KeptAnswer = { version: string; body: DocumentFragment; size: number };

/** The server's HTML read (null: not an answer it drew: one root `.ai-message[data-rn-answer]`, its version on it). */
export type ReadAnswer = (html: string) => { version: string; body: DocumentFragment } | null;

/** In a page: read inert (a template: nothing in it runs or loads till it is put in the page). */
export const readAnswerHtml: ReadAnswer = (html) => {
	const template = document.createElement('template');
	template.innerHTML = html;
	const root = template.content.firstElementChild;
	if (!root || template.content.childElementCount !== 1 || !root.matches('div.ai-message[data-rn-answer]')) return null;
	const body = document.createDocumentFragment();
	body.append(...root.childNodes);
	return { version: root.getAttribute('data-rn-html-version') ?? '', body };
};

type Chat = {
	/** What it says now (what the answers are, which have ended), as the panel last showed it. */
	items: readonly ConversationItem[];
	state: string | undefined;
	kept: Map<string, KeptAnswer>;
	/** Each answer asked for, by the version it was wanted at: not asked again for that one. */
	asked: Map<string, string>;
	/** Asked for, not given (the 4 MiB of one request reached, perhaps): asked once more, alone. */
	again: Set<string>;
	/** Wanted, to be asked for. */
	queue: Map<string, string>;
	/** Its latest asked for (as it was opened), not back yet: the others wait for it (they may be among them). */
	latest: Promise<void> | null;
	/** A request of it is out. */
	busy: boolean;
	/** Not asked again before then (the last request failed). */
	quietUntil: number;
};

export type RenderedAnswersOptions = {
	ask?: (conversation: string, items: readonly string[]) => Promise<{ answers: RenderedAnswer[] }>;
	read?: ReadAnswer;
	now?: () => number;
	/** When the wanted are asked for (they come as rows are drawn: a few at once, together). */
	later?: (run: () => void) => void;
	/** How much HTML is kept in all (characters), by how many conversations at most; those used least lately let go. */
	most?: { size: number; chats: number };
};

/** After a failed request, how long none is asked again (ms): the server down, or not drawing them. */
const QUIET_FOR = 30_000;
/** Most answers the server gives unasked (its latest). */
const LATEST = 8;

export function createRenderedAnswers({ ask = (id, items) => renderedAnswers(id, items), read = readAnswerHtml, now = Date.now, later = (run) => void setTimeout(run, 30), most = { size: 16_000_000, chats: 12 } }: RenderedAnswersOptions = {}) {
	const chats = new Map<string, Chat>();
	const listeners = new Map<string, Set<() => void>>();
	const keyOf = (conversation: string, item: string) => `${conversation}\n${item}`;
	const told = (conversation: string, item: string) => {
		for (const listener of listeners.get(keyOf(conversation, item)) ?? []) listener();
	};

	function chatOf(id: string): Chat {
		let chat = chats.get(id);
		if (chat) {
			// The latest used last (let go of last).
			chats.delete(id);
			chats.set(id, chat);
			return chat;
		}
		chat = { items: [], state: undefined, kept: new Map(), asked: new Map(), again: new Set(), queue: new Map(), latest: null, busy: false, quietUntil: 0 };
		chats.set(id, chat);
		return chat;
	}

	/** Within what is kept at most: those used least lately let go of (their answers drawn by Streamdown again). */
	function trim(): void {
		let size = 0;
		for (const chat of chats.values()) for (const kept of chat.kept.values()) size += kept.size;
		for (const [id, chat] of chats) {
			if (size <= most.size && chats.size <= most.chats) break;
			// The one used last (shown now) kept.
			if (id === [...chats.keys()].at(-1)) break;
			for (const kept of chat.kept.values()) size -= kept.size;
			chats.delete(id);
			for (const item of chat.kept.keys()) told(id, item);
		}
	}

	/** What came back kept, each only if it is what the server says it is (its root, its version). */
	function take(id: string, chat: Chat, answers: unknown, asked: readonly string[]): void {
		const given = new Set<string>();
		for (const answer of Array.isArray(answers) ? answers : []) {
			const { id: item, html, htmlVersion } = (answer ?? {}) as Partial<RenderedAnswer>;
			if (typeof item !== 'string' || typeof html !== 'string' || typeof htmlVersion !== 'string') continue;
			const drawn = read(html);
			if (!drawn || drawn.version !== htmlVersion) continue;
			given.add(item);
			chat.kept.set(item, { version: htmlVersion, body: drawn.body, size: html.length });
			if (!chat.asked.has(item)) chat.asked.set(item, htmlVersion);
			told(id, item);
		}
		for (const item of asked) {
			if (given.has(item) || chat.again.has(item)) continue;
			// Not given: once more, alone (a batch is cut at 4 MiB).
			chat.again.add(item);
			const version = chat.asked.get(item);
			chat.asked.delete(item);
			if (version) want(id, item, version);
		}
		trim();
	}

	/** The wanted asked for, 16 at a time, one request at a time; only finished answers, only once each. */
	async function flush(id: string): Promise<void> {
		const chat = chats.get(id);
		if (!chat || chat.busy || !chat.queue.size) return;
		if (chat.latest) {
			await chat.latest;
			return flush(id);
		}
		if (now() < chat.quietUntil) {
			chat.queue.clear();
			return;
		}
		const finished = new Set(finishedAnswers(chat.items, chat.state));
		const batch: string[] = [];
		for (const [item, version] of chat.queue) {
			chat.queue.delete(item);
			if (!finished.has(item) || chat.kept.get(item)?.version === version || chat.asked.get(item) === version) continue;
			chat.asked.set(item, version);
			batch.push(item);
			if (batch.length === RENDERED_ANSWERS_AT_MOST) break;
		}
		if (!batch.length) return;
		chat.busy = true;
		try {
			const { answers } = await ask(id, batch);
			take(id, chat, answers, batch);
		} catch {
			chat.quietUntil = now() + QUIET_FOR;
			for (const item of batch) chat.asked.delete(item);
			chat.queue.clear();
		} finally {
			chat.busy = false;
		}
		if (chat.queue.size) later(() => void flush(id));
	}

	/** `item` (of conversation `id`, its words at `version`) wanted: asked for soon, if it can be. */
	function want(id: string, item: string, version: string): void {
		const chat = chatOf(id);
		if (chat.kept.get(item)?.version === version || chat.asked.get(item) === version || now() < chat.quietUntil) return;
		const waiting = chat.queue.size > 0;
		chat.queue.set(item, version);
		if (!waiting) later(() => void flush(id));
	}

	return {
		/** What conversation `id` says now (its answers, which have ended): read as the wanted are asked for. */
		track(id: string, items: readonly ConversationItem[], state: string | undefined): void {
			const chat = chatOf(id);
			chat.items = items;
			chat.state = state;
		},
		/**
		 * Conversation `id` shown, its words here: its latest finished answers asked for, unless all are kept already
		 * (opened again). Asked for as the server gives them unasked the first time, by their ids after.
		 */
		opened(id: string): void {
			const chat = chatOf(id);
			if (chat.latest || now() < chat.quietUntil) return;
			const versions = new Map<string, string>();
			for (const item of chat.items) if (item.kind === 'message') versions.set(item.id, htmlVersionOf(item.text));
			const latest = finishedAnswers(chat.items, chat.state).slice(-LATEST);
			const missing = latest.filter((item) => chat.kept.get(item)?.version !== versions.get(item) && chat.asked.get(item) !== versions.get(item));
			if (!missing.length) return;
			if (chat.kept.size || chat.asked.size) {
				for (const item of missing) want(id, item, versions.get(item)!);
				return;
			}
			for (const item of missing) chat.asked.set(item, versions.get(item)!);
			chat.latest = (async () => {
				try {
					const { answers } = await ask(id, []);
					take(id, chat, answers, []);
				} catch {
					chat.quietUntil = now() + QUIET_FOR;
					for (const item of missing) chat.asked.delete(item);
				} finally {
					chat.latest = null;
				}
				// Those of its latest the server did not give (its latest is not quite ours): asked for by their ids.
				if (now() >= chat.quietUntil) {
					for (const item of missing) {
						if (chat.kept.has(item)) continue;
						chat.asked.delete(item);
						if (!chat.again.has(item)) {
							chat.again.add(item);
							want(id, item, versions.get(item)!);
						}
					}
				}
			})();
		},
		want,
		/** What is kept of `item`, whatever its version (null: nothing). */
		kept: (id: string, item: string): KeptAnswer | null => chats.get(id)?.kept.get(item) ?? null,
		subscribe(id: string, item: string, listener: () => void): () => void {
			const key = keyOf(id, item);
			let set = listeners.get(key);
			if (!set) listeners.set(key, (set = new Set()));
			set.add(listener);
			return () => {
				set.delete(listener);
				if (!set.size) listeners.delete(key);
			};
		},
		/** Settles once nothing of conversation `id` is being asked (tests). */
		async idle(id: string): Promise<void> {
			for (let turns = 0; turns < 100; turns += 1) {
				const chat = chats.get(id);
				if (!chat || (!chat.latest && !chat.busy && !chat.queue.size)) return;
				await (chat.latest ?? new Promise((resolve) => setTimeout(resolve, 5)));
			}
		},
		/** All let go of (tests). */
		clear(): void {
			chats.clear();
		},
	};
}

export type RenderedAnswers = ReturnType<typeof createRenderedAnswers>;

/** The page's. */
export const renderedAnswerStore: RenderedAnswers = createRenderedAnswers();

/**
 * The server's drawing of answer `item` of `conversation`, if it is kept and is of these words (`text`); `wanted`: it
 * may be used (finished, read whole), so asked for if it is not kept. Null: draw the words (Streamdown).
 */
export function useRenderedAnswer(conversation: string | undefined, item: string, text: string, wanted: boolean, store: RenderedAnswers = renderedAnswerStore): KeptAnswer | null {
	const version = useMemo(() => (wanted && conversation ? htmlVersionOf(text) : ''), [wanted, conversation, text]);
	const kept = useSyncExternalStore(
		useMemo(() => (listener: () => void) => (conversation ? store.subscribe(conversation, item, listener) : () => {}), [store, conversation, item]),
		() => (conversation ? store.kept(conversation, item) : null),
	);
	const fits = Boolean(version) && kept?.version === version;
	useEffect(() => {
		if (version && conversation && !fits) store.want(conversation, item, version);
	}, [version, conversation, item, fits, store]);
	return fits ? kept : null;
}
