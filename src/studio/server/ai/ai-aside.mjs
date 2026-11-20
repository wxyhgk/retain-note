import { randomUUID } from 'node:crypto';

import { saidWhole } from './chat-store.mjs';
import { t } from '@blog/i18n/index.mjs';

/**
 * 问问: a question asked beside a conversation, of some words selected in one of its answers (a concept to explain),
 * answered in a small card over it, not in it: the conversation goes on as it was, its AI none the wiser. Each card is
 * a session of its own of the conversation's AI (InlineAi's, made ready beforehand, with the panel's model), told the
 * whole conversation (what was said and answered, not the work in between) the first time; asked again in the card,
 * it goes on in that session. Each question and its answer is kept with the conversation (AgentSession.keepAside:
 * in chats/, not on its page), so a card opened again later shows them, and is gone on with in a new session told
 * them too. A card's session is closed with it, or once left long enough.
 */

/** How much of the conversation it is told at most (characters): of a longer one, its end. */
const TOLD_MAX = 80_000;
/** Those left open so long are closed; no more than so many at once (the oldest go). */
const LEFT_FOR = 15 * 60_000;
const OPEN_MAX = 4;

/**
 * @typedef {{ question: string, answer: string, failed?: string }} AsideTurn
 * @typedef {{ session: any, at: number, conversation: string, item: string, selected: string, created: string, turns: AsideTurn[], pending: string | null }} OpenAside
 */

export class Asides {
	/** @type {Map<string, OpenAside>} */
	#open = new Map();

	/**
	 * @param {{ inline: import('./inline-ai.mjs').InlineAi, conversations: import('./agent-sessions.mjs').AgentSessions }} options
	 */
	constructor({ inline, conversations }) {
		this.inline = inline;
		this.conversations = conversations;
	}

	/**
	 * Asks `question`: in the card `aside` (open, or kept with the conversation and opened again), or in a new one, of
	 * the words `selected` of the answer `item` of the conversation `conversation`. Resolves with the card's id once it
	 * is asked; what it answers is followed (follow).
	 * @param {{ conversation: string, aside?: string | null, agent: string, options?: Record<string, string>, item: string, selected: string, question: string }} asked
	 */
	async ask({ conversation, aside = null, agent, options = {}, item, selected, question }) {
		const words = String(question ?? '').trim();
		if (!words) throw Object.assign(new Error(t('要说点什么')), { statusCode: 400 });
		const going = aside ? this.#open.get(aside) : null;
		if (going) {
			if (going.pending) throw Object.assign(new Error(t('它还在回答上一句')), { statusCode: 409 });
			going.at = Date.now();
			going.pending = words;
			going.session.prompt(`${words}\n\n（接着上面的旁支问答，规则照旧：只回答，不调用工具。）`); // i18n-ignore: for the AI
			return { aside };
		}
		const main = await this.conversations.find(conversation);
		const before = aside ? main.asides.find((entry) => entry.id === aside) : null;
		if (aside && !before) throw Object.assign(new Error(t('没有这个问问的记录了')), { statusCode: 404 });
		const session = await this.inline.take(agent, options);
		const id = before?.id ?? randomUUID();
		/** @type {OpenAside} */
		const open = { session, at: Date.now(), conversation, item: before?.item ?? item, selected: before?.selected ?? String(selected ?? ''), created: before?.created ?? new Date().toISOString(), turns: [...(before?.turns ?? [])], pending: words };
		this.#open.set(id, open);
		let was = session.state;
		session.subscribe((event) => {
			// It was told to use no tool: what it asks leave for is refused.
			if (event.type === 'item' && event.item.kind === 'permission' && !event.item.chosen) session.answer(event.item.id, null);
			// An answer over: kept.
			if (was === 'running' && session.state !== 'running') this.#answered(id);
			was = session.state;
		});
		this.#tidy();
		session.prompt(asidePrompt(main.items, open.item, open.selected, words, open.turns));
		return { aside: id };
	}

	/** Whether the card `id` is open. */
	has(id) {
		return this.#open.has(id);
	}

	/** What the card `id` is answered, as a conversation's events (all, item, append, session). Returns how to stop. */
	follow(id, listener) {
		const open = this.#open.get(id);
		if (!open) throw Object.assign(new Error(t('这个小窗已经关了')), { statusCode: 404 });
		return open.session.subscribe(listener);
	}

	cancel(id) {
		this.#open.get(id)?.session.cancel();
	}

	/** Its card closed: what it was answering kept as far as it went, its session let go. */
	close(id) {
		const open = this.#open.get(id);
		if (!open) return;
		this.#answered(id);
		this.#open.delete(id);
		open.session.close();
	}

	closeAll() {
		for (const id of [...this.#open.keys()]) this.close(id);
	}

	/** The question asked last in the card `id`, answered (or as far as it was): kept with its conversation. */
	#answered(id) {
		const open = this.#open.get(id);
		if (!open?.pending) return;
		const items = open.session.items;
		const after = items.slice(items.findLastIndex((entry) => entry.kind === 'user') + 1);
		const answer = after.flatMap((entry) => (entry.kind === 'message' ? [entry.text] : [])).join('\n\n').trim();
		const failed = after.flatMap((entry) => (entry.kind === 'error' ? [entry.message] : entry.kind === 'stop' ? [t('已停止')] : [])).join(' ');
		open.turns = [...open.turns, { question: open.pending, answer, ...(failed ? { failed } : {}) }];
		open.pending = null;
		const kept = { id, item: open.item, selected: open.selected, created: open.created, turns: open.turns };
		void this.conversations.find(open.conversation).then((main) => main.keepAside(kept), () => {});
	}

	#tidy() {
		const now = Date.now();
		const kept = [...this.#open.entries()].sort((a, b) => b[1].at - a[1].at);
		kept.forEach(([id, open], at) => {
			if (at >= OPEN_MAX || (now - open.at > LEFT_FOR && open.session.state !== 'running')) this.close(id);
		});
	}
}

/**
 * What it is told first: the conversation (the author's words and the answers, its end if it is long), the answer
 * the words were selected in, the words, what was asked of them before (a card opened again), and the question; to
 * answer only that, briefly, with no tool.
 * @param {AsideTurn[]} [before]
 */
export function asidePrompt(items, item, selected, question, before = []) {
	const lines = [];
	for (const entry of items) {
		if (entry.kind === 'user') lines.push(`【作者】${saidWhole(entry)}`); // i18n-ignore: for the AI
		else if (entry.kind === 'message' && entry.text.trim()) lines.push(`【AI】${entry.text.trim()}`); // i18n-ignore: for the AI
	}
	let told = lines.join('\n\n');
	if (told.length > TOLD_MAX) told = `（前面还有，太长省略了）\n\n${told.slice(-TOLD_MAX)}`; // i18n-ignore: for the AI
	const answer = items.find((entry) => entry.id === item && entry.kind === 'message')?.text.trim() ?? '';
	const fence = (text) => {
		const ticks = '`'.repeat(Math.max(4, ...[...text.matchAll(/`+/gu)].map((run) => run[0].length + 1)));
		return `${ticks}markdown\n${text}\n${ticks}`;
	};
	const asked = before.filter((turn) => turn.answer.trim()).map((turn) => `问：${turn.question}\n答：${turn.answer}`); // i18n-ignore: for the AI
	return [
		'作者在读一段对话（作者和另一个 AI 的），选中了其中一个回答里的几个字，想在旁边单独问一句。这是旁支问答，不进入那段对话。下面先是那段对话的全文，让你知道上下文：', // i18n-ignore: for the AI
		`<对话>\n${told}\n</对话>`, // i18n-ignore: for the AI
		...(answer ? ['选中的字所在的那个回答：', fence(answer)] : []), // i18n-ignore: for the AI
		`选中的是：「${selected.trim()}」`, // i18n-ignore: for the AI
		...(asked.length ? ['关于它，之前在这个小窗里已经问过：', asked.join('\n\n')] : []), // i18n-ignore: for the AI
		`作者的问题：${question}`, // i18n-ignore: for the AI
		'只回答这个问题：用中文，先用一两句说清楚，需要时再展开，结合上面对话的语境；公式用 $…$。不要读写文件，不要运行命令，不要调用任何工具。', // i18n-ignore: for the AI
	].join('\n\n');
}
