// From Kettu: src/shared/artifact-comments.ts, src/renderer/src/features/session/entries/reply-quote.ts,
// src/renderer/src/stores/file-reviews.ts and src/shared/artifact-document-anchors.ts (adapted).
import { t } from '@blog/i18n/index.mjs';
import { createStore, type Store } from '../../common/create-store.ts';

export type Passage = { offset: number; selected: string; before: string; after: string };
export type FileAnchor = { slug: string; path: string; from: number; to: number; text: string; dirty: boolean; prefix?: string; suffix?: string };
export type NoteAnchor = { kind: 'note'; slug: string; title: string; from: number; to: number; text: string; passage: Passage; block: string; token: string };
export type AnswerAnchor = { kind: 'answer'; item: string; text: string; passage: Passage };
export type Anchor = NoteAnchor | AnswerAnchor | (FileAnchor & { kind: 'file' });
export type Annotation = { id: string; source: Anchor; question: string; staged?: string };

export function passageAt(text: string, offset: number, selected: string): Passage {
	return { offset, selected, before: text.slice(Math.max(0, offset - 48), offset), after: text.slice(offset + selected.length, offset + selected.length + 48) };
}

/** Exact words first. Use the surrounding characters to disambiguate duplicates, including Chinese sentences. */
export function findPassage(text: string, passage: Passage): number | null {
	const { offset, before, after, selected } = passage;
	if (!selected) return null;
	let best: number | null = null;
	let score = -1;
	for (let at = text.indexOf(selected); at !== -1; at = text.indexOf(selected, at + 1)) {
		let left = 0;
		let right = 0;
		while (left < before.length && text[at - 1 - left] === before.at(-1 - left)) left++;
		while (right < after.length && text[at + selected.length + right] === after[right]) right++;
		const value = 2 * (left + right) + Number(offset === at);
		if (value > score) {
			best = at;
			score = value;
		} else if (value === score) best = null;
	}
	return best;
}

export function fileLocationMatches(file: FileAnchor, text: string): boolean {
	const lines = text.replace(/\r\n?/gu, '\n').split('\n');
	const actual = lines.slice(file.from - 1, file.to).join('\n');
	if (file.prefix !== undefined && file.suffix !== undefined) return actual === file.prefix + file.text + file.suffix;
	return actual.includes(file.text);
}

export function anchorName(source: Anchor): string {
	if (source.kind === 'answer') return t('回答 {item} · 第 {at} 字', { item: source.item, at: source.passage.offset + 1 });
	const label = source.kind === 'file' ? 'blog/' + source.slug + '/' + source.path : t('《{title}》 · {slug}', source);
	if (!source.from) return label;
	const lines = source.from === source.to ? 'L' + source.from : 'L' + source.from + '–' + source.to;
	return label + ' · ' + lines + (source.kind === 'file' && source.dirty ? t('（未保存）') : '');
}

/** The stored version of each staged paragraph is also its receipt key. Subsequent edits invalidate that key. */
export function stageAnnotations(list: Annotation[], draft: string) {
	const staged = list.map((note, i) => {
		if (note.staged && draft.includes(note.staged)) return note;
		const text = t('【批注 {number} · {source}】\n原文｜{text}\n问题｜{question}', {
			number: i + 1, source: anchorName(note.source), text: note.source.text.replace(/\n/gu, '\n　'), question: note.question.trim(),
		});
		draft = [draft.trimEnd(), text].filter(Boolean).join('\n\n');
		return { ...note, staged: text };
	});
	return { draft, list: staged };
}

type State = { list: Annotation[]; unsaved: boolean };
const caches = new Map<string, Store<State>>();
const keyOf = (id: string) => 'retainnote.annotations.v1.' + id;

function load(id: string): Annotation[] {
	try {
		const data: unknown = JSON.parse(localStorage.getItem(keyOf(id)) ?? '[]');
		if (!Array.isArray(data)) return [];
		return data.filter(entry => typeof entry?.id === 'string' && typeof entry.question === 'string'
			&& typeof entry.source?.text === 'string' && (!entry.staged || typeof entry.staged === 'string')
			&& (entry.source.kind === 'file' || (['answer', 'note'].includes(entry.source.kind) && typeof entry.source.passage?.selected === 'string')));
	} catch {
		return [];
	}
}

export function annotations(id: string) {
	let store = caches.get(id);
	if (!store) {
		store = createStore<State>({ list: load(id), unsaved: false });
		caches.set(id, store);
	}
	return store;
}

export function saveAnnotations(id: string, list: Annotation[]) {
	let unsaved = false;
	try {
		if (list.length) localStorage.setItem(keyOf(id), JSON.stringify(list));
		else localStorage.removeItem(keyOf(id));
	} catch {
		unsaved = true;
	}
	annotations(id).set({ list, unsaved });
}

if (typeof window !== 'undefined') window.addEventListener('storage', event => {
	for (const [id, store] of caches) {
		if (event.key === keyOf(id) && !store.get().unsaved) store.set({ list: load(id) });
	}
});

export function annotate(id: string, source: Anchor) {
	const entry: Annotation = { id: crypto.randomUUID(), source, question: '' };
	saveAnnotations(id, [...annotations(id).get().list, entry]);
}

export function sentAnnotations(id: string, text: string) {
	const sent = new Map<string, string>();
	for (const note of annotations(id).get().list) {
		if (note.staged && text.includes(note.staged)) sent.set(note.id, note.staged);
	}
	return () => {
		if (!sent.size) return;
		const list = annotations(id).get().list;
		const left = list.filter(note => !note.staged || sent.get(note.id) !== note.staged);
		if (left.length !== list.length) saveAnnotations(id, left);
	};
}
