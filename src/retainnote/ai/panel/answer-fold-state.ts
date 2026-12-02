import { useSyncExternalStore } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { foldAnswer, keptAnswerFolds, type AnswerFoldReply } from '../../api/answer-fold';
import { openSettings } from '../../shell/dialogs/ask';
import { keep, kept } from '../../common/kept';
import type { FoldLevel } from '@blog/answer-text/fold.ts';
import type { ModelFold } from '@blog/answer-text/fold-model.ts';

/**
 * 回答折叠 (after TextFold, Apache-2.0: THIRD_PARTY_NOTICES.md), what the panel keeps of it: the level a new answer is
 * read at (新回答默认层级: kept in this browser, 全文 until the author picks another in the panel's ⋯ menu); each
 * answer's own level once the author moved it (its bar under it, ⌥1–⌥5 on the one pointed at, ⌘ + the wheel or a
 * pinch over it; for this visit), and the parts of it opened in place (a paragraph clicked, a section by its heading:
 * till its level changes, as TextFold's reader opens one paragraph); and what the cheap model said of each answer it
 * was asked of (AI 折得更准, clicked; answer-folds.mjs: kept with the conversation on the server, read from there).
 */

const KEY = 'retainnote.ai.foldLevel';
const isLevel = (value: unknown): value is FoldLevel => Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 5;

let level: FoldLevel = kept<FoldLevel>(KEY, 1, isLevel);
/** Each answer's own level, once the author moved it. */
const levels = new Map<string, FoldLevel>();
/** Each answer's parts opened in place (@blog/answer-text/fold.ts keys: `u3`, `b5`, a heading's `h2`). */
const opens = new Map<string, ReadonlySet<string>>();
const NONE: ReadonlySet<string> = new Set();
/** The answer the pointer is on, or was on last (⌥1–⌥5 fold it). */
let pointed: string | null = null;
/** By `<conversation>/<answer>`: being asked, or what came back. */
const asked = new Map<string, { asking: true } | AnswerFoldReply>();
/** None to ask (`no-model`: no cheap model; `off`: turned off): not asked again till the page is loaded again. */
let noModel: '' | 'no-model' | 'off' = '';
let version = 0;
const listeners = new Set<() => void>();

function changed(): void {
	version++;
	for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

// Another window of the RetainNote (the AI window, 新窗口) picked another level for new answers: this one too.
if (typeof window !== 'undefined') {
	window.addEventListener('storage', (event) => {
		if (event.key !== KEY) return;
		const value = kept<FoldLevel>(KEY, 1, isLevel);
		if (value === level) return;
		level = value;
		changed();
	});
}

/** The level's name, as the bar under an answer and the menu say it. */
export function levelName(n: FoldLevel): string {
	return [t('全文'), t('关键句'), t('简述'), t('要点'), t('一句话')][n - 1]!;
}

/** What a level shows, said in the menu and on the bar's buttons. */
export function levelHint(n: FoldLevel): string {
	return [t('AI 写的每一个字'), t('每段一两句原话'), t('每段的要点和一句理由'), t('每段一句要点，代码、表格各一行'), t('整条回答一句话，和它讲了哪些')][n - 1]!;
}

/** 新回答默认层级. */
export function foldLevel(): FoldLevel {
	return level;
}

/** 新回答默认层级 set: every answer the author has not moved itself reads at it. */
export function setFoldLevel(n: FoldLevel): void {
	if (n === level) return;
	level = n;
	keep(KEY, n);
	changed();
}

export function useFoldLevel(): FoldLevel {
	return useSyncExternalStore(subscribe, () => level);
}

/** The level an answer is read at: its own, else 新回答默认层级. */
export function answerLevel(id: string): FoldLevel {
	return levels.get(id) ?? level;
}

export function useAnswerLevel(id: string): FoldLevel {
	return useSyncExternalStore(subscribe, () => answerLevel(id));
}

/** An answer read at `n` (what was opened of it folded again). */
export function setAnswerLevel(id: string, n: FoldLevel): void {
	if (n === answerLevel(id) && !opens.get(id)?.size) return;
	levels.set(id, n);
	opens.delete(id);
	changed();
}

/** The parts of an answer opened in place. */
export function useOpenParts(id: string): ReadonlySet<string> {
	return useSyncExternalStore(subscribe, () => opens.get(id) ?? NONE);
}

export function openParts(id: string): ReadonlySet<string> {
	return opens.get(id) ?? NONE;
}

/** The parts of an answer opened in place, set (a new set: what is drawn of it changes). */
export function setOpenParts(id: string, parts: Iterable<string>): void {
	const next = new Set(parts);
	if (next.size) opens.set(id, next);
	else opens.delete(id);
	changed();
}

/**
 * Each answer drawn folded (AnswerFold.tsx), how it is told a change is coming: it measures where its parts are now, for
 * them to move to their new places (and the part at `anchor`, or the element itself, to stay where it is on the screen).
 */
const morphers = new Map<string, (anchor?: Element | null) => void>();

export function onMorph(id: string, morph: (anchor?: Element | null) => void): () => void {
	morphers.set(id, morph);
	return () => {
		if (morphers.get(id) === morph) morphers.delete(id);
	};
}

/** An answer moved to level `n`, its parts moving there (⌥1–⌥5, its bar, a gesture over it). */
export function moveAnswer(id: string, n: FoldLevel, anchor?: Element | null): void {
	if (n === answerLevel(id) && !opens.get(id)?.size) return;
	morphers.get(id)?.(anchor);
	setAnswerLevel(id, n);
}

/** A part of an answer opened or closed in place, the parts moving (`anchor`: the part clicked stays where it is). */
export function toggleOpenPart(id: string, key: string, anchor?: Element | null): void {
	const next = new Set(openParts(id));
	if (next.has(key)) next.delete(key);
	else next.add(key);
	morphers.get(id)?.(anchor);
	setOpenParts(id, next);
}

/** What ⌘F opened in an answer to show a place found (one at a time: closed again as it steps on to another). */
let foundOpen: { id: string; key: string } | null = null;

/** A part opened to show a place ⌘F found in it (`key` null: what it opened before closed again, nothing opened). */
export function openForFind(id: string | null, key: string | null): void {
	const was = foundOpen;
	if (was && (was.id !== id || was.key !== key)) {
		const parts = new Set(openParts(was.id));
		if (parts.delete(was.key)) setOpenParts(was.id, parts);
	}
	foundOpen = null;
	if (!id || !key || openParts(id).has(key)) return;
	foundOpen = { id, key };
	setOpenParts(id, [...openParts(id), key]);
}

/** The answer the pointer is on (or was last): what ⌥1–⌥5 fold. */
export function pointAt(id: string): void {
	pointed = id;
}

export function pointedAnswer(): string | null {
	return pointed;
}

/** The folds kept for each conversation (read once, as one of its answers is first read folded). */
const keptFolds = new Map<string, Record<string, ModelFold> | 'reading'>();

/**
 * What the cheap model said of an answer: kept from before (read as an answer of the conversation is first read
 * folded: `want`), or asked now (askModelFold); meanwhile `asking`; none to ask, or it failed: `why` (`error`).
 */
export function useModelFold(conversation: string | undefined, item: string, want: boolean): { fold: ModelFold | null; asking: boolean; why: AnswerFoldReply['why']; error?: string } {
	useSyncExternalStore(subscribe, () => version);
	if (!conversation) return { fold: null, asking: false, why: '' };
	const folds = keptFolds.get(conversation);
	if (want && folds === undefined) {
		keptFolds.set(conversation, 'reading');
		// Read after this drawing (not while React draws).
		queueMicrotask(() => {
			keptAnswerFolds(conversation)
				.then((reply) => keptFolds.set(conversation, reply.folds ?? {}))
				.catch(() => keptFolds.delete(conversation))
				.finally(changed);
		});
	}
	const got = asked.get(`${conversation}/${item}`);
	if (got && 'asking' in got) return { fold: null, asking: true, why: '' };
	if (got?.fold) return { fold: got.fold, asking: false, why: '' };
	const was = folds && folds !== 'reading' ? folds[item] : undefined;
	if (was) return { fold: was, asking: false, why: '' };
	return got ? { fold: null, asking: false, why: got.why, error: got.error } : { fold: null, asking: false, why: '' };
}

/**
 * AI 折得更准, clicked under an answer: the cheap model asked to fold it (once: kept with the conversation). None set
 * up: 设置 › 自动帮你做, at its card of the cheap model, instead.
 */
export function askModelFold(conversation: string, item: string): void {
	if (noModel === 'no-model') {
		openSettings('auto', 'cheap-model');
		return;
	}
	const key = `${conversation}/${item}`;
	if (asked.get(key) && 'asking' in asked.get(key)!) return;
	asked.set(key, { asking: true });
	changed();
	foldAnswer(conversation, item)
		.then((reply) => {
			asked.set(key, reply);
			if (reply.why === 'no-model' || reply.why === 'off') noModel = reply.why;
			if (reply.why === 'no-model') openSettings('auto', 'cheap-model');
		})
		.catch((error: unknown) => asked.set(key, { fold: null, why: 'failed', error: error instanceof Error ? error.message : String(error) }))
		.finally(changed);
}

/** Why no answer is folded by a model, once known: `no-model` (none set up), `off` (turned off). */
export function useNoModel(): '' | 'no-model' | 'off' {
	return useSyncExternalStore(subscribe, () => noModel);
}
