import { authorDrafts, setAuthorDraft } from '../api/prefs.ts';
import { watchDrafts, type DraftEvent } from './disk-events.ts';
import { keep, kept } from './kept.ts';
import { deviceId } from './shared-prefs.ts';

/**
 * What is written to each conversation and not sent yet, by its id (after t3code's per-thread composer drafts,
 * apps/web/src/composerDraftStore.ts, MIT; the idea only): the words kept in this browser (they are there after a
 * reload) and on the server, so that they follow the author to their other devices (server/author-prefs.mjs); what goes
 * with them (pictures, files, quotes, pastes) for this visit only, on this device. The AI panel keeps and takes them
 * (ai/panel/panel-drafts.ts); the chat list marks the conversations that have one (草稿).
 *
 * Following the server (`followDrafts`, in the browser): the words written here are given to it a second after the
 * typing stops, at once when emptied (sent, or cleared), and when the conversation is left. What another device wrote
 * is taken here only when this device has not changed its own since it last agreed with the server, and the panel's
 * input is not being typed in for that conversation (focused, with words in it): what is being written here is never
 * written over. A draft emptied elsewhere (sent there) empties it here even then, as long as nothing was changed here
 * since; an input still empty here (opened, focused at once) takes what the server has.
 *
 * A chat split beside the main one is a page of its own (wiring/chat-split.ts): another device to the server, on the
 * same browser storage. So a draft may be read here that the main chat has yet to give, and the server's answers and
 * its news come in any order: a list read before a change never undoes it (`learned`), and words are given only while
 * they are still this page's own change.
 */

const KEY = 'retainnote.chat-drafts';
/** The words each conversation had when this browser last agreed with the server (none: ''). */
const SYNCED_KEY = 'retainnote.chat-drafts.synced';
/** At most this many conversations' words kept (the latest written). */
const DRAFTS_MAX = 100;
/** How long a draft's words may be kept (characters): a whole article pasted in is not kept in the browser. */
const WORDS_MAX = 20_000;
/** How long after the typing stops the words are given to the server. */
const SEND_DELAY = 1000;

type Kept = Record<string, { text: string; at: number }>;

const listeners = new Set<() => void>();
const takenListeners = new Set<(id: string, text: string) => void>();
let words: Kept | null = null;
let synced: Record<string, string> | null = null;
/** Those with something besides words (this visit only). */
const withMore = new Set<string>();

/** What the server has, as last heard (once it has been read). */
const server = new Map<string, { text: string; at: number }>();
/** Those heard of since the list on its way was asked for: it may have been read before them. */
let sinceAsked = new Set<string>();
let following = false;
const timers = new Map<string, ReturnType<typeof setTimeout>>();
let sending: Promise<unknown> = Promise.resolve();
/** The conversation shown in the AI panel, and whether its input has the keys. */
let shown: string | null = null;
let typing = false;

const objectCheck = (value: unknown) => typeof value === 'object' && value !== null && !Array.isArray(value);

function read(): Kept {
	words ??= kept<Kept>(KEY, {}, objectCheck);
	return words;
}

function agreed(): Record<string, string> {
	synced ??= kept<Record<string, string>>(SYNCED_KEY, {}, objectCheck);
	return synced;
}

function told(): void {
	for (const listener of listeners) listener();
}

/** The words written to `id` and not sent ('' for none). */
export function draftWords(id: string): string {
	return read()[id]?.text ?? '';
}

/** Whether something is written to `id` and not sent (words, or what goes with them). */
export function hasDraft(id: string): boolean {
	return Boolean(read()[id]?.text.trim()) || withMore.has(id);
}

/** `id`'s words put here, kept in this browser (not told to anyone). */
function write(id: string, text: string): void {
	const next = { ...read() };
	if (text.trim() && text.length <= WORDS_MAX) next[id] = { text, at: Date.now() };
	else delete next[id];
	const entries = Object.entries(next)
		.sort((a, b) => b[1].at - a[1].at)
		.slice(0, DRAFTS_MAX);
	words = Object.fromEntries(entries);
	keep(KEY, words);
}

/** This browser and the server agree that `id`'s words are `text`. */
function agree(id: string, text: string): void {
	const all = agreed();
	if ((all[id] ?? '') === text) return;
	const next = { ...all };
	delete next[id];
	if (text) next[id] = text;
	synced = Object.fromEntries(Object.entries(next).slice(-DRAFTS_MAX * 2));
	keep(SYNCED_KEY, synced);
}

/** What the server has for `id`, as told by it; false when something later is known already. */
function learned(id: string, { text, at }: { text: string; at: number }): boolean {
	if ((server.get(id)?.at ?? 0) > at) return false;
	server.set(id, { text, at });
	sinceAsked.add(id);
	return true;
}

/** Whether `id`'s words here are as they were when this browser last agreed with the server. */
const unchangedHere = (id: string): boolean => draftWords(id) === (agreed()[id] ?? '');

/** What is written to `id` now: its words (kept), whether anything goes with them. Nothing: forgotten. */
export function keepDraft(id: string, text: string, more = false): void {
	const had = hasDraft(id);
	const same = draftWords(id) === text;
	if (more) withMore.add(id);
	else withMore.delete(id);
	if (!same) {
		write(id, text);
		if (following) later(id);
	}
	if (had !== hasDraft(id)) told();
}

/** Told when which conversations have a draft changes; returns the function that stops. */
export function onDrafts(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

/** Told when another device's words for a conversation were taken here (the panel shows them, if it is the one shown). */
export function onDraftTaken(listener: (id: string, text: string) => void): () => void {
	takenListeners.add(listener);
	return () => takenListeners.delete(listener);
}

/** `id`'s words given to the server: a second from now (more typing puts it off), or at once when emptied. */
function later(id: string): void {
	clearTimeout(timers.get(id));
	timers.delete(id);
	if (unchangedHere(id)) return;
	if (!draftWords(id).trim()) return send(id);
	timers.set(id, setTimeout(() => {
		timers.delete(id);
		send(id);
	}, SEND_DELAY));
}

/** `id`'s words given to the server, after those given before; `leaving`: as the page goes away. */
function send(id: string, leaving = false): void {
	clearTimeout(timers.get(id));
	timers.delete(id);
	/** The words as they are when it is their turn; none when the server has them, or another device's were taken since. */
	const give = async () => {
		if (unchangedHere(id)) return;
		const saved = await setAuthorDraft(id, draftWords(id), deviceId(), leaving);
		const latest = learned(id, saved);
		agree(id, saved.text);
		// Another device wrote after these, and was heard of first: its words are the ones to go by.
		if (!latest) reconcile(id);
	};
	// Not reached (the server restarting, offline): given again when the line to it is back.
	if (leaving) void give().catch(() => {});
	else sending = sending.then(give).catch(() => {});
}

/** `id`'s words given to the server now, if they wait to be (the conversation left). */
export function flushDraft(id: string): void {
	if (timers.has(id)) send(id);
}

/** Another device's words for `id` taken here. */
function take(id: string, text: string): void {
	// What was written here before is not to be given any more (its timer would give the words taken as if written here).
	clearTimeout(timers.get(id));
	timers.delete(id);
	const had = hasDraft(id);
	if (draftWords(id) !== text) write(id, text);
	agree(id, text);
	for (const listener of takenListeners) listener(id, text);
	if (had !== hasDraft(id)) told();
}

/**
 * `id` here and on the server brought together: the server's taken when this device has not changed its own (and is not
 * typing in it, unless `opening` it, or one of the two is empty); this device's given to the server when it has.
 * `fresh`: the server's read just now (a draft written here before the server kept drafts: the newer of the two).
 */
function reconcile(id: string, { opening = false, fresh = false } = {}): void {
	const theirs = server.get(id) ?? { text: '', at: 0 };
	const own = draftWords(id);
	if (own === theirs.text) return agree(id, own);
	if (unchangedHere(id)) {
		// Being typed in here (focused, with words of its own): the server's waits until it is let go.
		if (!opening && typing && shown === id && own && theirs.text) return;
		return take(id, theirs.text);
	}
	if (fresh && !(id in agreed()) && theirs.text && theirs.at > (read()[id]?.at ?? 0) && !(typing && shown === id)) return take(id, theirs.text);
	if (!timers.has(id)) later(id);
}

/**
 * The conversation shown in the AI panel now (null: none, or a new one): opened, it takes the server's words when it
 * has not changed its own here (the panel told before it reads `draftWords`).
 */
export function draftShown(id: string | null): void {
	shown = id;
	if (id && following) reconcile(id, { opening: true });
}

/** Whether the AI panel's input has the keys (typed in: what the server says waits); let go, the two are brought together. */
export function composerFocused(focused: boolean): void {
	typing = focused;
	if (!focused && shown && following) reconcile(shown);
}

/** What the server has, read (at the start, and when the line to it is back: what was missed). */
function load(): void {
	sending = sending
		.then(() => {
			sinceAsked = new Set();
			return authorDrafts();
		})
		.then(({ drafts }) => {
			// One heard of meanwhile is as heard, unless the list has it later still.
			for (const id of server.keys()) if (!(id in drafts) && !sinceAsked.has(id)) server.delete(id);
			for (const [id, draft] of Object.entries(drafts)) {
				if (!sinceAsked.has(id) || draft.at > server.get(id)!.at) server.set(id, draft);
			}
			for (const id of new Set([...server.keys(), ...Object.keys(read()), ...Object.keys(agreed())])) reconcile(id, { fresh: true });
		})
		.catch(() => {});
}

function heard({ id, text, at, from }: DraftEvent): void {
	if (from === deviceId() || typeof id !== 'string' || typeof text !== 'string') return;
	if (learned(id, { text, at })) reconcile(id);
}

/** Those waiting to be given to the server, given as the page goes away. */
function leave(): void {
	for (const id of [...timers.keys()]) send(id, true);
}

/** Follows the server's drafts from now on (the RetainNote's page and its windows, once). */
export function followDrafts(): void {
	if (following) return;
	following = true;
	watchDrafts(heard, load);
	load();
	addEventListener('pagehide', leave);
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'hidden') leave();
	});
}
