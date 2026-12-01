import { useCallback, useSyncExternalStore } from 'react';

/**
 * Whether each foldable row of the timelines is open, kept outside the rows: the conversation is a virtual list, and a
 * row scrolled away and back is drawn anew, which would close what the reader opened. Keyed by the step (its item's
 * id; a group's `group:<first>`). `open = choice ?? (latched || defaultOpen)`: what the reader chose wins; else a row
 * that once had to be seen (a failure) stays open; `showing` (a call waiting on the author) is open while it waits only,
 * folded again once answered (the author's call, 2026-12-01: a command allowed not left open); else its kind decides.
 *
 * After codeg's src/components/message/activity/disclosure-store.ts (Apache-2.0; THIRD_PARTY_NOTICES.md).
 */
const MAX_ENTRIES = 1024;

const choices = new Map<string, boolean>();
const latched = new Set<string>();
const listeners = new Set<() => void>();

const emit = () => {
	for (const listener of listeners) listener();
};

function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

function remember(key: string, open: boolean): void {
	choices.delete(key);
	choices.set(key, open);
	if (choices.size > MAX_ENTRIES) {
		const oldest = choices.keys().next().value;
		if (oldest !== undefined) choices.delete(oldest);
	}
}

function latch(key: string): void {
	if (latched.has(key)) return;
	latched.add(key);
	if (latched.size > MAX_ENTRIES) {
		const oldest = latched.values().next().value;
		if (oldest !== undefined) latched.delete(oldest);
	}
}

export function useDisclosure(key: string, { defaultOpen, force = false, showing = false }: { defaultOpen: boolean; force?: boolean; showing?: boolean }): [boolean, (open: boolean) => void] {
	const choice = useSyncExternalStore(subscribe, () => choices.get(key), () => undefined);
	if (force) latch(key);
	const open = choice ?? (latched.has(key) || showing || defaultOpen);
	const setOpen = useCallback(
		(next: boolean) => {
			remember(key, next);
			emit();
		},
		[key],
	);
	return [open, setOpen];
}

/** Rows opened from outside them (the capsule's 「1 次失败」). */
export function openDisclosures(keys: readonly string[]): void {
	for (const key of keys) remember(key, true);
	emit();
}
