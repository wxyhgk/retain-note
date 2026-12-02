import { setTextOverrides } from '@blog/i18n/index.mjs';
import { SLOTS, type Contribution, type Resolved, type SlotFailure, type Ui } from '@blog/kernel/slots.ts';
import { reportUiMap } from '../api/mods';

/**
 * The RetainNote's side of the slots (`ctx.ui`, @blog/kernel/slots.ts): the plugins' and mods' service once they have
 * started (none in a window of its own, or in 安全模式 before: the RetainNote's own items only), followed (`watchSlots`:
 * what draws a slot draws it again), the words changed put in `t()`, an item that fails said to whoever handles it (the
 * mods: mods.ts), and what is on screen now, slot by slot, told to the server (the UI map an AI reads).
 */

let ui: Ui | null = null;
let version = 0;
const listeners = new Set<() => void>();
/** Who registered something, by its plugin's fiber: a mod (`mod:<name>`), a plugin (`plugin:<id>`). */
let nameOwner: (owner: object) => string = (owner) => (owner as { name?: string }).name ?? 'plugin';
/** What is done when an item fails (a mod turned off). */
let failed: (failure: SlotFailure, by: string) => void = () => {};
/** Items that failed: drawn as if they were not there (the RetainNote's own, where one replaced it) until they go. */
const broken = new WeakSet<Contribution>();

function changed(): void {
	version += 1;
	// The words changed, in `t()` before anything is drawn again.
	setTextOverrides(ui ? ui.words() : null);
	for (const listener of listeners) listener();
}

/**
 * The plugins have started: their `ctx.ui`, who registered what (`owner`), what to do when one fails. Called once
 * (wiring/plugins.ts).
 */
export function connectSlots(service: Ui, { owner, failure }: { owner(fiber: object): string; failure(failure: SlotFailure, by: string): void }): void {
	ui = service;
	nameOwner = owner;
	failed = failure;
	service.state.failure = (said) => {
		// A button's run that threw: said (in red, by the slot), told; the item stays.
		if (said.during === 'run') return failure(said, owner(said.owner));
		if (broken.has(said.contribution)) return;
		broken.add(said.contribution);
		console.error(`[ui] ${said.id} (${owner(said.owner)})`, said.error); // i18n-ignore: developer log
		failure(said, owner(said.owner));
		changed();
	};
	service.watch(changed);
	changed();
	sayMap();
}

/** Follows what is in the slots (for React: useSyncExternalStore). */
export function watchSlots(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export const slotsVersion = (): number => version;
export const slotService = (): Ui | null => ui;
export const ownerOf = (contribution: Contribution): string => nameOwner(contribution.owner);
export const isBroken = (contribution: Contribution): boolean => broken.has(contribution);

/** An item failed as it was drawn or run: said, and (a mod's) taken out. */
export function reportFailure(failure: SlotFailure): void {
	if (ui) ui.fail(failure);
	else failed(failure, nameOwner(failure.owner));
}

/* ---- The UI map: what is on screen now, slot by slot ---- */

export type MapItem = { id: string; by: string; state: 'shown' | 'replaced' | 'hidden' | 'broken' | 'locked'; replacedBy?: string; label?: string };
type Instance = { slot: string; items: MapItem[] };

const instances = new Set<Instance>();
let mapTimer = 0;
let lastSaid = '';
/**
 * This page, and when the author last looked at it (focused and on screen): of two pages with the AI (the RetainNote,
 * the AI's window of its own), the server keeps the map of the one looked at last.
 */
const pageId = Math.random().toString(36).slice(2);
const lookedAtNow = () => typeof document !== 'undefined' && document.visibilityState === 'visible' && document.hasFocus();
let lookedAt = lookedAtNow() ? Date.now() : 0;
function looked(): void {
	if (!lookedAtNow()) return;
	lookedAt = Date.now();
	// Said again now, even unchanged: this page's map is the one the author sees.
	lastSaid = '';
	sayMap();
}
if (typeof window !== 'undefined') {
	window.addEventListener('focus', looked);
	document.addEventListener('visibilitychange', looked);
}

/** What a slot on screen shows (its items resolved, the RetainNote's own hidden), as the map says it. */
export function mapItems(resolved: readonly Resolved[], builtins: ReadonlyArray<{ id: string }>): MapItem[] {
	const items: MapItem[] = [];
	const shownIds = new Set(resolved.map((item) => item.id));
	for (const item of resolved) {
		if (item.kind === 'builtin') items.push({ id: item.id, by: 'retainnote', state: 'shown' });
		else if (item.kind === 'replaced') items.push({ id: item.id, by: builtins.some((builtin) => builtin.id === item.id) ? 'retainnote' : 'mod', state: isBroken(item.contribution) ? 'broken' : 'replaced', replacedBy: ownerOf(item.contribution), ...(item.contribution.look.label ? { label: item.contribution.look.label } : {}) });
		else items.push({ id: item.id, by: ownerOf(item.contribution), state: isBroken(item.contribution) ? 'broken' : 'shown', ...(item.contribution.item.label ? { label: item.contribution.item.label } : {}) });
	}
	for (const builtin of builtins) {
		if (shownIds.has(builtin.id)) continue;
		const hidden = ui?.hiddenBy(builtin.id);
		items.push({ id: builtin.id, by: 'retainnote', state: 'hidden', ...(hidden ? { replacedBy: nameOwner(hidden.owner) } : {}) });
	}
	return items;
}

/** A slot drawn on screen: kept in the map while it is there (`update` as it changes; what `mount` returns takes it out). */
export function mountSlot(slot: string): { update(items: MapItem[]): void; unmount(): void } {
	const instance: Instance = { slot, items: [] };
	instances.add(instance);
	return {
		update(items) {
			instance.items = items;
			sayMap();
		},
		unmount() {
			instances.delete(instance);
			sayMap();
		},
	};
}

/** The map as it is now: each slot on screen (how many times, its items), the others there are. */
export function uiMap(): { slots: Array<{ slot: string; where: string; count: number; items: MapItem[] }>; elsewhere: string[] } {
	const bySlot = new Map<string, { count: number; items: Map<string, MapItem> }>();
	for (const instance of instances) {
		const found = bySlot.get(instance.slot) ?? { count: 0, items: new Map<string, MapItem>() };
		found.count += 1;
		for (const item of instance.items) if (!found.items.has(item.id)) found.items.set(item.id, item);
		bySlot.set(instance.slot, found);
	}
	return {
		slots: [...bySlot].map(([slot, { count, items }]) => ({ slot, where: SLOTS.find((entry) => entry.name === slot)?.where ?? '', count, items: [...items.values()] })),
		elsewhere: SLOTS.map((entry) => entry.name).filter((name) => !bySlot.has(name)),
	};
}

/** The map told to the server a moment after it last changed (only when it did; only the page the mods are in). */
function sayMap(): void {
	if (!ui) return;
	window.clearTimeout(mapTimer);
	mapTimer = window.setTimeout(() => {
		const map = uiMap();
		const said = JSON.stringify(map);
		if (said === lastSaid) return;
		lastSaid = said;
		void reportUiMap({ ...map, page: pageId, lookedAt });
	}, 400);
}
