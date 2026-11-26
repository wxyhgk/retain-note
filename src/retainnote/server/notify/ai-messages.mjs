import { t } from '@blog/i18n/index.mjs';

/**
 * What an AI writes to the author itself (tell_author, `retainnote tell`: ops/operations.mjs): a notice of kind
 * `ai-message` (notifier.mjs: on by default, turned off in 设置 › 连接 › 主动告诉你 as the others), always kept in the
 * RetainNote's 消息, sent to QQ when the author is away (or `always`); `urgent` said in 免打扰 hours too.
 *
 * Kept from being too many, so that an agent going round in a loop cannot fill the author's QQ: one a minute from
 * the same conversation, `perDay` in all a day (the day of this machine); one past either is refused, said why, and
 * not kept anywhere. Counted in memory (a restart begins again).
 */

/** One from the same conversation in this long. */
export const EVERY = 60_000;
/** In all, a day. */
export const PER_DAY = 20;
const TITLE_MAX = 80;
const BODY_MAX = 2000;

const dayOf = (at) => {
	const date = new Date(at);
	return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
};

export class AiMessages {
	/** When each conversation (or '' for none named) last wrote. */
	#last = new Map();
	#day = '';
	#today = 0;

	/** @param {{ notifier: { send(notice: object): Promise<string> }, now?: () => number, every?: number, perDay?: number }} options */
	constructor({ notifier, now = Date.now, every = EVERY, perDay = PER_DAY }) {
		this.notifier = notifier;
		this.now = now;
		this.every = every;
		this.perDay = perDay;
	}

	/** How it is kept from being too many, as said to the AI. */
	limits() {
		return t('同一个对话每分钟最多一条，一天一共最多 {max} 条。', { max: this.perDay });
	}

	/**
	 * The AI's message given to the notifier, if it is not one too many (refused, 429, otherwise). Resolves with what
	 * became of it (`result`, the notifier's) and that said in words for the AI (`said`).
	 * @param {{ title?: unknown, body?: unknown, urgent?: unknown, conversation?: unknown }} message
	 */
	async tell({ title, body, urgent, conversation } = {}) {
		const heading = typeof title === 'string' ? title.trim().split('\n')[0] : '';
		if (!heading) throw Object.assign(new Error(t('要有一个标题：一句话说是什么事')), { statusCode: 400 });
		const about = typeof conversation === 'string' && conversation.trim() ? conversation.trim() : null;
		const now = this.now();
		if (dayOf(now) !== this.#day) {
			this.#day = dayOf(now);
			this.#today = 0;
		}
		const last = this.#last.get(about ?? '') ?? -Infinity;
		if (now - last < this.every) throw Object.assign(new Error(t('发得太勤了，这条没有发出去：{limits}过一会儿再说，或者把几件事并成一条。', { limits: this.limits() })), { statusCode: 429 });
		if (this.#today >= this.perDay) throw Object.assign(new Error(t('今天已经发了 {count} 条，这条没有发出去：{limits}', { count: this.#today, limits: this.limits() })), { statusCode: 429 });
		this.#last.set(about ?? '', now);
		this.#today += 1;
		const text = typeof body === 'string' ? body.trim() : '';
		const result = await this.notifier.send({
			kind: 'ai-message',
			title: [...heading].length > TITLE_MAX ? `${[...heading].slice(0, TITLE_MAX).join('')}…` : heading,
			body: text.length > BODY_MAX ? `${text.slice(0, BODY_MAX)}…` : text,
			urgent: urgent === true,
			conversation: about,
		});
		return { result, said: `${saidOf(result)}${this.limits()}` };
	}
}

/** What became of it, as the AI is told. */
function saidOf(result) {
	switch (result) {
		case 'sent':
			return t('已告诉作者：放进了 RetainNote 的「消息」，作者不在电脑前，也发到了 QQ。');
		case 'here':
			return t('已告诉作者：作者在电脑前，放进了 RetainNote 的「消息」（没有发 QQ）。');
		case 'held':
			return t('已放进 RetainNote 的「消息」；现在是作者的免打扰时间，QQ 等免打扰结束再发（真急的事用 urgent）。');
		case 'nowhere':
			return t('已放进 RetainNote 的「消息」；QQ 没有连上，没发到手机。');
		case 'off':
			return t('作者在设置里关掉了「AI 发来的消息」，这条没有发出去。');
		default:
			return t('已放进 RetainNote 的「消息」。');
	}
}
