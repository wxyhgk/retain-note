import './editor-touches.css';
import { animate } from 'motion';
// The system's "reduce motion" heeded (motion-tokens.ts sets it for all of motion).
import '../ui/motion-tokens';

/**
 * The RetainNote's small touches of motion, after ArcMD (MIT, Copyright (c) 2026 ArcMD contributors;
 * `internal/editor/view.go`, `images.go`): its behaviour and numbers, written again for the DOM. The editor's own
 * (tasks, columns) are in @blog/editor-kit/blocks/touches.ts.
 *
 * - A copy button clicked pops (160 ms, `1 + 0.08·sin(πu)`): the code blocks', the AI panel's, a code file's, a link's.
 * - Files dragged over the article: a dashed slot where they would go (松手插入图片), and a small card tilted −4.5°
 *   beside the pointer (upright under `prefers-reduced-motion`). The browser's own drag image (the system's, for
 *   files from Finder) cannot be replaced by a page, so the card goes beside it, as ArcMD's does beside its own.
 */

const COPY_BUTTONS = '.copy-button, .ai-copy, .code-file-copy, .link-copy-button';

let popping = false;

/** Copy buttons anywhere in the RetainNote pop when clicked (once for the window), with motion. */
export function popCopyButtons(): void {
	if (popping) return;
	popping = true;
	document.addEventListener(
		'click',
		(event) => {
			const button = (event.target as Element | null)?.closest?.<HTMLElement>(COPY_BUTTONS);
			if (!button) return;
			// A small swell and back (motion: 1 → 1.08 → 1, 0.16 s).
			animate(button, { scale: [1, 1.08, 1] }, { duration: 0.16, ease: 'easeInOut' });
		},
		true,
	);
}

/** lucide's (ISC) picture and file, for the card. */
const PICTURE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>';
const FILE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/></svg>';

let slot: HTMLElement | null = null;
let card: HTMLElement | null = null;
let hiding = 0;
let watching = false;

/** Where dropped files would go: a line across the article at `y` (window px), from `left`, `width` wide. */
export type DropLine = { y: number; left: number; width: number };

/** Shows the drop slot at `line` saying `label`, and the card at the pointer (`x`, `y`); `pictures`: all are pictures. */
export function showFileDrop(line: DropLine, pointer: { x: number; y: number }, label: string, pictures: boolean): void {
	window.clearTimeout(hiding);
	if (!slot) {
		slot = document.createElement('div');
		slot.className = 'file-drop-slot';
		slot.setAttribute('aria-hidden', 'true');
		card = document.createElement('div');
		card.className = 'file-drop-card';
		card.setAttribute('aria-hidden', 'true');
	}
	if (!watching) {
		watching = true;
		// Let go anywhere (in another panel, outside the window), or the drag given up: gone.
		for (const type of ['drop', 'dragend'] as const) window.addEventListener(type, () => hideFileDrop(), true);
	}
	if (!slot.isConnected) document.body.append(slot, card!);
	if (slot.textContent !== label) slot.textContent = label;
	slot.style.transform = `translate(${Math.round(line.left)}px, ${Math.round(line.y - 14)}px)`;
	slot.style.width = `${Math.max(48, Math.round(line.width))}px`;
	const icon = pictures ? 'picture' : 'file';
	if (card!.dataset.icon !== icon) {
		card!.dataset.icon = icon;
		card!.innerHTML = `<span class="file-drop-card-photo">${pictures ? PICTURE : FILE}</span><span class="file-drop-card-bar"></span>`;
	}
	card!.style.left = `${Math.round(pointer.x + 14)}px`;
	card!.style.top = `${Math.round(pointer.y - 46)}px`;
}

/** The drag left the article: the slot and card go, unless it comes back at once (moving from one block to another). */
export function leaveFileDrop(): void {
	window.clearTimeout(hiding);
	hiding = window.setTimeout(hideFileDrop, 80);
}

export function hideFileDrop(): void {
	window.clearTimeout(hiding);
	slot?.remove();
	card?.remove();
}
