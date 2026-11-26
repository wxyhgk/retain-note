/**
 * Typed or pasted with nothing to take it, the AI panel looked at last (a click in what was said, a button let go):
 * into the input, as t3code's chat does (apps/web/src/components/chat/composerFocusRedirect.ts,
 * usePasteToFocusComposer.ts; MIT, THIRD_PARTY_NOTICES.md). Not what goes to something that takes keys (a field, a
 * button, a menu, a dialog), nor keys with ⌘ ⌃ ⌥, nor what an input method is putting together.
 */

/** What takes typing itself. */
export const EDITABLE = ['input', 'textarea', 'select', '[contenteditable="true"]', '[contenteditable="plaintext-only"]', '[contenteditable=""]', '[role="textbox"]'].join(',');
/** What takes keys of its own (Space on a button, letters in a menu). */
const INTERACTIVE = ['button', 'a[href]', 'summary', 'video[controls]', '[role="application"]', '[role="button"]', '[role="checkbox"]', '[role="menuitem"]', '[role="option"]', '[role="radio"]', '[role="switch"]', '[role="tab"]'].join(',');
/** A layer over the page that keys belong to while it is open (a dialog, a menu). */
const FLOATING = ['[role="dialog"][aria-modal="true"]', '[role="menu"]', '[role="listbox"]', 'dialog[open]'].join(',');

/** Whether the event went through something `selector` finds. */
export function pathHas(event: Event, selector: string): boolean {
	const path = event.composedPath();
	if (!path.length && event.target) path.push(event.target);
	return path.some((target) => target instanceof Element && target.closest(selector));
}

/** Whether what was typed or pasted has nothing of its own to take it. */
export function nothingTakesIt(event: Event, root: Document = document): boolean {
	if (event.defaultPrevented) return false;
	if (pathHas(event, EDITABLE) || pathHas(event, INTERACTIVE)) return false;
	// A layer of them open (shown: closed ones may stay on the page, hidden).
	if ([...root.querySelectorAll(FLOATING)].some((layer) => layer.getClientRects().length > 0)) return false;
	return true;
}

/** Whether a key typed goes to the input: one character, no ⌘ ⌃ ⌥, not an input method's. */
export function typesIntoInput(event: KeyboardEvent, root: Document = document): boolean {
	if (event.isComposing || event.keyCode === 229) return false;
	if (event.metaKey || event.ctrlKey || event.altKey) return false;
	if (event.key.length !== 1) return false;
	return nothingTakesIt(event, root);
}

/** The words of a paste that go to the input (none for files, or when something takes it). */
export function pasteIntoInput(event: ClipboardEvent, root: Document = document): string | null {
	if (!event.clipboardData || event.clipboardData.files.length > 0) return null;
	if (!nothingTakesIt(event, root)) return null;
	const text = event.clipboardData.getData('text/plain');
	return text.length > 0 ? text : null;
}

/**
 * Keys and pastes with nothing to take them go to the AI panel's input while `pane` was the last place clicked (and the
 * focus is nowhere, or in it): `type` given the character or words. Returns the function that stops.
 */
export function typeToInput(pane: HTMLElement, type: (text: string, pasted: boolean) => void): () => void {
	const doc = pane.ownerDocument;
	const win = doc.defaultView ?? window;
	let here = false;
	const pointed = (event: PointerEvent) => {
		here = event.target instanceof Node && pane.contains(event.target);
	};
	// Nothing has the keys (the page itself, or the conversation's scrolling box, or the panel): a card that takes keys
	// of its own (a question's numbers, a permission's Enter) has them, and keeps them.
	const focusFree = () => {
		const active = doc.activeElement;
		return !active || active === doc.body || active === doc.documentElement || active === pane || (pane.contains(active) && active.matches('.ai-transcript, [data-virtuoso-scroller]'));
	};
	const key = (event: KeyboardEvent) => {
		if (!here || !focusFree() || !pane.isConnected || pane.closest('[hidden]') || !typesIntoInput(event, doc)) return;
		event.preventDefault();
		type(event.key, false);
	};
	const paste = (event: ClipboardEvent) => {
		if (!here || !focusFree() || !pane.isConnected || pane.closest('[hidden]')) return;
		const text = pasteIntoInput(event, doc);
		if (text === null) return;
		event.preventDefault();
		type(text, true);
	};
	doc.addEventListener('pointerdown', pointed, true);
	win.addEventListener('keydown', key, true);
	win.addEventListener('paste', paste, true);
	return () => {
		doc.removeEventListener('pointerdown', pointed, true);
		win.removeEventListener('keydown', key, true);
		win.removeEventListener('paste', paste, true);
	};
}
