// Inspired by Kettu's src/shared/prompt-stash.ts. These unsent texts are local to this
// browser and conversation. They never enter the delivery queue or replace its undo.
export type StashedText = { id: string; text: string };
export type StashChange = { kind: 'save' } | { kind: 'take' | 'remove'; id: string } | { kind: 'undo'; entry: StashedText };
type StoragePort = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export const STASH_LIMIT = 20;
const TEXT_LIMIT = 20_000;
export const stashKey = (conversation: string) => 'retainnote.ai-stash.' + conversation;

/** null means inaccessible or corrupt. Never overwrite that with a fresh empty list. */
export function stashedTexts(conversation: string, storage?: StoragePort): StashedText[] | null {
	try {
		const raw = (storage ?? localStorage).getItem(stashKey(conversation));
		if (raw === null) return [];
		const entries: unknown = JSON.parse(raw);
		if (!Array.isArray(entries) || entries.some((entry) => typeof entry?.id !== 'string' || typeof entry.text !== 'string')) return null;
		return entries;
	} catch {
		return null;
	}
}

type Result =
	| { error: 'attached' | 'empty' | 'full' | 'long' | 'missing' | 'storage' }
	| { entries: StashedText[]; replace?: string; removed?: StashedText };

/** Re-read before a change (another window may have taken the draft). Publish the
 * replacement for the composer only once all the other words are safely stored. */
export function changeStash(conversation: string, change: StashChange, draft: string, attached: boolean, storage?: StoragePort): Result {
	const entries = stashedTexts(conversation, storage);
	if (!entries) return { error: 'storage' };
	const altersInput = change.kind === 'save' || change.kind === 'take';
	if (altersInput && attached) return { error: 'attached' };
	if (altersInput && draft.length > TEXT_LIMIT) return { error: 'long' };
	if (change.kind === 'save' && !draft.trim()) return { error: 'empty' };

	let taken: StashedText | undefined;
	if (change.kind === 'take' || change.kind === 'remove') {
		const index = entries.findIndex((entry) => entry.id === change.id);
		if (index < 0) return { error: 'missing' };
		[taken] = entries.splice(index, 1);
	}
	if (change.kind === 'undo' && !entries.some((entry) => entry.id === change.entry.id)) entries.unshift(change.entry);
	if (altersInput && draft.trim() && !entries.some((entry) => entry.text === draft)) {
		entries.unshift({ id: crypto.randomUUID(), text: draft });
	}
	if (entries.length > STASH_LIMIT) return { error: 'full' };
	try {
		const store = storage ?? localStorage;
		if (entries.length) store.setItem(stashKey(conversation), JSON.stringify(entries));
		else store.removeItem(stashKey(conversation));
	} catch {
		return { error: 'storage' };
	}
	if (altersInput) return { entries, replace: taken?.text ?? '' };
	return { entries, removed: taken };
}
