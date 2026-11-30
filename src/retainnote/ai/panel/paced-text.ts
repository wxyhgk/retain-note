import { useEffect, useReducer, useState } from 'react';

/**
 * An answer's words as they stream in, shown at a pace when many come at once: more than `TEXT_RENDER_IMMEDIATE`
 * characters behind, a slice every `TEXT_RENDER_PACE_MS` (cut after a space or a mark of punctuation), not all of it in
 * one jump; fewer, at once. Not streaming (the turn over, an answer opened again): all of it, at once.
 *
 * Ported from opencode (MIT, Copyright (c) 2025 opencode): packages/session-ui/src/message/paced-text-machine.ts (the
 * machine as it is; Chinese punctuation added to where a slice may end). See THIRD_PARTY_NOTICES.md.
 */

export const TEXT_RENDER_PACE_MS = 24;

/** A backlog up to this many characters shows at once; a larger one in paced slices. */
export const TEXT_RENDER_IMMEDIATE = 512;

const TEXT_RENDER_SNAP = /[\s.,!?;:)\]，。！？；：、）】」』》]/u;

/**
 * `synced` shows the latest text. `pacing` shows a prefix of `target` more than `TEXT_RENDER_IMMEDIATE` characters
 * behind it and waits one step, numbered `attempt`. This runs at every word streamed in, so an event that changes
 * nothing returns the same state.
 */
export type PacedTextState =
	| { readonly status: 'synced'; readonly shown: string; readonly attempts: number }
	| { readonly status: 'pacing'; readonly shown: string; readonly target: string; readonly attempt: number };

export type PacedTextEvent = { readonly type: 'sync'; readonly text: string; readonly live: boolean } | { readonly type: 'tick'; readonly attempt: number };

export function createPacedTextState(text: string): PacedTextState {
	return { status: 'synced', shown: text, attempts: 0 };
}

function nextSliceEnd(text: string, start: number): number {
	const end = Math.min(text.length, start + Math.min(256, Math.ceil((text.length - start) / 4)));
	const max = Math.min(text.length, end + 8);
	for (let at = end; at < max; at += 1) {
		if (TEXT_RENDER_SNAP.test(text[at]!)) return at + 1;
	}
	return end;
}

export function transitionPacedText(state: PacedTextState, event: PacedTextEvent): PacedTextState {
	if (event.type === 'tick') {
		if (state.status !== 'pacing' || event.attempt !== state.attempt) return state;
		if (state.target.length - state.shown.length <= TEXT_RENDER_IMMEDIATE) return { status: 'synced', shown: state.target, attempts: state.attempt };
		const end = nextSliceEnd(state.target, state.shown.length);
		if (end >= state.target.length) return { status: 'synced', shown: state.target, attempts: state.attempt };
		return { status: 'pacing', shown: state.target.slice(0, end), target: state.target, attempt: state.attempt + 1 };
	}
	const text = event.text;
	if (state.status === 'synced' && text === state.shown) return state;
	if (state.status === 'pacing' && event.live && text === state.target) return state;
	// The length first: an ordinary word streamed in never scans the whole answer for its start.
	if (!event.live || text.length - state.shown.length <= TEXT_RENDER_IMMEDIATE || !text.startsWith(state.shown)) {
		return { status: 'synced', shown: text, attempts: state.status === 'pacing' ? state.attempt : state.attempts };
	}
	// Words coming during a step keep its attempt: a steady stream cannot put the next slice off.
	if (state.status === 'pacing') return { status: 'pacing', shown: state.shown, target: text, attempt: state.attempt };
	return { status: 'pacing', shown: state.shown, target: text, attempt: state.attempts + 1 };
}

/** What a live answer has been shown of, by its key: drawn again (its row scrolled away and back), on from there. */
const shownOf = new Map<string, number>();

/**
 * `text` as it is to be shown now (`live`: it is being streamed in). A live answer first drawn with much of it already
 * (it came in one large piece): from what was shown of it before (`key`), else from its start, a slice at a time.
 */
export function usePacedText(text: string, live: boolean, key?: string): string {
	const [state, dispatch] = useReducer(transitionPacedText, null, (): PacedTextState => {
		if (!live) return createPacedTextState(text);
		const known = key === undefined ? undefined : shownOf.get(key);
		return transitionPacedText(createPacedTextState(known === undefined ? '' : text.slice(0, known)), { type: 'sync', text, live: true });
	});
	useEffect(() => dispatch({ type: 'sync', text, live }), [text, live]);
	useEffect(() => {
		if (state.status !== 'pacing') return;
		const attempt = state.attempt;
		const timer = setTimeout(() => dispatch({ type: 'tick', attempt }), TEXT_RENDER_PACE_MS);
		return () => clearTimeout(timer);
	}, [state]);
	useEffect(() => {
		if (key === undefined) return;
		if (live) shownOf.set(key, state.shown.length);
		else shownOf.delete(key);
	}, [key, live, state.shown]);
	// Not live, the whole of it straight away; a little more come while in step, too (not a frame later, as the
	// effect would have it).
	if (!live || (state.status === 'synced' && text.length - state.shown.length <= TEXT_RENDER_IMMEDIATE)) return text;
	return state.shown;
}

/**
 * An answer that came whole, just now: an AI that sends its answer only once it is written (DeepSeek Harness's ACP
 * sends no words as they come), or one large piece. Let out from its start in about `REVEAL_MS`, whatever its length,
 * faded in with the caret after it as words streamed in are (`revealing`: drawn as streaming), so it reads as written,
 * not as a jump. One of a few words is shown as it is (a streamed answer's first piece is that); one shown before
 * (`key`: drawn again, its row scrolled away and back, another conversation and back), at once.
 */
export const REVEAL_MS = 900;
export const REVEAL_FROM = 24;
const revealed = new Set<string>();

/** Where the next step of a reveal ends: an even share of the whole per step, not inside a character's surrogate pair. */
export function revealStep(shown: number, text: string): number {
	let end = Math.min(text.length, shown + Math.max(2, Math.ceil(text.length / (REVEAL_MS / TEXT_RENDER_PACE_MS))));
	const code = text.charCodeAt(end - 1);
	if (end < text.length && code >= 0xd800 && code <= 0xdbff) end += 1;
	return end;
}

/** `text` let out from its start when it `arrived` whole just now (decided once, as it is first drawn). */
export function useArrivedReveal(text: string, arrived: boolean, key?: string): { shown: string; revealing: boolean } {
	// How much is shown; -1: all of it (not revealing, or done).
	const [count, setCount] = useState(() => (arrived && text.length >= REVEAL_FROM && !(key !== undefined && revealed.has(key)) ? 0 : -1));
	useEffect(() => {
		if (count < 0) {
			// Shown whole, let out or not (streamed in, its first words few): drawn again, at once. Kept only once let out,
			// a streamed answer opened again within seconds (another conversation, then this one) was let out anew from its
			// start, the conversation too short meanwhile to be put back where it was read.
			if (key !== undefined) revealed.add(key);
			return;
		}
		if (count >= text.length) {
			setCount(-1);
			return;
		}
		const timer = setTimeout(() => setCount((now) => (now < 0 ? now : revealStep(now, text))), TEXT_RENDER_PACE_MS);
		return () => clearTimeout(timer);
	}, [count, text, key]);
	if (count < 0) return { shown: text, revealing: false };
	return { shown: text.slice(0, count), revealing: true };
}
