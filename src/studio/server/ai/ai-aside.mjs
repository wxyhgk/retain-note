import { randomUUID } from 'node:crypto';

import { saidWhole } from './chat-store.mjs';
import { t } from '@blog/i18n/index.mjs';

/**
 * 问问: a question asked beside a conversation, of some words selected in one of its answers (a concept to explain),
 * answered in a small card over it, not in it: the conversation goes on as it was, its AI none the wiser. Each is a
 * session of its own of the conversation's AI (InlineAi's, made ready beforehand, with the panel's model), told the
 * whole conversation (what was said and answered, not the work in between) the first time; asked again in the card,
 * it goes on in that session. Closed with its card, or once left long enough.
 */

/** How much of the conversation it is told at most (characters): of a longer one, its end. */
const TOLD_MAX = 80_000;
/** Those left open so long are closed; no more than so many at once (the oldest go). */
const LEFT_FOR = 15 * 60_000;
const OPEN_MAX = 4;

export class Asides {
	/** @type {Map<string, { session: any, at: number }>} */
	#open = new Map();

	/**
	 * @param {{ inline: import('./inline-ai.mjs').InlineAi, conversations: import('./agent-sessions.mjs').AgentSessions }} options
	 */
	constructor({ inline, conversations }) {
		this.inline = inline;
		this.conversations = conversations;
	}

	/**
	 * Asks `question`: in the card `aside` (asked there before), or in a new one, of the words `selected` of the answer
	 * `item` of the conversation `conversation`. Resolves with the card's id once it is asked; what it answers is
	 * followed (follow).
	 * @param {{ conversation: string, aside?: string | null, agent: string, options?: Record<string, string>, item: string, selected: string, question: string }} asked
	 */
	async ask({ conversation, aside = null, agent, options = {}, item, selected, question }) {
		const words = String(question ?? '').trim();
		if (!words) throw Object.assign(new Error(t('要说点什么')), { statusCode: 400 });
		const open = aside ? this.#open.get(aside) : null;
		if (aside && !open) throw Object.assign(new Error(t('这个小窗已经关了：重新选中再问')), { statusCode: 404 });
		if (open) {
			open.at = Date.now();
			open.session.prompt(`${words}\n\n（接着上面的旁支问答，规则照旧：只回答，不调用工具。）`); // i18n-ignore: for the AI
			return { aside };
		}
		const main = await this.conversations.find(conversation);
		const session = await this.inline.take(agent, options);
		const id = randomUUID();
		this.#open.set(id, { session, at: Date.now() });
		// It was told to use no tool: what it asks leave for is refused.
		session.subscribe((event) => {
			if (event.type === 'item' && event.item.kind === 'permission' && !event.item.chosen) session.answer(event.item.id, null);
		});
		this.#tidy();
		session.prompt(asidePrompt(main.items, item, String(selected ?? ''), words));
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

	/** Its card closed: its session let go. */
	close(id) {
		const open = this.#open.get(id);
		this.#open.delete(id);
		open?.session.close();
	}

	closeAll() {
		for (const id of [...this.#open.keys()]) this.close(id);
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
 * the words were selected in, the words, and the question; to answer only that, briefly, with no tool.
 */
export function asidePrompt(items, item, selected, question) {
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
	return [
		'作者在读一段对话（作者和另一个 AI 的），选中了其中一个回答里的几个字，想在旁边单独问一句。这是旁支问答，不进入那段对话。下面先是那段对话的全文，让你知道上下文：', // i18n-ignore: for the AI
		`<对话>\n${told}\n</对话>`, // i18n-ignore: for the AI
		...(answer ? ['选中的字所在的那个回答：', fence(answer)] : []), // i18n-ignore: for the AI
		`选中的是：「${selected.trim()}」`, // i18n-ignore: for the AI
		`作者的问题：${question}`, // i18n-ignore: for the AI
		'只回答这个问题：用中文，先用一两句说清楚，需要时再展开，结合上面对话的语境；公式用 $…$。不要读写文件，不要运行命令，不要调用任何工具。', // i18n-ignore: for the AI
	].join('\n\n');
}
