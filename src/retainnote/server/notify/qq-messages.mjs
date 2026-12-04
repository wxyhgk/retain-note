import { t } from '@blog/i18n/index.mjs';

/**
 * What goes to QQ and what comes from it, in words (qq-link.mjs does it): a notice made short for a phone; what the
 * AI is waiting for in a conversation and how a reply from QQ answers it; the commands; the AI's answer of a turn.
 */

/** How long a message to QQ may be (QQ takes more; a phone screen less). */
export const MESSAGE_MAX = 1500;

/** `text` cut to `max` characters, said to be cut. */
export function cut(text, max = MESSAGE_MAX) {
	const whole = String(text ?? '').trim();
	if (whole.length <= max) return whole;
	return `${whole.slice(0, max).trimEnd()}…\n\n${t('（全文在 RetainNote 里）')}`;
}

/** What the conversation `session` waits for the author on: a permission, or a question (a form); null for none. */
export function waitingOf(session) {
	if (!session || session.state !== 'running') return null;
	for (let index = session.items.length - 1; index >= 0; index -= 1) {
		const item = session.items[index];
		if (item.kind === 'permission' && item.chosen === null) return { kind: 'permission', item };
		if (item.kind === 'question' && item.answer === null) return { kind: 'question', item, form: formOf(item.schema) };
		if (item.kind === 'user') return null;
	}
	return null;
}

/**
 * A question's form as QQ can answer it: one field, its choices (by number or label), text, a number or yes/no; null
 * when it must be answered in the RetainNote (several fields, several choices).
 */
export function formOf(schema) {
	const fields = Object.entries(schema?.properties ?? {});
	if (fields.length !== 1) return null;
	const [name, field] = fields[0];
	const choices = Array.isArray(field.oneOf) ? field.oneOf.map((choice) => ({ value: choice.const, label: choice.title || choice.const })) : Array.isArray(field.enum) ? field.enum.map((value) => ({ value, label: String(value) })) : null;
	if (choices?.length) return { name, kind: 'choice', title: field.title ?? '', choices };
	if (field.type === 'string') return { name, kind: 'text', title: field.title ?? '' };
	if (field.type === 'number' || field.type === 'integer') return { name, kind: 'number', title: field.title ?? '' };
	if (field.type === 'boolean') return { name, kind: 'boolean', title: field.title ?? '' };
	return null;
}

const YES = /^(1|允许|同意|好|好的|可以|行|是|yes|y|ok|允许一次)[。！!.]?$/iu; // i18n-ignore
const ALWAYS = /^(总是允许|一直允许|都允许|always)[。！!.]?$/iu; // i18n-ignore
const NO = /^(2|拒绝|不|不行|不要|否|no|n)[。！!.]?$/iu; // i18n-ignore

/** How the author answers on QQ what `waiting` asks, said in the notice. */
export function howToAnswer(waiting) {
	if (waiting.kind === 'permission') return t('回复 1 允许 / 2 拒绝');
	const form = waiting.form;
	if (!form) return t('这个问题要在 RetainNote 里回答');
	if (form.kind === 'choice') return [...form.choices.map((choice, index) => `${index + 1}. ${choice.label}`), t('回复序号或者选项的名字')].join('\n');
	if (form.kind === 'boolean') return t('回复 1 是 / 2 否');
	return t('直接回复你的回答');
}

/**
 * The author's reply `text` as the answer to `waiting`: for a permission, the option chosen (`optionId`); for a
 * question, the response; `null` when it is not an answer (sent to the AI as words instead); `{ retainnote: true }` when
 * it can be answered only in the RetainNote.
 */
export function answerOf(text, waiting) {
	const said = String(text ?? '').trim();
	if (waiting.kind === 'permission') {
		const options = waiting.item.options ?? [];
		const pick = (...kinds) => kinds.map((kind) => options.find((option) => option.kind === kind)).find(Boolean) ?? null;
		const option = ALWAYS.test(said) ? pick('allow_always', 'allow_once') : YES.test(said) ? pick('allow_once', 'allow_always') : NO.test(said) ? pick('reject_once', 'reject_always') : null;
		return option ? { optionId: option.optionId, name: option.name, allowed: option.kind.startsWith('allow') } : null;
	}
	const form = waiting.form;
	if (!form) return { retainnote: true };
	if (form.kind === 'choice') {
		const index = /^\d+$/u.test(said) ? Number(said) - 1 : -1;
		const choice = form.choices[index] ?? form.choices.find((each) => each.label === said || String(each.value) === said);
		return choice ? { response: { action: 'accept', content: { [form.name]: choice.value } }, name: choice.label } : null;
	}
	if (form.kind === 'boolean') {
		if (YES.test(said)) return { response: { action: 'accept', content: { [form.name]: true } }, name: t('是') };
		if (NO.test(said)) return { response: { action: 'accept', content: { [form.name]: false } }, name: t('否') };
		return null;
	}
	if (form.kind === 'number') {
		const value = Number(said);
		return said && Number.isFinite(value) ? { response: { action: 'accept', content: { [form.name]: value } }, name: said } : null;
	}
	return said ? { response: { action: 'accept', content: { [form.name]: said } }, name: said } : null;
}

/** A command the author wrote to the bot: 帮助, 停, 状态, 新对话 <text>, 绑定 <code>; null for words to the AI. */
export function commandOf(text) {
	const said = String(text ?? '').trim();
	if (/^(帮助|help|\?|？)$/iu.test(said)) return { name: 'help' }; // i18n-ignore
	if (/^(停|停下|停止|stop)$/iu.test(said)) return { name: 'stop' }; // i18n-ignore
	if (/^(状态|status)$/iu.test(said)) return { name: 'status' }; // i18n-ignore
	const begun = /^(?:新对话|new)(?:\s+|[:：]\s*|$)([\s\S]*)$/iu.exec(said); // i18n-ignore
	if (begun) return { name: 'new', text: begun[1].trim() };
	const bind = /^绑定\s*(\d{6})$/u.exec(said); // i18n-ignore
	if (bind) return { name: 'bind', code: bind[1] };
	return null;
}

/** What the bot can be told, for 帮助. */
export function helpText() {
	return [
		`**${t('在 QQ 里用 RetainNote')}**`,
		t('直接发一句话：交给 RetainNote 里「助手」对话的 AI，做完把回答发回来；它在忙就排上，做完接着做'),
		t('新对话 <要说的话>：给「助手」换一个新的对话（之前的留着）'),
		t('停：停下最近提醒你的那个对话'),
		t('状态：哪些对话在做事、在等你'),
		t('AI 在等你允许时：回复 1 允许 / 2 拒绝'),
	].join('\n');
}

/**
 * A notice as a message for the phone: the title bold, the conversation it is about, the body short; for one the AI
 * waits on, what it waits for and how to answer.
 * @param {import('./notifier.mjs').Notice} notice
 * @param {{ conversationTitle?: string | null, waiting?: ReturnType<typeof waitingOf> }} [about]
 */
export function noticeText(notice, { conversationTitle = null, waiting = null } = {}) {
	const lines = [`**${notice.title}**`];
	if (conversationTitle) lines.push(t('对话：{title}', { title: conversationTitle }));
	const body = String(notice.body ?? '').trim();
	if (body) lines.push('', cut(body, MESSAGE_MAX - 300));
	if (notice.kind === 'ai-waiting' && waiting) {
		if (waiting.kind === 'permission' && waiting.item.title && !body.includes(waiting.item.title)) lines.push('', waiting.item.title);
		if (waiting.kind === 'question' && waiting.item.message && !body.includes(waiting.item.message)) lines.push('', waiting.item.message);
		lines.push('', howToAnswer(waiting));
	}
	return lines.join('\n');
}

/** What the AI said in the end of the turn begun by the user item `from`: its words after its last tool, else all it said. */
export function answerOfTurn(items, from) {
	const at = items.findIndex((item) => item.id === from);
	const turn = at < 0 ? [] : items.slice(at + 1);
	const lastTool = turn.findLastIndex((item) => item.kind === 'tool');
	const said = (list) => list.filter((item) => item.kind === 'message' && item.text.trim()).map((item) => item.text.trim()).join('\n\n');
	return said(turn.slice(lastTool + 1)) || said(turn);
}
