// After TextFold's plugins/textfold/hooks/fold.ts and textfold/ladder.py (Apache-2.0, https://github.com/chenxiachan/textfold;
// THIRD_PARTY_NOTICES.md).
//
// An AI's answer folded to fewer words, level by level, as TextFold's reader folds a text: each unit (a paragraph, a
// list item, a quote) has a ladder, Full ⊃ Key ⊃ Brief ⊃ Takeaway ⊃ Topic (ladder.py), and a level shows each unit at its
// rung. Here, with no model asked (ladder.py `local`): Key, the sentence that reads most like the point and the one after
// it, as written; Brief, that sentence; Takeaway, its head cut at a clause's edge within a budget; Topic, the takeaway's
// first noun-ish run. A Chinese unit's point is not always its first sentence (`claimAt`: a lead-in or a condition opens
// many); an English one's is. Asked of a model (fold-model.ts), the same ladder comes back written by it, its Key
// the sentences it picked, as written.
//
// Changed from TextFold's: the answer cut into its blocks by our own Markdown's parser (articleParser, as
// display-blocks.ts cuts it for the panel: `$$` formulas, the plugins' fences, GFM tables, footnotes); a sentence never
// ended inside a formula (`$…$`, `\(…\)`), code or a link; a callout's `[!TIP]` line kept with what is under it; an AI's
// pleasantries (好的！, 希望对你有帮助, Hope this helps…) folded away below 全文; code, tables, formulas and the plugins'
// blocks not units: kept whole down to 简述, a line saying what they were at 要点. Its sentences are cut by sentences.ts,
// its pleasantries told by rules.ts (the rules `pleasantry-opening`, `pleasantry-closing`).

import type { List, ListItem, Root as MdastRoot, RootContent } from 'mdast';

import { t } from '@blog/i18n/index.mjs';
import { readCalloutLook } from '@blog/markdown/callouts/callouts.mjs';
import { articleParser } from '@blog/markdown/syntax.mjs';
import { isClosingPleasantry, isOpeningPleasantry, lineEndings } from './rules.ts';
import { balance, CJK_ALL, CJK_END, isCjk, joinLines, joinSentences, pastWhole, plain, sentencesOf } from './sentences.ts';

export { firstSentence, joinSentences, plain, sentencesOf } from './sentences.ts';

/** 1 全文 (as written), 2 关键句 (Key), 3 简述 (Brief), 4 要点 (Takeaway), 5 一句话 (the answer's takeaway, and its topics). */
export type FoldLevel = 1 | 2 | 3 | 4 | 5;
export const FOLD_LEVELS: readonly FoldLevel[] = [1, 2, 3, 4, 5];

/** Where a fold came from: `rule`, these rules on the answer's own sentences; `model`, a second model asked. */
export type FoldSource = 'rule' | 'model';
/** A fold of an answer: its Markdown, how many words the answer has and the fold shows, where it came from. */
/**
 * A fold of an answer: its Markdown, how many words the answer has and the fold shows, where it came from; `originals`,
 * each block of it (as the panel cuts it into blocks: a paragraph, an item, a code block's line…) by its first line, in
 * order, with what it stands for as written (what its handle drags, copies, puts in the page: never the fold's …).
 */
export type Folded = { text: string; total: number; shown: number; source: FoldSource; model?: string; originals?: Original[] };
/** A part of a fold: as shown, what it stands for as written, its key (a unit's `u3`, a block's `b5`, a heading's `h2`, `gist`, `topics`), whether it is opened in place. */
export type Original = { folded: string; original: string; key?: string; open?: boolean };

// ——— Blocks and units ———

type BlockKind = 'heading' | 'code' | 'picture' | 'list' | 'table' | 'quote' | 'para' | 'rule' | 'kept';
export type Block = { kind: BlockKind; source: string; node: RootContent; language?: string };

/**
 * What folds: a paragraph, a quote, a list's item (`depth` 0 at the top), its sentences as written (Markdown) once an
 * AI's pleasantries are taken off them. `more`: an item says more than its first paragraph.
 */
export type Unit = {
	id: number;
	block: number;
	kind: 'para' | 'quote' | 'item';
	sentences: string[];
	depth: number;
	marker: string;
	indent: string;
	callout: string | null;
	more: boolean;
	/** What it is as written (an item: with its marker and what is nested in it). */
	source: string;
};

type Positioned = { position?: { start: { offset?: number; column: number }; end: { offset?: number } } };
const sourceOf = (markdown: string, node: Positioned): string => {
	const { start, end } = node.position ?? {};
	return start?.offset === undefined || end?.offset === undefined ? '' : markdown.slice(start.offset, end.offset);
};

/** What else the panel draws as a picture, not as code: a formula's fence, an SVG, a Mermaid diagram (ai/drawings/). */
const PICTURE_FENCES = new Set(['math', 'latex', 'katex', 'svg', 'mermaid']);

export type FoldOptions = {
	/** Whether a fence of this language is drawn as a picture (a plugin's block: ```smiles, ```energy, ```widget…). */
	picture?(language: string): boolean;
};

/** A Markdown text as its top blocks, cut by our Markdown's parser (as the panel draws them: ai-streamdown.tsx). */
export function blocks(md: string, options: FoldOptions = {}): Block[] {
	const markdown = lineEndings(md);
	const tree = articleParser.parse(markdown) as MdastRoot;
	const out: Block[] = [];
	for (const node of tree.children) {
		const source = sourceOf(markdown, node);
		let kind: BlockKind = 'para';
		let language: string | undefined;
		if (node.type === 'heading') kind = 'heading';
		else if (node.type === 'code') {
			language = (node.lang ?? '').toLowerCase();
			kind = language && (PICTURE_FENCES.has(language) || options.picture?.(language)) ? 'picture' : 'code';
		} else if (node.type === 'math') kind = 'picture';
		else if (node.type === 'list') kind = 'list';
		else if (node.type === 'table') kind = 'table';
		else if (node.type === 'blockquote') kind = 'quote';
		else if (node.type === 'thematicBreak' || node.type === 'html') kind = 'rule';
		// Link definitions: needed by what is kept, shown by nothing.
		else if (node.type === 'definition') kind = 'kept';
		out.push({ kind, source, node, language });
	}
	return out;
}

/** A quote's lines without their `>`; a callout's marker line (`[!TIP] 标题`) apart, with the comment of its own look under it. */
function quoteParts(source: string): { callout: string | null; text: string } {
	const lines = source.split('\n').map((line) => line.replace(/^\s*>\s?/u, ''));
	const callout = /^\[![A-Za-z]+\][+-]?/u.test(lines[0]?.trim() ?? '');
	const head = !callout ? 0 : readCalloutLook(lines[1]) ? 2 : 1;
	return { callout: callout ? lines.slice(0, head).map((line) => line.trim()).join('\n> ') : null, text: joinLines(lines.slice(head)) };
}

/** An answer's units, in reading order (each item of a list, nested ones too), an AI's pleasantries taken off them. */
export function unitsOf(bs: Block[], markdown: string): Unit[] {
	const units: Unit[] = [];
	const add = (unit: Omit<Unit, 'id'>) => units.push({ ...unit, id: units.length });
	const items = (list: List, block: number, depth: number) => {
		for (const item of list.children as ListItem[]) {
			const start = item.position?.start.offset ?? 0;
			const first = item.children[0];
			const firstStart = first?.position?.start.offset;
			const marker = (firstStart !== undefined ? markdown.slice(start, firstStart) : '- ').trimEnd() || '-';
			const indent = ' '.repeat(Math.max(0, (item.position?.start.column ?? 1) - 1));
			const text = first?.type === 'paragraph' ? joinLines(sourceOf(markdown, first).split('\n')) : '';
			const more = item.children.some((child) => child !== first && child.type !== 'list') || (first !== undefined && first.type !== 'paragraph');
			add({ block, kind: 'item', sentences: sentencesOf(text), depth, marker, indent, callout: null, more, source: sourceOf(markdown, item).trim() });
			for (const child of item.children) if (child.type === 'list') items(child, block, depth + 1);
		}
	};
	bs.forEach((b, block) => {
		if (b.kind === 'para') add({ block, kind: 'para', sentences: sentencesOf(joinLines(b.source.split('\n'))), depth: 0, marker: '', indent: '', callout: null, more: false, source: b.source.trim() });
		else if (b.kind === 'quote') {
			const { callout, text } = quoteParts(b.source);
			add({ block, kind: 'quote', sentences: sentencesOf(text), depth: 0, marker: '', indent: '', callout, more: false, source: b.source.trim() });
		} else if (b.kind === 'list') items(b.node as List, block, 0);
	});
	politeness(units);
	return units;
}

/**
 * The first two prose units' opening pleasantries, the last two's closing ones, taken off (their sentences): the rules
 * `pleasantry-opening`, `pleasantry-closing` (rules.ts), on a unit's sentences.
 */
function politeness(units: Unit[]): void {
	const prose = units.filter((unit) => unit.depth === 0);
	for (const unit of prose.slice(0, 2)) {
		while (unit.sentences.length && isOpeningPleasantry(unit.sentences[0]!)) unit.sentences.shift();
	}
	for (const unit of prose.slice(-2)) {
		while (unit.sentences.length && isClosingPleasantry(unit.sentences.at(-1)!)) unit.sentences.pop();
	}
}


/** Words of a text, as read: a Chinese or Japanese character one, a Latin word one; code left out. */
export function words(md: string) {
	const plainText = md.replace(/```[\s\S]*?```/gu, ' ');
	const cjk = (plainText.match(CJK_ALL) ?? []).length;
	const latin = (plainText.replace(CJK_ALL, ' ').match(/[A-Za-z0-9][\w'’-]*/gu) ?? []).length;
	return cjk + latin;
}

/** CJK share among word characters (ladder.py `_cjk_share`). */
function cjkShare(text: string): number {
	const chars = [...text].filter((c) => /[\p{L}\p{N}]/u.test(c) || isCjk(c));
	return chars.length ? chars.filter(isCjk).length / chars.length : 0;
}

/** Below this many words a reply is read whole: there is nothing in "Done, the tests pass." to fold. */
export const MIN_WORDS = 80;
/** A fold must hide at least this share of a reply, or the reader would not see that anything changed. */
export const MIN_HIDDEN = 0.25;

/** Words as reading effort: a Chinese or Japanese character reads as about 1/1.6 of an English word. */
function reading(md: string) {
	const plainText = md.replace(/```[\s\S]*?```/gu, ' ');
	const cjk = (plainText.match(CJK_ALL) ?? []).length;
	return words(md) - cjk + cjk / 1.6;
}

/** Whether a reply is worth showing folded: long enough to need it, and the fold hides enough of it. */
export function worthFolding(md: string, folded: string) {
	const all = reading(md);
	return all >= MIN_WORDS && 1 - reading(folded) / all >= MIN_HIDDEN;
}

// ——— The ladder without a model (ladder.py) ———

/** ladder.py BUDGET, CJK_BUDGET: words (English), characters (Chinese). */
export const BUDGET = { takeaway: 14, reason: 22, topic: 3 } as const;
export const CJK_BUDGET = { takeaway: 40, reason: 60, topic: 8 } as const;

const CJK_EDGE = '。！？；'; // i18n-ignore: punctuation
const CJK_SOFT = '，、：'; // i18n-ignore: punctuation
const CJK_FILLER = ['随着', '根据', '由于', '因此', '但是', '而且', '并且', '不过', '然而', '所以', '如果', '虽然', '尽管', '目前', '首先', '其次', '再次', '最后', '此外', '另外', '同时', '综上', '总之', '基于', '鉴于', '针对', '对于', '关于', '近年来', '当前', '实践中', '从我国', '从中国', '总结一下', '综上所述', '总的来说', '简单来说', '简而言之', '换句话说', '也就是说']; // i18n-ignore: matched
const FILLER_SORTED = [...CJK_FILLER].sort((a, b) => b.length - a.length);
const CJK_NUMERAL = '一二三四五六七八九十百千'; // i18n-ignore: matched
const CJK_ORDINAL_RE = new RegExp(`^(?:第[${CJK_NUMERAL}]|其[一二三四]|一[二三是])`, 'u'); // i18n-ignore: matched
const CJK_SECTION_TAIL = ['节', '章', '编', '条', '款', '项', '部分']; // i18n-ignore: matched
const CJK_ORDINAL_TAIL = ['第一', '第二', '第三', '第四', '一是', '二是', '三是']; // i18n-ignore: matched
const CJK_TOPIC_TAIL = '的地得了着与和及或'; // i18n-ignore: matched
const CJK_DANGLER = '主是支第被把将能可各每'; // i18n-ignore: matched
const CJK_TOPIC_EDGE = `${CJK_EDGE}${CJK_SOFT}.,;:!?`;
const CJK_MARKERS = '①②③④⑤⑥⑦⑧⑨⑩⑴⑵⑶⑷⑸⑹⑺⑻⑼⑽⒈⒉⒊⒋⒌⒍⒎⒏⒐⒑⁰¹²³⁴⁵⁶⁷⁸⁹†‡§¶';
const CJK_LABEL_RE = /^(?:图|表|Figure|Fig\.?|Tab\.?|Table)\s*\d+(?:\s*[-–—]\s*\d+)?\s*/u; // i18n-ignore: matched
const CJK_TAIL_PUNCT = `${CJK_EDGE}${CJK_SOFT}.,;:!?)）】]」』”’"'`; // i18n-ignore: punctuation

/** A Chinese unit's point (ladder.py CJK_CLAIM), and how a lead-in or a condition opens one (CJK_COND_LEAD). */
const CJK_CLAIM = ['认为', '主张', '应当', '应该', '需要', '必须', '旨在', '在于', '而是', '可见', '因此', '所以', '证明', '表明', '说明', '标志', '意味着', '构成', '属于', '界定', '确立', '即：', '关键', '结论', '答案', '原因是', '是因为']; // i18n-ignore: matched
/** What opens a sentence that leans on the one before. */
const ANAPHOR = /^(?:它们?|这(?:些|个|种|样|里|就|是)?|那(?:些|个|么)?|该|此|其|上述|以上|前者|后者)/u; // i18n-ignore: matched
const CJK_COND_LEAD = ['而如果', '如果', '若', '倘若', '假如', '尽管', '虽然', '由于', '随着', '鉴于', '但是']; // i18n-ignore: matched

// Apparatus (ladder.py is_apparatus): a contents line, a footnote. Folds to nothing below 全文.
const TOC_LINE = /[.．…·]\s*[.．…·]\s*[.．…·]/u;
const CITE_MARK = /\[[A-Za-z/]+\]|出版社|学报|：\s*第?\s*\d{1,4}\s*[-–—]\s*\d{1,4}|pp?\.\s*\d|\bDOI\b|\bISSN\b|CN:\s*\d|[EMDJ]B\/OL|https?:\/\/|www\./u; // i18n-ignore: matched
const FOOT_START = /^\s*[①②③④⑤⑥⑦⑧⑨⑩]\s*/u;
const FOOT_NOTE = /^\s*[①②③④⑤⑥⑦⑧⑨⑩]?\s*《[^》]{2,30}》\s*第\s*\d+\s*条/u; // i18n-ignore: matched

/** A unit that is a text's plumbing, not its argument (ladder.py is_apparatus). */
export function isApparatus(text: string): boolean {
	const s = text.trim();
	if (!s) return true;
	if (s.length < 120 && TOC_LINE.test(s)) return true;
	if (FOOT_START.test(s)) {
		if (CITE_MARK.test(s)) return true;
		if (FOOT_NOTE.test(s) || /参见|前引|同前注/u.test(s)) return true; // i18n-ignore: matched
		const letters = [...s].filter((c) => /\p{L}/u.test(c));
		const ascii = letters.filter((c) => /[A-Za-z]/u.test(c)).length / Math.max(1, letters.length);
		if (ascii > 0.6 && s.length < 300) return true;
	}
	return false;
}

/** Which of a Chinese unit's first four sentences reads most like its point (ladder.py `_claim_sentence`). */
export function claimAt(sentences: string[]): number {
	let best = 0;
	let bestScore = -99;
	sentences.slice(0, 4).forEach((sentence, i) => {
		const s = plain(sentence);
		if ([...s].length < 10) return;
		let score = 0.4 - 0.6 * i;
		if (CJK_CLAIM.some((mark) => s.includes(mark))) score += 3;
		if (s.includes('：') || s.includes(':')) score += 1.5;
		if (CJK_COND_LEAD.some((mark) => s.startsWith(mark))) score -= 2.5;
		// Ours: one that opens on what was said before it (它, 这, 该…) does not stand alone (as ladder.py asks of a
		// written line), and an AI's answer more often opens with its point than a thesis does.
		if (i > 0 && ANAPHOR.test(s)) score -= 2.5;
		if (score > bestScore) {
			best = i;
			bestScore = score;
		}
	});
	return best;
}

/** A token of a sentence: a word (a Chinese character, a Latin word, a formula, code, a link) or what is between. */
type Tok = { t: string; word: boolean };

function tokens(text: string): Tok[] {
	const out: Tok[] = [];
	for (let i = 0; i < text.length; ) {
		const whole = pastWhole(text, i);
		if (whole > i + 1) {
			const span = text.slice(i, whole);
			out.push({ t: span, word: /[\p{L}\p{N}]/u.test(span) });
			i = whole;
			continue;
		}
		const c = text[i]!;
		if (isCjk(c)) {
			out.push({ t: c, word: true });
			i++;
			continue;
		}
		const latin = /^[\p{L}\p{N}](?:[\p{L}\p{N}_'’-]|\.(?=[\p{L}\p{N}]))*/u.exec(text.slice(i));
		if (latin && !isCjk(latin[0][0]!)) {
			out.push({ t: latin[0], word: true });
			i += latin[0].length;
			continue;
		}
		out.push({ t: c, word: false });
		i++;
	}
	return out;
}

/** Indices of the first n words (what is between them included, none at the end): ladder.py head_words. */
function headWords(toks: Tok[], n: number): number[] {
	const idx: number[] = [];
	let w = 0;
	for (let i = 0; i < toks.length; i++) {
		if (toks[i]!.word && w === n) break;
		idx.push(i);
		if (toks[i]!.word) w++;
	}
	while (idx.length && !toks[idx.at(-1)!]!.word) idx.pop();
	return idx;
}

/** Indices of a CJK takeaway: its first n words, ending at the last clause edge inside them (ladder.py cjk_takeaway). */
function cjkTakeaway(toks: Tok[], n: number): number[] {
	const head = headWords(toks, n);
	if (!head.length) return head;
	const limit = head.at(-1)! + 1;
	const far = Math.min(toks.length, limit + 1 + Math.floor(n / 2));
	const edges: number[] = [];
	for (let k = 2; k < far; k++) if ([...toks[k]!.t].some((c) => `${CJK_EDGE}${CJK_SOFT},`.includes(c))) edges.push(k);
	const inside = edges.filter((k) => k <= limit);
	const edge = inside.length ? inside.at(-1)! : edges[0];
	if (edge === undefined) return head;
	const strong = [...toks[edge]!.t].some((c) => CJK_EDGE.includes(c));
	return Array.from({ length: strong ? edge + 1 : edge }, (_, k) => k);
}

const textOf = (toks: Tok[], idx: number[]) => idx.map((i) => toks[i]!.t).join('');

/** Past a list marker ("1.", "2、", "三、") at i; a date ("2019年") or a version ("3.5") kept (ladder.py _skip_marker). */
function skipMarker(text: string, i: number): number {
	let j = i;
	while (j < text.length && (/\d/u.test(text[j]!) || CJK_NUMERAL.includes(text[j]!))) j++;
	return j > i && j < text.length && '.,、)）;；:：'.includes(text[j]!) ? j + 1 : i; // i18n-ignore: punctuation
}

/** Past an ordinal ("第一，", "一是") at i; "第二节", "第三方", "第一次" kept (ladder.py _skip_ordinal). */
function skipOrdinal(text: string, i: number): number {
	const m = CJK_ORDINAL_RE.exec(text.slice(i));
	if (!m) return i;
	const end = i + m[0].length;
	if (CJK_SECTION_TAIL.some((tail) => text.startsWith(tail, end))) return i;
	if (text.startsWith('第', i) && end < text.length && !`${CJK_SOFT}${CJK_EDGE} `.includes(text[end]!)) return i; // i18n-ignore: matched
	return end;
}

/** Past punctuation, one discourse filler and the punctuation after it (ladder.py _skip_filler). */
function skipFiller(text: string, i: number): number {
	const edge = `${CJK_SOFT}${CJK_EDGE} `;
	while (i < text.length && edge.includes(text[i]!)) i++;
	const hit = FILLER_SORTED.find((filler) => text.startsWith(filler, i));
	if (!hit) return i;
	i += hit.length;
	while (i < text.length && edge.includes(text[i]!)) i++;
	return i;
}

/** Where `n` words after `i` end: a Chinese character one, a Latin word one (an answer mixes them), a space none. */
function advance(text: string, i: number, n: number): number {
	let j = i;
	for (let w = 0; j < text.length && w < n; w++) {
		if (/[A-Za-z0-9]/u.test(text[j]!)) while (j < text.length && /[A-Za-z0-9_.'-]/u.test(text[j]!)) j++;
		else j++;
		while (j < text.length && text[j] === ' ') j++;
	}
	return Math.min(j, text.length);
}

/** A CJK topic in `text`: its span, or null (ladder.py cjk_topic_span; by UTF-16 units, as Chinese is in them). */
export function cjkTopicSpan(text: string, n: number): [number, number] | null {
	let clean = '';
	const back: number[] = [];
	for (let k = 0; k < text.length; k++) {
		if (CJK_MARKERS.includes(text[k]!)) continue;
		clean += text[k];
		back.push(k);
	}
	if (!clean) return null;
	let i = 0;
	while (i < clean.length && !isCjk(clean[i]!) && !/[A-Za-z0-9]/u.test(clean[i]!)) i++;
	i = skipMarker(clean, i);
	i = skipOrdinal(clean, i);
	const label = CJK_LABEL_RE.exec(clean.slice(i));
	if (label) i += label[0].length;
	i = skipFiller(clean, i);
	// A second filler inside the first few characters ("我国对于…").
	// (A filler there, not a space: an answer mixes Latin words in, a space before them is no filler.)
	for (let p = i; p < Math.min(i + 5, clean.length - 1); p++) {
		if (!FILLER_SORTED.some((filler) => clean.startsWith(filler, p))) continue;
		const next = skipFiller(clean, p);
		if (next !== p) {
			i = next;
			break;
		}
	}
	if (i >= clean.length) return null;
	let edge: number | null = null;
	for (let j = i; j < advance(clean, i, n + 5); j++) {
		if (CJK_TOPIC_EDGE.includes(clean[j]!)) {
			edge = j;
			break;
		}
	}
	let end: number;
	if (edge !== null) end = CJK_EDGE.includes(clean[edge]!) ? edge + 1 : edge;
	else {
		end = advance(clean, i, n);
		// Never a run of digits cut in half ("…4月29日国家…").
		while (end < clean.length && (/\d/u.test(clean[end]!) || /\d/u.test(clean[end - 1]!))) end++;
	}
	while (end > i + 1 && CJK_TOPIC_TAIL.includes(clean[end - 1]!)) end--;
	while (end - i >= 4 && CJK_ORDINAL_TAIL.includes(clean.slice(end - 2, end))) end -= 2;
	if (i + 2 < end && end < clean.length && CJK_DANGLER.includes(clean[end - 1]!) && isCjk(clean[end]!) && !CJK_TOPIC_EDGE.includes(clean[end]!)) end--;
	while (end > i + 1 && (CJK_TAIL_PUNCT.includes(clean[end - 1]!) || clean[end - 1] === ' ')) end--;
	if (end - i < 2) return null;
	return [back[i]!, back[end - 1]! + 1];
}

/** A unit's topic, from inside its takeaway: a noun-ish run (Chinese), its first words (English). */
export function topicOf(takeaway: string, cjk: boolean): string {
	const text = plain(takeaway).trim();
	if (!cjk) {
		const toks = tokens(text);
		return textOf(toks, headWords(toks, BUDGET.topic));
	}
	const span = cjkTopicSpan(text, CJK_BUDGET.topic);
	if (!span) {
		const toks = tokens(text);
		return textOf(toks, headWords(toks, CJK_BUDGET.topic)).replace(new RegExp(`[${CJK_MARKERS}]`, 'gu'), '');
	}
	let topic = text.slice(span[0], span[1]);
	// A formula is not cut in half.
	if ((topic.match(/\$/gu) ?? []).length % 2) {
		const close = text.indexOf('$', span[1]);
		topic = close >= 0 ? text.slice(span[0], close + 1) : topic.replace(/\$[^$]*$/u, '');
	}
	return topic.replace(new RegExp(`[${CJK_MARKERS}]`, 'gu'), '');
}

/** A sentence's lead word that says only how it goes on (总结一下：, In short,) taken off, for the written-short rungs. */
const LEAD = /^(?:(?:总结一下|总结|小结|综上所述|综上|总的来说|简单来说|简而言之|一句话|结论是|结论)[：:，,]\s*|(?:in summary|to summarize|in short|tl;dr|so|overall)[:,]\s*)/iu; // i18n-ignore: matched

/**
 * One unit's ladder: 关键句 (`key`, its sentences as written), 简述 (`brief`), 要点 (`takeaway`), its topic; whether each
 * leaves out what the unit says (`cut`: a … after it). Null: it folds to nothing below 全文 (its pleasantries were all it
 * said, or it is apparatus).
 */
export type Rung = { key: string; brief: string; takeaway: string; topic: string; cut: { key: boolean; brief: boolean; takeaway: boolean } };

/** The ladder of a unit with no model asked (ladder.py `local`). */
export function ruleRung(unit: Unit): Rung | null {
	const sents = unit.sentences;
	if (!sents.length) return null;
	const all = plain(sents.join(''));
	const cjk = cjkShare(all) > 0.2;
	if (cjk && isApparatus(all)) return null;
	const at = cjk ? claimAt(sents) : 0;
	const brief = sents[at]!;
	const keyed = sents.slice(at, at + 2);
	const toks = tokens(brief.replace(LEAD, ''));
	let head = cjk ? cjkTakeaway(toks, CJK_BUDGET.takeaway) : headWords(toks, BUDGET.takeaway);
	// A half conditional says nothing: run on to the next stop.
	if (cjk && head.length && CJK_COND_LEAD.some((mark) => plain(textOf(toks, head)).startsWith(mark))) {
		const strong: number[] = [];
		for (let k = head.at(-1)! + 1; k < Math.min(toks.length, head.at(-1)! + 1 + CJK_BUDGET.takeaway); k++) if ([...toks[k]!.t].some((c) => CJK_EDGE.includes(c))) strong.push(k);
		head = Array.from({ length: strong.length ? strong[0]! + 1 : toks.length }, (_, k) => k);
	}
	const whole = balance(toks.map((tok) => tok.t).join('').trim());
	// All its words: the sentence as it is, its stop kept.
	const takeaway = head.length && toks.slice(head.at(-1)! + 1).every((tok) => !tok.word) ? whole : balance(textOf(toks, head).trim());
	const others = sents.length > 1 || unit.more;
	return {
		key: joinSentences(keyed),
		brief,
		takeaway,
		topic: topicOf(takeaway, cjk),
		cut: { key: at > 0 || sents.length > at + 2 || unit.more, brief: others, takeaway: others || plain(takeaway).length < plain(whole).length },
	};
}

// ——— A fold at a level ———

/** An answer's ladder: each unit's rung (by its id), the answer's own takeaway; where it came from. */
export type Ladder = { source: FoldSource; model?: string; rungs: (Rung | null)[]; gist: string };

/** An answer cut for folding: its blocks and units. */
export type Cut = { markdown: string; blocks: Block[]; units: Unit[] };

export function cutAnswer(md: string, options: FoldOptions = {}): Cut {
	const markdown = lineEndings(md);
	const bs = blocks(markdown, options);
	return { markdown, blocks: bs, units: unitsOf(bs, markdown) };
}

/** The ladder with no model asked: each unit's own (ruleRung); the answer's, its first unit's takeaway. */
export function ruleLadder(cut: Cut): Ladder {
	const rungs = cut.units.map(ruleRung);
	const first = rungs.find((rung): rung is Rung => rung !== null);
	return { source: 'rule', rungs, gist: first ? first.takeaway + (first.cut.takeaway || rungs.filter(Boolean).length > 1 ? more(first.takeaway) : '') : '' };
}

/** After what was cut short: a space before it after Latin words, none after Chinese. */
export const more = (head: string) => (CJK_END.test(head) ? '…' : ' …');

/**
 * What a fold drawn in the panel puts after what it cut short (render's `marker`), in place of `…`: a character no
 * answer writes (Unicode's private use), that the panel draws as a chip saying the part folds more (ai-streamdown.tsx
 * rehypeAnswer), so a fold is not read as the AI trailing off.
 */
export const FOLDED_MARK = '\uE0F7';

/** What a block that is not a unit is, in a line (要点): code's lines, a table's rows, a formula, a plugin's block. */
function blockLine(b: Block): string {
	const lines = b.source.split('\n').length;
	if (b.kind === 'code') return t('⋯ 代码 {count} 行', { count: Math.max(1, lines - 2) });
	if (b.kind === 'table') return t('⋯ 表格 {count} 行', { count: Math.max(1, lines - 2) });
	if (b.language && !PICTURE_FENCES.has(b.language)) return t('⋯ {language} 块', { language: b.language });
	return t('⋯ 公式');
}

/**
 * An answer written in many short paragraphs, a sentence each, and short lists (as some models write, Qwen's: 2026-12-06,
 * its answers folded by their sentences kept 80–100% of them at 简述, and so were never folded): what a level keeps of a
 * run of such paragraphs (关键句 two, 简述 and 要点 the first) and of a list's items (简述 three, 要点 two), the last
 * kept standing for the rest. Folded only when at least this many go (one paragraph; two items: one item hidden behind a
 * mark is no shorter to read).
 */
const KEEP_PARAS: Partial<Record<number, number>> = { 2: 2, 3: 1, 4: 1 };
const KEEP_ITEMS: Partial<Record<number, number>> = { 3: 3, 4: 2 };
const MIN_FOLDED_ITEMS = 2;

/** A paragraph of one sentence, said whole. */
const oneSentence = (unit: Unit) => unit.kind === 'para' && unit.sentences.length === 1 && !unit.more;

/**
 * The runs of paragraphs one after another (nothing between them but the kept lines at the end: a heading, a list, code,
 * a rule ends one), every one after the first a sentence alone: by each paragraph's block, the units of its run.
 */
function paraRuns(cut: Cut, byBlock: Map<number, Unit[]>): Map<number, Unit[]> {
	const runs = new Map<number, Unit[]>();
	let run: Unit[] | null = null;
	cut.blocks.forEach((b, at) => {
		if (b.kind === 'kept') return;
		const unit = b.kind === 'para' ? byBlock.get(at)?.[0] : undefined;
		if (!unit) {
			run = null;
			return;
		}
		if (run && oneSentence(unit)) run.push(unit);
		else run = [unit];
		runs.set(at, run);
	});
	return runs;
}

const headingText = (source: string) => plain(source.replace(/^\s{0,3}#{1,6}\s+/u, '').replace(/\s+#+\s*$/u, '').split('\n')[0] ?? '').trim();

/**
 * The answer at `level`, from its ladder: 1 全文 (as written); 2 关键句: each unit's key sentences, code, tables, formulas
 * and headings whole, nested items too; 3 简述: each unit's point, the top items; 4 要点: each unit's takeaway, a line
 * for each block of code, table, formula; 5 一句话: the answer's takeaway, and its topics (its headings, else its units').
 *
 * `open`: the parts opened in place, as TextFold's reader opens a paragraph clicked (its `localLevel`): each such part
 * as written whatever the level (`u3` a unit, its nested items with it; `b5` a block that is not one: code, a table, a
 * formula; `h2` a heading: its section, every part of it till the next heading as high or higher). Each part shown is in
 * `originals` with its key, whether it is open, and what it stands for as written. `marker`: put after what was cut
 * short instead of … (the panel's FOLDED_MARK).
 */
export function render(cut: Cut, ladder: Ladder, level: number, open: ReadonlySet<string> = new Set(), { marker }: { marker?: string } = {}): Folded {
	/** After what was cut short: `marker` when given, else … (`more`). */
	const after = (head: string) => marker ?? more(head);
	const total = words(cut.markdown);
	const base = { total, source: ladder.source, ...(ladder.model ? { model: ladder.model } : {}) };
	const out: string[] = [];
	const kept: string[] = [];
	const originals: Original[] = [];
	/** `folded` put out for the part `key`, standing for `original`. */
	const put = (folded: string, original: string, key: string, opened = false) => {
		out.push(folded);
		originals.push({ folded, original, key, ...(opened ? { open: true } : {}) });
	};
	const byBlock = new Map<number, Unit[]>();
	for (const unit of cut.units) byBlock.set(unit.block, [...(byBlock.get(unit.block) ?? []), unit]);
	// A section opened by its heading: each of its parts open.
	const opened = new Set(open);
	let section = 0;
	cut.blocks.forEach((b, at) => {
		if (b.kind === 'heading') {
			const depth = (b.node as { depth?: number }).depth ?? 1;
			if (section && depth <= section) section = 0;
			if (open.has(`h${at}`)) section = depth;
			return;
		}
		if (!section) return;
		opened.add(`b${at}`);
		for (const unit of byBlock.get(at) ?? []) opened.add(`u${unit.id}`);
	});
	/** A unit at the level; `more`: what follows it is folded into it (marked so, as its own words cut short are). */
	const said = (unit: Unit, more = false): string | null => {
		const rung = ladder.rungs[unit.id];
		if (!rung) return null;
		const [text, hidden] = level === 2 ? [rung.key, rung.cut.key] : level === 3 ? [rung.brief, rung.cut.brief] : [rung.takeaway, rung.cut.takeaway];
		return text ? text + (hidden || more ? after(text) : '') : null;
	};
	const runs = paraRuns(cut, byBlock);
	const keepParas = KEEP_PARAS[level] ?? Infinity;
	const keepItems = KEEP_ITEMS[level] ?? Infinity;
	if (level <= 1) {
		// As written; its parts known (what a level's change moves, where a click is).
		cut.blocks.forEach((b, at) => {
			if (b.kind === 'kept') return;
			if (b.kind === 'list') for (const unit of (byBlock.get(at) ?? []).filter((each) => !each.depth)) originals.push({ folded: unit.source, original: unit.source, key: `u${unit.id}` });
			else originals.push({ folded: b.source, original: b.source.trim(), key: b.kind === 'heading' ? `h${at}` : b.kind === 'para' || b.kind === 'quote' ? `u${byBlock.get(at)?.[0]?.id ?? at}` : `b${at}` });
		});
		return { text: cut.markdown, shown: total, ...base, source: 'rule', originals };
	}
	if (level >= 5) {
		// The answer in a line, and what it is about: each standing for the whole answer.
		// (The rules' gist says it was cut short with its own …: the marker for it.)
		const gist = marker && ladder.source === 'rule' ? ladder.gist.replace(/ ?…$/u, marker) : ladder.gist;
		if (gist) put(gist, cut.markdown.trim(), 'gist');
		const headings = cut.blocks.filter((b) => b.kind === 'heading').map((b) => headingText(b.source)).filter(Boolean);
		const topics = headings.length >= 2 ? headings : cut.units.filter((unit) => unit.depth === 0).map((unit) => ladder.rungs[unit.id]?.topic ?? '').filter(Boolean);
		const unique = [...new Set(topics)].slice(0, 6);
		if (unique.length >= (headings.length >= 2 ? 2 : 3)) put(t('主题：{topics}', { topics: unique.join(' · ') }), cut.markdown.trim(), 'topics');
	} else {
		cut.blocks.forEach((b, at) => {
			switch (b.kind) {
				case 'kept':
					kept.push(b.source);
					break;
				case 'rule':
					break;
				case 'heading':
					put(b.source, b.source.trim(), `h${at}`, open.has(`h${at}`));
					break;
				case 'code':
				case 'table':
				case 'picture': {
					const whole = level <= 3 || opened.has(`b${at}`);
					put(whole ? b.source : `\`${blockLine(b)}\``, b.source.trim(), `b${at}`, level > 3 && whole);
					break;
				}
				case 'list': {
					const units = byBlock.get(at) ?? [];
					const lines: string[] = [];
					// A long list: its first items, the last of them standing for the rest (opened, all of them).
					const tops = units.filter((unit) => !unit.depth);
					const trimmed = tops.length - keepItems >= MIN_FOLDED_ITEMS && !tops.some((unit) => opened.has(`u${unit.id}`));
					units.forEach((unit, place) => {
						if (unit.depth) return;
						const key = `u${unit.id}`;
						const rank = tops.indexOf(unit);
						if (trimmed && rank >= keepItems) return;
						if (trimmed && rank === keepItems - 1) {
							const words = said(unit, true);
							if (words !== null) {
								const line = `${unit.marker} ${words}`;
								lines.push(line);
								originals.push({ folded: line, original: units.slice(place).map((each) => each.source).join('\n'), key });
							}
							return;
						}
						if (opened.has(key)) {
							// Opened: the item as written, what is nested in it too (its own lines, its marker as it is).
							lines.push(unit.source);
							originals.push({ folded: unit.source, original: unit.source, key, open: true });
							return;
						}
						const words = said(unit);
						if (words !== null) {
							const line = `${unit.marker} ${words}`;
							lines.push(line);
							originals.push({ folded: line, original: unit.source, key });
						}
						// 关键句: its nested items, each its key sentences.
						if (level !== 2) return;
						for (const inner of units.slice(place + 1)) {
							if (!inner.depth) break;
							const innerWords = said(inner);
							if (innerWords !== null) lines.push(`${inner.indent}${inner.marker} ${innerWords}`);
						}
					});
					if (lines.length) out.push(lines.join('\n'));
					break;
				}
				case 'quote':
				case 'para': {
					const unit = byBlock.get(at)?.[0];
					if (!unit) break;
					const key = `u${unit.id}`;
					if (opened.has(key)) {
						put(unit.source, unit.source, key, true);
						break;
					}
					// One of a run of short paragraphs: its first (two, at 关键句) standing for the rest, unless one is open.
					const run = b.kind === 'para' ? runs.get(at) : undefined;
					const rank = run ? run.indexOf(unit) : -1;
					const trimmed = run !== undefined && run.length - keepParas >= 1 && !run.some((each) => opened.has(`u${each.id}`));
					if (trimmed && rank >= keepParas) break;
					const last = trimmed && rank === keepParas - 1;
					const words = said(unit, last);
					if (!words) break;
					if (last) {
						put(words, run!.slice(rank).map((each) => each.source).join('\n\n'), key);
						break;
					}
					put(unit.kind === 'quote' ? (unit.callout ? `> ${unit.callout}\n> ${words}` : `> ${words}`) : words, unit.source, key);
					break;
				}
			}
		});
	}
	const text = out.join('\n\n');
	// What is shown of the answer's words: a block's line (⋯ 代码 3 行) is none of them.
	const shown = words(text.replace(/`⋯ [^`]*`/gu, ''));
	return { text: kept.length && level < 5 ? `${text}\n\n${kept.join('\n')}` : text, shown, ...base, originals };
}

/** The answer at a level, by the rules (no model asked). */
export function fold(md: string, level: number, options: FoldOptions = {}, open?: ReadonlySet<string>): Folded {
	if (level <= 1 && !open) {
		const total = words(md);
		return { text: md, total, shown: total, source: 'rule' };
	}
	const cut = cutAnswer(md, options);
	return render(cut, ruleLadder(cut), level, open);
}
