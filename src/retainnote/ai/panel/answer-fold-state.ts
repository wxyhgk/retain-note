import { useSyncExternalStore } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { foldAnswer, keptAnswerFolds, type AnswerFoldReply } from '../../api/answer-fold';
import { openSettings } from '../../shell/dialogs/ask';
import { keep, kept } from '../../common/kept';
import type { FoldLevel } from '../answer-fold';
import type { ModelFold } from '../answer-fold-model';

/**
 * 回答折叠 (after TextFold, Apache-2.0: THIRD_PARTY_NOTICES.md), what the panel keeps of it: the level every answer is
 * read at (one for all, kept in this browser, 全文 until the author picks another; ⌥1–⌥5 or the panel's ⋯ menu), the
 * answers opened whole (展开全文: that one only, till the level changes), and what the cheap model said of each answer
 * it was asked of (AI 折得更准, clicked; answer-folds.mjs: kept with the conversation on the server, read from there).
 */

const KEY = 'retainnote.ai.foldLevel';
const isLevel = (value: unknown): value is FoldLevel => Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 5;

let level: FoldLevel = kept<FoldLevel>(KEY, 1, isLevel);
const opened = new Set<string>();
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

// Another window of the RetainNote (the AI window, 新窗口) picked another level: this one too.
if (typeof window !== 'undefined') {
	window.addEventListener('storage', (event) => {
		if (event.key !== KEY) return;
		const value = kept<FoldLevel>(KEY, 1, isLevel);
		if (value === level) return;
		level = value;
		opened.clear();
		changed();
	});
}

/** The level's name, as the menu and the line under an answer say it. */
export function levelName(n: FoldLevel): string {
	return [t('全文'), t('关键句'), t('简述'), t('要点'), t('一句话')][n - 1]!;
}

/** What a level shows, said in the menu. */
export function levelHint(n: FoldLevel): string {
	return [t('AI 写的每一个字'), t('每段一两句原话'), t('每段的要点和一句理由'), t('每段一句要点，代码、表格各一行'), t('整条回答一句话，和它讲了哪些')][n - 1]!;
}

export function foldLevel(): FoldLevel {
	return level;
}

/** Every answer read at `n` (those opened whole folded again). */
export function setFoldLevel(n: FoldLevel): void {
	if (n === level && !opened.size) return;
	level = n;
	opened.clear();
	keep(KEY, n);
	changed();
}

export function useFoldLevel(): FoldLevel {
	return useSyncExternalStore(subscribe, () => level);
}

/** Whether this answer is opened whole (展开全文). */
export function useOpened(id: string): boolean {
	return useSyncExternalStore(subscribe, () => opened.has(id));
}

export function setOpened(id: string, open: boolean): void {
	if (open) opened.add(id);
	else opened.delete(id);
	changed();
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
