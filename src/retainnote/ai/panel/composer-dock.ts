/** A row of the dock over the input: what it is; whether it is there; whether it is on its way out. */
export type DockKind = 'item' | 'card' | 'static';
export type DockEntry = { kind: DockKind; present: boolean; leaving?: boolean };

/**
 * Whether the dock has anything that takes room: an item or a card that is there and not leaving. A static row (a hint,
 * a promotion) is seen but does not count; a row on its way out no longer holds its place.
 */
export function dockHasContent(entries: readonly DockEntry[]): boolean {
	return entries.some(({ kind, present, leaving }) => present && !leaving && kind !== 'static');
}

/** Whether the host draws the fade over what scrolls under: masked, and the dock does not draw it itself. */
export function dockHostFade(masked: boolean, fade: boolean): boolean {
	return masked && !fade;
}
