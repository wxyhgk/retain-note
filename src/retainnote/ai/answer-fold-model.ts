// After TextFold's textfold/ladder.py `prompt_for`, `SCHEMA`, `assemble`, `clean`, `locate` (Apache-2.0,
// https://github.com/chenxiachan/textfold; THIRD_PARTY_NOTICES.md).
//
// An answer's ladder asked of a second model (the cheap one: server/ai/answer-folds.mjs), once, when the author reads at a
// level and the answer is long enough: its units (answer-fold.ts unitsOf: paragraphs, items, quotes; not its code,
// tables, formulas, the plugins' blocks), each one's sentences numbered, sent in one ask; for each, back as JSON, its
// takeaway (a headline sentence), topic (cut from the takeaway), reason (one more sentence) and evidence (the numbers of
// the one or two sentences that back the takeaway); one takeaway for the whole answer. 关键句 shows the evidence, as
// written; 简述, 要点, 一句话 what the model wrote, said as such (AI 概括). A unit it gives nothing for, or an answer it
// could not be asked of, folds by the rules (ruleRung).

import { BUDGET, CJK_BUDGET, cjkTopicSpan, joinSentences, plain, ruleRung, type Cut, type Ladder, type Rung, type Unit } from './answer-fold.ts';

/** What the model said of one unit, checked. */
export type ModelUnit = { id: number; takeaway: string; topic: string; reason: string; evidence: number[] };
/**
 * A model's fold of an answer, as kept with the conversation (chats/<id>/ai/answer-folds.json): which model, when, of
 * which words (`hash`: the answer changed since, it is asked again), what it said.
 */
export type ModelFold = { source: 'model'; model: string; at: string; hash: string; takeaway: string; units: ModelUnit[] };

/** A section's units asked in one call at most (ladder.py PART_UNITS); those after it fold by the rules. */
export const PART_UNITS = 40;

/** An answer's words as a short hash (FNV-1a): a fold kept for other words is not this answer's. */
export function hashText(text: string): string {
	let hash = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) {
		hash ^= text.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193);
	}
	return `${(hash >>> 0).toString(16)}-${text.length}`;
}

const cjkOf = (cut: Cut) => {
	const text = plain(cut.units.flatMap((unit) => unit.sentences).join(''));
	const letters = [...text].filter((c) => /[\p{L}\p{N}]/u.test(c));
	return letters.length > 0 && letters.filter((c) => /[぀-ヿ㐀-䶿一-鿿豈-﫿]/u.test(c)).length / letters.length > 0.2;
};

/** The units sent: those that fold at all (not an AI's pleasantries, not apparatus), the first PART_UNITS of them. */
export function unitsAsked(cut: Cut): Unit[] {
	return cut.units.filter((unit) => ruleRung(unit) !== null).slice(0, PART_UNITS);
}

const KIND = { para: 'paragraph', item: 'list item', quote: 'quote' } as const;
/** What a Chinese line may not open with (ladder.py's rule): it leans on what came before. */
const LEANING = '该, 此, 其, 上述'; // i18n-ignore: for the AI

/** The system prompt and what is asked: ladder.py prompt_for, for an AI's answer rather than a paper's section. */
export function foldPrompt(cut: Cut): { system: string; content: string; asked: number[] } | null {
	const units = unitsAsked(cut);
	if (!units.length) return null;
	const cjk = cjkOf(cut);
	const b = cjk ? CJK_BUDGET : BUDGET;
	const count = cjk ? 'characters' : 'words';
	const one = cjk ? 'ONE sentence' : 'ONE sentence in the answer’s own language';
	const rules = cjk
		? `

Each line is read on its own, out of order, by someone deciding whether to zoom back in:
- Never supply a fact the unit does not contain: no name, standard, method, number or date of your own.
- The line must stand alone: do not open it with ${LEANING}, this, these or it. Name the thing again.
- Keep every number the point depends on, each with its anchor: what it counts, in which unit.
- The reason sentence gives the mechanism or the consequence, not where the claim comes from.`
		: '';
	const system = `You fold an AI assistant's answer for a reader who zooms out of it level by level: full text, then key sentences, then brief, then takeaway, then the answer in one line. You only write the short levels; you never answer the question again.${rules}

Style: ${cjk ? 'use the punctuation of the text’s own language' : 'no em or en dashes as punctuation, use commas or colons'}. Units show math as $...$; when a symbol is essential to a takeaway or reason, copy its $...$ exactly as it appears in the unit, otherwise avoid math. Inline code as \`...\` likewise. No citations of your own.

Return JSON only: {"answer": {"takeaway": "..."}, "units": [{"id": "U0", "takeaway": "...", "topic": "...", "reason": "...", "evidence": [0]}, ...]} with exactly one entry per unit, in order.`;
	const blocks = units.map((unit, n) => [`[U${n}] ${KIND[unit.kind]}${unit.depth ? ` (nested ${unit.depth})` : ''}`, ...unit.sentences.map((sentence, i) => `  ${i}: ${sentence}`)].join('\n'));
	const content = `The answer's units in reading order. A unit is a paragraph, a list item or a quote; its code, tables and formulas are left out, they stay as they are. Each unit's sentences are numbered from 0.

${blocks.join('\n\n')}

For each unit:
- takeaway: ${one} of at most ${b.takeaway} ${count} stating what this unit establishes: the claim, decision, number or finding itself, conclusion first, packed like a headline. Name the thing itself, not the activity ("this paragraph explains", "details of"). Keep the answer's own terms.
- topic: the unit's subject as a bare noun phrase of at most ${b.topic} ${count}, copied VERBATIM from inside the takeaway.
- reason: ONE more sentence of at most ${b.reason} ${count} that reads on from the takeaway and gives its main reason, mechanism, condition or consequence; do not restate the takeaway. Use "" when the unit is a single short sentence.
- evidence: the numbers of the 1 or 2 sentences whose verbatim text best backs the takeaway, ascending; prefer sentences that state a result, a definition or a decision over sentences that only set up or list.
- A unit that is already as short as its takeaway would be stays as written: give its takeaway, topic and reason as "".

For the whole answer: answer.takeaway, ${one} of at most ${b.takeaway} ${count}: what the answer says, its conclusion first.`;
	return { system, content, asked: units.map((unit) => unit.id) };
}

/** A written line made plain (ladder.py clean): one line, no dash, no stop at its end. */
export function clean(s: unknown): string {
	let text = typeof s === 'string' ? s : '';
	text = text.replace(/\s+/gu, ' ').trim();
	text = text.replace(/\s*——\s*/gu, '，'); // i18n-ignore: punctuation
	text = text.replace(/\s*[—–]\s*|\s+-\s+/gu, ', ');
	return text.replace(/[\s.;,!?:。；，！？：、]+$/u, ''); // i18n-ignore: punctuation
}

/** The JSON in a model's reply (a fence around it, words before it): the object, or null. */
function jsonIn(reply: string): Record<string, unknown> | null {
	const start = reply.indexOf('{');
	const end = reply.lastIndexOf('}');
	if (start < 0 || end <= start) return null;
	try {
		const value: unknown = JSON.parse(reply.slice(start, end + 1));
		return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
	} catch {
		return null;
	}
}

/**
 * What the model said, checked (ladder.py assemble): each entry matched to the unit it was asked of (`U3`, by place
 * else), its evidence only sentences there are (ascending, at most three; none: the first); an entry that is not an
 * object, or has no takeaway, left out (that unit folds by the rules). Null: no JSON, or nothing usable in it.
 */
export function parseFold(reply: string, cut: Cut, asked: number[]): { takeaway: string; units: ModelUnit[] } | null {
	const json = jsonIn(reply);
	if (!json) return null;
	const entries = Array.isArray(json.units) ? json.units : [];
	const units: ModelUnit[] = [];
	entries.forEach((entry: unknown, place) => {
		if (!entry || typeof entry !== 'object') return;
		const o = entry as Record<string, unknown>;
		const named = /^U(\d+)$/u.exec(String(o.id ?? ''));
		const n = named ? Number(named[1]) : place;
		const id = asked[n];
		if (id === undefined || units.some((unit) => unit.id === id)) return;
		const unit = cut.units[id];
		const takeaway = clean(o.takeaway);
		if (!unit || !takeaway) return;
		const count = unit.sentences.length;
		const evidence = [...new Set((Array.isArray(o.evidence) ? o.evidence : []).filter((x): x is number => Number.isInteger(x) && x >= 0 && x < count))].sort((a, b) => a - b).slice(0, 3);
		units.push({ id, takeaway, topic: clean(o.topic), reason: clean(o.reason), evidence: evidence.length ? evidence : [0] });
	});
	const answer = json.answer && typeof json.answer === 'object' ? (json.answer as Record<string, unknown>) : {};
	const takeaway = clean(answer.takeaway);
	if (!units.length && !takeaway) return null;
	return { takeaway, units };
}

/** The topic as it is in the takeaway (ladder.py locate), else the takeaway's head. */
function topicIn(topic: string, takeaway: string, cjk: boolean): string {
	if (topic && takeaway.includes(topic)) return topic;
	if (cjk) {
		const span = cjkTopicSpan(takeaway, CJK_BUDGET.topic);
		return span ? takeaway.slice(span[0], span[1]) : takeaway.slice(0, CJK_BUDGET.topic);
	}
	return takeaway.split(/\s+/u).slice(0, BUDGET.topic).join(' ');
}

/** A sentence's stop: Chinese 。 after Chinese, else . */
const stop = (text: string) => (/[　-鿿豈-﫿＀-￯]$/u.test(text) || /[㐀-鿿]/u.test(text) ? '。' : '.'); // i18n-ignore: punctuation

/** The ladder from a model's fold: its units' rungs as it wrote them (their 关键句 the sentences it picked), the rest by the rules. */
export function modelLadder(cut: Cut, fold: Pick<ModelFold, 'model' | 'takeaway' | 'units'>): Ladder {
	const cjk = cjkOf(cut);
	const byId = new Map(fold.units.map((unit) => [unit.id, unit]));
	const rungs = cut.units.map((unit): Rung | null => {
		const rule = ruleRung(unit);
		const said = byId.get(unit.id);
		if (!said || !rule) return rule;
		const picked = said.evidence.filter((i) => i < unit.sentences.length);
		const key = joinSentences(picked.map((i) => unit.sentences[i]!));
		const takeaway = said.takeaway + stop(said.takeaway);
		const brief = said.reason ? `${takeaway}${stop(said.takeaway) === '.' ? ' ' : ''}${said.reason}${stop(said.reason)}` : takeaway;
		return {
			key: key || rule.key,
			brief,
			takeaway,
			topic: topicIn(said.topic, said.takeaway, cjk),
			// Written: not a prefix of what the unit says, so no … after it (the line under the answer says AI 概括).
			cut: { key: picked.length < unit.sentences.length || unit.more, brief: false, takeaway: false },
		};
	});
	const rule = rungs.find((rung): rung is Rung => rung !== null);
	return { source: 'model', model: fold.model, rungs, gist: fold.takeaway ? fold.takeaway + stop(fold.takeaway) : (rule?.takeaway ?? '') };
}
