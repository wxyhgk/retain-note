/**
 * The keys of what the AI asks the author (a question's choices, a leave asked), lifted from opencode
 * (packages/app/src/session/requests/question-keys.ts, MIT, Copyright (c) 2025 opencode) and DeepSeek Harness
 * (packages/client/ui-primitives/src/keyboard-composition.ts, ui-approval ApprovalCard.tsx, MIT, Copyright (c) 2026
 * DeepSeek): see THIRD_PARTY_NOTICES.md. Pure: what a key asks for; the cards do it.
 */

/** Where focus is in a question's card as a key goes down: on a choice, in words of one's own, or elsewhere in it. */
export type QuestionKeyZone = 'option' | 'input' | 'other';

export type QuestionKeyIntent =
	| { type: 'dismiss' }
	| { type: 'submit' }
	| { type: 'move'; step: 1 | -1 }
	| { type: 'edge'; to: 'first' | 'last' }
	| { type: 'number'; index: number }
	| { type: 'commit' }
	| { type: 'none' };

type Key = Pick<KeyboardEvent, 'key' | 'keyCode' | 'repeat' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'isComposing'>;

/**
 * One keydown in a question's card, as what it asks for: Esc skips it, ⌘↩ answers it, 1–9 pick a choice of the field
 * focus is in, ↑↓ (Home, End) move among its choices, Enter on a choice takes it and goes on. Space is the button's own
 * (it marks the choice focused). In words being typed, only Esc and ⌘↩; while an input method composes, nothing.
 */
export function questionKey(event: Key, context: { zone: QuestionKeyZone; count: number }): QuestionKeyIntent {
	// Enter and Esc while an input method composes confirm or cancel what it composes; Safari says those as keyCode 229.
	if (event.isComposing || event.keyCode === 229) return { type: 'none' };
	if (event.key === 'Escape') return event.metaKey || event.ctrlKey || event.altKey || event.shiftKey ? { type: 'none' } : { type: 'dismiss' };
	if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key === 'Enter') return event.repeat ? { type: 'none' } : { type: 'submit' };
	if (context.zone === 'input' || event.metaKey || event.ctrlKey || event.altKey) return { type: 'none' };
	if (/^[1-9]$/u.test(event.key)) {
		const index = Number(event.key) - 1;
		return event.repeat || index >= context.count ? { type: 'none' } : { type: 'number', index };
	}
	if (event.shiftKey) return { type: 'none' };
	if (context.zone === 'other' || context.count === 0) return { type: 'none' };
	if (event.key === 'ArrowDown') return { type: 'move', step: 1 };
	if (event.key === 'ArrowUp') return { type: 'move', step: -1 };
	if (event.key === 'Home') return { type: 'edge', to: 'first' };
	if (event.key === 'End') return { type: 'edge', to: 'last' };
	if (event.key === 'Enter') return event.repeat ? { type: 'none' } : { type: 'commit' };
	return { type: 'none' };
}

/**
 * A leave asked (permission card): Enter allows, Esc refuses, with focus in the card and not on one of its buttons
 * (Enter there is the button's) nor in something typed into; no modifier, not held down, not while composing.
 */
export function permissionKey(event: Key & { target: EventTarget | null }): 'allow' | 'reject' | null {
	if (event.key !== 'Enter' && event.key !== 'Escape') return null;
	if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.repeat || event.isComposing || event.keyCode === 229) return null;
	const target = typeof Element !== 'undefined' && event.target instanceof Element ? event.target : null;
	if (target?.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) return null;
	if (event.key === 'Enter' && target?.closest('button, a[href], [role="button"]')) return null;
	return event.key === 'Enter' ? 'allow' : 'reject';
}

/**
 * An input method's composing, as a card's key handler needs it: Safari sends the Enter that ends a composition after
 * `compositionend` (its isComposing false by then), so that one keydown is taken as part of it too, until its keyup.
 */
export function compositionGuard(): {
	start(): void;
	end(): void;
	release(): void;
	guards(event: Pick<KeyboardEvent, 'isComposing' | 'keyCode'>): boolean;
} {
	let composing = false;
	let ended = false;
	return {
		start: () => {
			composing = true;
		},
		end: () => {
			composing = false;
			ended = true;
		},
		release: () => {
			ended = false;
		},
		guards: (event) => {
			const guarded = composing || ended || event.isComposing || event.keyCode === 229;
			ended = false;
			return guarded;
		},
	};
}

/**
 * A choice's label as the AI wrote it, its 「(推荐)」 / 「(Recommended)」 taken off to be shown as a tag (DeepSeek Harness's
 * parseRecommendedLabel); the answer is still what was written.
 */
export function recommended(label: string): { label: string; recommended: boolean } {
	const suffix = /\s*(?:\((?:recommended|推荐)\)|（(?:recommended|推荐)）)\s*$/iu;
	return suffix.test(label) ? { label: label.replace(suffix, ''), recommended: true } : { label, recommended: false };
}
