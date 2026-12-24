import type { Store } from '../../common/create-store.ts';
import { draftShown, draftWords, flushDraft, keepDraft, onDraftTaken } from '../../common/chat-drafts.ts';
import type { PanelState, Said } from './panel-types.ts';

/** What is written and not sent: the words, and what goes with them. */
type Draft = Pick<PanelState, 'draft' | 'pictures' | 'files' | 'quotes' | 'pastes' | 'chats' | 'note'>;

const EMPTY: Draft = { draft: '', pictures: [], files: [], quotes: [], pastes: [], chats: [], note: null };

const draftOf = (state: PanelState): Draft => ({ draft: state.draft, pictures: state.pictures, files: state.files, quotes: state.quotes, pastes: state.pastes, chats: state.chats, note: state.note });
const same = (one: Draft, other: Draft) => one.draft === other.draft && one.pictures === other.pictures && one.files === other.files && one.quotes === other.quotes && one.pastes === other.pastes && one.chats === other.chats && one.note === other.note;
const more = (draft: Draft) => Boolean(draft.note) || draft.pictures.length + draft.files.length + draft.quotes.length + draft.pastes.length + draft.chats.length > 0;

/**
 * Each conversation its own draft (after t3code's per-thread composer drafts, the idea only): what is written to one
 * kept as another is opened, and back when it is opened again; its words kept in this browser too (they are there after
 * a reload) and on the server, where the author's other devices take them (common/chat-drafts.ts); what goes with them
 * for this visit. Written to a new conversation and it is begun (what is said begins it), what was written goes on in
 * it. Words taken from another device: shown at once in the conversation shown. Returns the function that stops.
 */
export function keepDrafts(store: Store<PanelState>) {
	/** What goes with the words (pictures, files…), by conversation: this visit only. */
	const kept = new Map<string, Draft>();
	let key: string | null = store.get().conversation?.id ?? null;
	let last = draftOf(store.get());

	function save(id: string, draft: Draft): void {
		if (draft.draft.trim() || more(draft)) kept.set(id, draft);
		else kept.delete(id);
		keepDraft(id, draft.draft, more(draft));
	}

	draftShown(key);
	const stopTaking = onDraftTaken((id, text) => {
		const own = kept.get(id);
		if (id !== key) {
			if (own) kept.set(id, { ...own, draft: text });
			return;
		}
		last = { ...last, draft: text };
		if (text.trim() || more(last)) kept.set(id, last);
		else kept.delete(id);
		if (!store.get().rewinding) store.set({ draft: text });
	});

	const stopFollowing = store.subscribe(() => {
		const state = store.get();
		// A reversible edit is a separate preview. Never sync it over the author's ordinary draft.
		if (state.rewinding) return;
		const next = state.conversation?.id ?? null;
		if (next !== key) {
			const was = key;
			if (was) {
				save(was, last);
				flushDraft(was);
			}
			// Told before it is the one shown: the server's words for it, taken, are what is read below.
			draftShown(next);
			key = next;
			const own = next ? kept.get(next) : undefined;
			const words = next ? draftWords(next) : '';
			// From a new conversation to the one it became (or one opened with nothing written to it): what is written stays.
			if (!own && !words && (was === null || !state.draft.trim())) {
				last = was === null ? draftOf(state) : EMPTY;
				if (was !== null) store.set(EMPTY);
				if (next) save(next, last);
				return;
			}
			last = own ?? { ...EMPTY, draft: words };
			store.set(last);
			return;
		}
		const now = draftOf(state);
		if (same(now, last)) return;
		last = now;
		if (key) save(key, now);
	});
	// Sending failed after the author typed more or moved to another conversation.
	// Restore to the owner even while it is off screen, keeping newer words and files.
	function restore(id: string | null, said: Said): void {
		const now = id === key ? last : (id && kept.get(id)) || { ...EMPTY, draft: id ? draftWords(id) : '' };
		const draft: Draft = {
			draft: now.draft.trim() ? `${said.text}\n\n${now.draft}` : said.text,
			pictures: [...said.pictures, ...now.pictures],
			files: [...said.files, ...now.files],
			quotes: [...said.quotes, ...now.quotes],
			pastes: [...said.pastes, ...now.pastes],
			chats: [...(said.chats ?? []), ...now.chats],
			note: now.note ?? said.note ?? null,
		};
		if (id === key) store.set(draft);
		else if (id) save(id, draft);
	}
	function stop(): void {
		stopTaking();
		stopFollowing();
	}
	return Object.assign(stop, { restore, current: () => last });
}
