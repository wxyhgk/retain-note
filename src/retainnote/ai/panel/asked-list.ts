import { t } from '@blog/i18n/index.mjs';
import type { AsideRecord, ConversationItem } from '@blog/agent-protocol/conversation.ts';

type QuestionItem = Extract<ConversationItem, { kind: 'question' }>;
type Row = import('./turn-layout').Row;

/** One thing asked in a conversation, as the list of what was asked shows it (AiPanel.tsx AskedList). */
export type Asked = {
	id: string;
	/** The row of the conversation it is in (gone to when it is clicked); -1: none on the page. */
	index: number;
	/** What was asked, whole (the list shows its first line). */
	text: string;
	/** Under it: an answer, a 插话, how many were asked in a 问问. */
	detail: string;
};

/** What was asked in a conversation, three ways: what the author said, the 问问 asked beside it, what the AI asked them. */
export type AskedLists = { said: Asked[]; asides: Array<Asked & { aside: AsideRecord }>; questions: Asked[] };

/** What the author answered a question the AI asked: what was chosen or written, in a line; skipped, or not answered. */
export function answerWords(item: QuestionItem): string {
	if (!item.answer) return t('还没回答');
	if (item.answer.action === 'decline') return t('跳过了');
	if (item.answer.action !== 'accept') return t('没有回答（已停止）');
	const content = item.answer.content;
	const said = Object.keys(item.schema?.properties ?? {})
		.map((key) => content[key])
		.flatMap((value) => (Array.isArray(value) ? value : [value]))
		.filter((value) => value !== undefined && value !== null && value !== '')
		.map(String);
	// Accepted with nothing in it (only an older panel let that go): said as it was, not as if it had been stopped.
	return said.length ? t('你答：{answer}', { answer: said.join('；') }) : t('回答了，但什么都没选');
}

type FormSchema = QuestionItem['schema'];

/** Whether a field was given something: a choice, words, a number, a box ticked or not (empty words, none of several: not). */
function given(value: unknown): boolean {
	if (Array.isArray(value)) return value.length > 0;
	if (typeof value === 'string') return value.trim() !== '';
	return value !== undefined && value !== null;
}

/**
 * What a question's form says as its answer: the fields given, a box left unticked `false`. Null when nothing was chosen
 * or written: that is not sent, as an AI given `{}` reads its answer as `undefined` (Claude Code's AskUserQuestion
 * does), while the conversation would say nothing was answered.
 */
export function formAnswer(schema: FormSchema | null | undefined, values: Record<string, unknown>): Record<string, unknown> | null {
	const fields = Object.entries(schema?.properties ?? {});
	const boxes = fields.filter(([, field]) => field.type === 'boolean' && !field.oneOf && !field.items?.anyOf).map(([key]) => key);
	const content: Record<string, unknown> = {};
	for (const [key] of fields) if (given(values[key])) content[key] = typeof values[key] === 'string' ? (values[key] as string).trim() : values[key];
	// A box unticked is an answer (no) only beside something else given, or where the form is only boxes.
	const answered = Object.entries(content).some(([key, value]) => !boxes.includes(key) || value === true) || (boxes.length > 0 && boxes.length === fields.length);
	if (!answered) return null;
	for (const key of boxes) content[key] ??= false;
	return content;
}

/**
 * The one field of a question's form that takes the author's own words (Claude Code's `…_custom`, or a form's only
 * field of words): what is typed in the panel's input while the form waits is its answer. Null when there is none, or
 * more than one (two questions asked at once: which the words are for is not known).
 */
export function ownWordsField(schema: FormSchema | null | undefined): string | null {
	const words = Object.entries(schema?.properties ?? {})
		.filter(([, field]) => !field.oneOf?.length && !field.items?.anyOf?.length && (field.type === 'string' || !field.type))
		.map(([key]) => key);
	if (words.length === 1) return words[0]!;
	const own = words.filter((key) => /_custom$/u.test(key));
	return own.length === 1 ? own[0]! : null;
}

/**
 * The three lists from the conversation's rows (laidOut) and its 问问, each in the order they were asked. A 问问 is
 * listed by its first question; it is gone to by the answer it was asked of. Another AI's look at an answer (让另一个
 * AI 看看) is listed with them, by who looked.
 */
export function askedLists(rows: Row[], asides: AsideRecord[]): AskedLists {
	const said: Asked[] = [];
	const questions: Asked[] = [];
	const rowOf = new Map<string, number>();
	rows.forEach((row, index) => {
		if (!('item' in row)) return;
		const item = row.item;
		rowOf.set(item.id, index);
		if (item.kind === 'user') said.push({ id: item.id, index, text: item.text, detail: item.steer ? t('插话') : '' });
		else if (item.kind === 'question') questions.push({ id: item.id, index, text: item.message, detail: answerWords(item) });
	});
	const kept = asides
		.filter((aside) => aside.turns.length)
		.map((aside) => ({
			id: aside.id,
			index: rowOf.get(aside.item) ?? -1,
			text: aside.turns[0]!.question,
			detail: [aside.kind === 'opinion' ? t('请 {by} 看的整条回答', { by: [aside.by?.agent, aside.by?.model].filter(Boolean).join(' · ') || t('另一个 AI') }) : t('问的是「{words}」', { words: aside.selected.replace(/\s+/gu, ' ').trim() }), aside.turns.length > 1 ? t('问了 {count} 次', { count: aside.turns.length }) : ''].filter(Boolean).join(' · '),
			aside,
		}));
	return { said, asides: kept, questions };
}

/** The first line of what was asked, so long at most (the list's rows are one line). */
export function firstLine(text: string, most = 80): string {
	const line = text.trim().split('\n')[0] ?? '';
	return [...line].length > most ? `${[...line].slice(0, most).join('')}…` : line;
}
