import { useSyncExternalStore } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { foldAnswer, type AnswerFoldReply } from '../../api/answer-fold';
import { keep, kept } from '../../common/kept';
import type { FoldLevel } from '../answer-fold';
import type { ModelFold } from '../answer-fold-model';

/**
 * 回答折叠 (after TextFold, Apache-2.0: THIRD_PARTY_NOTICES.md), what the panel keeps of it: the level every answer is
 * read at (one for all, kept in this browser, 全文 until the author picks another; ⌥1–⌥5 or the menu by the input), the
 * answers opened whole (展开全文: that one only, till the level changes), and what the cheap model said of each answer
 * asked of it (answer-folds.mjs; once an answer, kept with the conversation on the server).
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

/**
 * What the cheap model said of an answer (`want`: it is read folded, and long enough): asked once (the server keeps it),
 * meanwhile `asking`; none to ask, or it failed: `why`.
 */
export function useModelFold(conversation: string | undefined, item: string, want: boolean): { fold: ModelFold | null; asking: boolean; why: AnswerFoldReply['why'] } {
	useSyncExternalStore(subscribe, () => version);
	const key = `${conversation}/${item}`;
	const got = conversation ? asked.get(key) : undefined;
	if (want && conversation && !got && !noModel) {
		asked.set(key, { asking: true });
		// Asked after this drawing (not while React draws).
		queueMicrotask(() => {
			foldAnswer(conversation, item)
				.then((reply) => {
					if (reply.why === 'no-model' || reply.why === 'off') noModel = reply.why;
					asked.set(key, reply);
				})
				// Not reached, refused (still being written): asked again when it is next drawn folded.
				.catch(() => asked.delete(key))
				.finally(changed);
		});
		return { fold: null, asking: true, why: '' };
	}
	if (!got) return { fold: null, asking: false, why: noModel };
	if ('asking' in got) return { fold: null, asking: true, why: '' };
	return { fold: got.fold, asking: false, why: got.why };
}

/** Why no answer is folded by a model, once known: `no-model` (none set up: the menu says where), `off`. */
export function useNoModel(): '' | 'no-model' | 'off' {
	return useSyncExternalStore(subscribe, () => noModel);
}
