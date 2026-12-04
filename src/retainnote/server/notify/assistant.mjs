import { randomUUID } from 'node:crypto';

import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';
import { t } from '@blog/i18n/index.mjs';
import { redacted } from '@blog/agents/redact.mjs';
import { answerOf, answerOfTurn, commandOf, cut, helpText, noticeText, waitingOf } from './qq-messages.mjs';

/**
 * 助手: the one conversation the author talks to the RetainNote in from wherever they are (their phone's QQ now;
 * WeChat, Telegram… later), and what goes back there. Each place is a channel (`addChannel`): it only hears and sends
 * (QQ: qq-link.mjs); who may speak to it (its owner, bound) it sees to itself. Here, for whichever it came from:
 *
 * - an answer to what the AI waits on in the conversation last told of, or in the assistant's own (a permission: 1
 *   允许 / 2 拒绝; a question): to that conversation;
 * - 帮助, 停, 状态, 新对话 <text> (a new conversation from now on; the one before kept, named for the day it ended);
 * - anything else, to the AI, always in the one conversation (its id kept in the settings, `assistant.conversation`,
 *   made again if it was deleted; pinned in the sidebar and marked: the chat library's `channel`), what was said kept
 *   with where it came from (the user item's `via`); said while it is busy, queued (「排上了」) and said once it is
 *   free; when its turn is over, the answer sent back to where it was asked (a notice `ai-done` with the key
 *   `ai-done:<conversation>:<user item>`, as the notices of each turn over have, so it goes once).
 *
 * Each channel is one of the Notifier's: it takes a connection test, the answers and the AI's waiting of what was
 * asked from it, and what is meant for the phone (`push`: 帮我留意's findings); the RetainNote's ordinary
 * notices stay in its 消息. What it sends of another conversation is put in the assistant's too (`notified`), for its
 * AI to know what 「刚才那个」 is (`untoldNotices`).
 */

/** The conversation last told of is gone on with from the phone within this. */
const ABOUT_FOR = 2 * 60 * 60_000;
/** Notices kept for the conversation while there is none yet (put in it once it is made). */
const UNPUT_MAX = 20;
/** What the conversation is called, and how it is marked in the sidebar (shell/ChatList.tsx). */
const TITLE = () => t('QQ 上的对话');
const MARK = 'qq';
/**
 * What is pushed to the phone from outside (`push`), kept from being too many: anything on this machine can ask it
 * (an AI too), and it goes whatever the settings. One in this long, `PUSH_PER_DAY` a day (counted in memory).
 */
const PUSH_EVERY = 5 * 60_000;
const PUSH_PER_DAY = 12;

/**
 * @typedef {object} AssistantChannel where the author speaks to the assistant from
 * @property {string} name `qq`, kept as the `via` of what is said from it
 * @property {() => boolean} ready connected, and someone bound to send to
 * @property {(markdown: string) => Promise<void>} send to its owner
 */

export class Assistant {
	/** The conversation the last notice was about (or the author last spoke in from a channel), and when. */
	#about = null;
	/** Keys of the answers to turns asked from a channel: the channel, and the user item answered. */
	#asked = new Map();
	/** The conversations a turn asked from a channel is going on in, and which channel. */
	#askedFrom = new Map();
	/** What was said and not yet told the AI (said while it was busy): `{ via, text, reply }`. */
	#queued = [];
	#working = false;
	/** Notices for the conversation while there is none (put in it once made). */
	#unput = [];
	/** Notices put in the conversation already (one sent to several channels is put once). */
	#put = new WeakSet();
	/** @type {Map<string, AssistantChannel>} */
	#channels = new Map();
	/** What was pushed: when last, and how many the day (`push`). */
	#pushed = { at: -Infinity, day: '', count: 0 };

	/**
	 * @param {{ settingsFile: string, notifier: import('./notifier.mjs').Notifier,
	 *   conversations: import('@blog/agents/agent-sessions.mjs').AgentSessions,
	 *   panel: ReturnType<typeof import('../ai/panel-conversations.mjs').panelConversations>,
	 *   agentSettings: import('../ai/agent-settings.mjs').AgentSettings, chatLibrary?: import('../ai/chat-library.mjs').ChatLibrary | null,
	 *   asking?: Set<string>, now?: () => number }} options `asking`: the conversations a turn asked from a channel is
	 *   going on in (their end told there, not again by session-notices.mjs; not the author's at the desk)
	 */
	constructor({ settingsFile, notifier, conversations, panel, agentSettings, chatLibrary = null, asking = new Set(), now = Date.now }) {
		this.settingsFile = settingsFile;
		this.notifier = notifier;
		this.conversations = conversations;
		this.panel = panel;
		this.agentSettings = agentSettings;
		this.chatLibrary = chatLibrary;
		this.asking = asking;
		this.now = now;
	}

	/** The conversation kept (said in `qqBot` before 2026-12-04). */
	async conversationId() {
		const settings = await readSettings(this.settingsFile).catch(() => ({}));
		const kept = settings.assistant?.conversation ?? settings.qqBot?.conversation;
		return typeof kept === 'string' && kept ? kept : null;
	}

	async #keep(conversation) {
		await updateSettings(this.settingsFile, (settings) => ({ ...settings, assistant: { ...(settings.assistant ?? {}), conversation } }));
	}

	/** The channels, each whether it can be sent to now. */
	channels() {
		return [...this.#channels.values()].map((channel) => ({ name: channel.name, ready: channel.ready() }));
	}

	/**
	 * `channel` heard from and sent to; returns the Notifier's channel made of it (added to it).
	 * @param {AssistantChannel} channel
	 */
	addChannel(channel) {
		this.#channels.set(channel.name, channel);
		const notifierChannel = {
			name: channel.name,
			ready: () => channel.ready(),
			accepts: (notice) => notice.kind === 'test'
				|| notice.push === true
				|| (notice.kind === 'ai-done' && notice.force === true && this.#asked.get(notice.key)?.via === channel.name)
				|| (notice.kind === 'ai-waiting' && this.#askedFrom.get(notice.conversation) === channel.name),
			send: async (notice) => {
				if (notice.conversation) this.#about = { id: notice.conversation, at: this.now() };
				const session = notice.conversation ? await this.conversations.find(notice.conversation).catch(() => null) : null;
				let shown = notice;
				// The answer to what was asked from there: whole (cut), whoever told of the turn being over.
				const asked = notice.key ? this.#asked.get(notice.key) : null;
				if (asked && session) {
					this.#asked.delete(notice.key);
					const answer = answerOfTurn(session.items, asked.item);
					if (answer) shown = { ...notice, body: answer };
				}
				await channel.send(noticeText(shown, { conversationTitle: session?.summary().title ?? null, waiting: waitingOf(session) }));
				// What it is about, for the AI of the assistant's conversation (not what is of that conversation itself, nor a test).
				if (notice.kind === 'test' || this.#put.has(notice)) return;
				this.#put.add(notice);
				const conversation = await this.conversationId();
				if (!notice.conversation || notice.conversation !== conversation) await this.#putNotice(notice, conversation);
			},
		};
		this.notifier.addChannel(notifierChannel);
		return notifierChannel;
	}

	/**
	 * What is meant for the author's phone, from outside the RetainNote (帮我留意: bin/retainnote-interest-worker.mjs):
	 * kept in 消息, sent to every channel ready whatever the settings (it keeps its own 免打扰), once per `key`; one
	 * too many (PUSH_EVERY, PUSH_PER_DAY) refused, 429.
	 * @returns {Promise<'sent' | 'again' | 'nowhere' | 'failed' | 'refused'>}
	 */
	async push({ kind = 'found', title, body = '', key = null }) {
		const heading = typeof title === 'string' ? title.trim().split('\n')[0] : '';
		if (!heading) throw Object.assign(new Error(t('要有一个标题：一句话说是什么事')), { statusCode: 400 });
		const now = this.now();
		const date = new Date(now);
		const day = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
		if (day !== this.#pushed.day) this.#pushed = { ...this.#pushed, day, count: 0 };
		if (now - this.#pushed.at < PUSH_EVERY || this.#pushed.count >= PUSH_PER_DAY) throw Object.assign(new Error(t('发得太勤了，这条没有发出去，过一会儿再试')), { statusCode: 429 });
		// Taken now (one sent meanwhile waits), given back unless it went to the phone: a try that went nowhere (QQ off),
		// was sent before, or refused, tried again later, uses none of the day's.
		const before = this.#pushed;
		this.#pushed = { at: now, day, count: before.count + 1 };
		const result = await this.notifier.send({ kind, title: heading.slice(0, 120), body: cut(String(body ?? ''), 3000), ...(key ? { key: String(key).slice(0, 200) } : {}), force: true, push: true });
		if (result !== 'sent' && result !== 'failed' && this.#pushed.at === now) this.#pushed = before;
		return /** @type {any} */ (result);
	}

	/** A notice put in the conversation (`id`), as the RetainNote's; kept till it is made, if there is none. */
	async #putNotice(notice, id) {
		const item = { kind: 'notified', id: randomUUID(), notice: notice.kind, title: String(notice.title ?? ''), body: cut(String(notice.body ?? ''), 1200), at: this.now(), conversation: notice.conversation ?? null, page: notice.page ?? null };
		const session = id ? await this.conversations.find(id).catch(() => null) : null;
		if (!session) {
			this.#unput = [...this.#unput, item].slice(-UNPUT_MAX);
			return;
		}
		session.addItem(item, session.items.at(-1)?.id ?? null);
	}

	/**
	 * What the author said from `via` (one of the channels; who it is seen to there), `reply` sending back to it: a
	 * command, an answer to what an AI waits on, or words for the AI. Never throws: what went wrong is said back.
	 * @param {{ via: string, text: string, reply: (markdown: string) => Promise<void> }} said
	 */
	async heard({ via, text, reply }) {
		try {
			const command = commandOf(text);
			if (command?.name === 'help') return await reply(helpText());
			if (command?.name === 'status') return await reply(await this.#status());
			if (command?.name === 'stop') return await reply(await this.#stop());
			if (command?.name === 'new') return await this.#fresh(via, command.text, reply);
			// What an AI waits on: in the conversation last told of (lately), else in the assistant's own.
			const conversation = await this.conversationId();
			for (const about of new Set([this.#recent(), conversation].filter(Boolean))) {
				const waiting = waitingOf(this.#live(about));
				if (!waiting) continue;
				const answer = answerOf(text, waiting);
				if (answer?.retainnote) return await reply(t('这个问题要在 RetainNote 里回答。'));
				if (answer) return await reply(this.#answer(about, waiting, answer));
				break;
			}
			return await this.#ask(via, text, reply);
		} catch (error) {
			await reply(t('没办成：{why}', { why: error instanceof Error ? error.message : String(error) })).catch(() => {});
		}
	}

	/** The conversation last told of, if lately. */
	#recent() {
		return this.#about && this.now() - this.#about.at < ABOUT_FOR ? this.#about.id : null;
	}

	/** A conversation going on now (not one only kept on disk), or null. */
	#live(id) {
		try {
			return this.conversations.get(id);
		} catch {
			return null;
		}
	}

	#answer(id, waiting, answer) {
		const session = this.#live(id);
		if (waiting.kind === 'permission') {
			session.answer(waiting.item.id, answer.optionId, { remote: true });
			return answer.allowed ? t('已允许：{name}', { name: answer.name }) : t('已拒绝：{name}', { name: answer.name });
		}
		session.reply(waiting.item.id, answer.response);
		return t('已回答：{name}', { name: answer.name });
	}

	async #status() {
		const live = (await this.conversations.list()).filter((entry) => entry.state === 'running' || entry.state === 'starting');
		if (!live.length) return t('没有对话在做事。');
		return [
			`**${t('在做事的对话')}**`,
			...live.map((entry) => `- ${entry.title || t('（没有标题）')}${waitingOf(this.#live(entry.id)) ? ` · ${t('在等你')}` : ''}`),
		].join('\n');
	}

	async #stop() {
		const conversation = await this.conversationId();
		const session = [this.#recent(), conversation].map((id) => (id ? this.#live(id) : null)).find((each) => each?.state === 'running');
		if (!session) return t('没有在做事的对话。');
		session.cancel();
		return t('已停下「{title}」。', { title: session.summary().title || t('对话') });
	}

	/**
	 * The conversation, awake to be spoken to: the one kept, or one made (begun with the panel's default AI, named) when
	 * there is none, or it was deleted.
	 */
	async #conversation() {
		const conversation = await this.conversationId();
		if (conversation) {
			try {
				return await this.panel.awake(conversation);
			} catch (error) {
				// Deleted, or its AI not in the panel any more: a new one.
				if (error?.statusCode !== 404) throw error;
			}
		}
		return this.#begin();
	}

	/** A new conversation: begun, named, kept as the one; the notices kept for it put in it. Pinned and marked once spoken in. */
	async #begin() {
		const agent = (await this.agentSettings.config(this.panel.used)).default;
		const session = await this.conversations.start(await this.panel.begun(agent));
		await this.conversations.rename(session.id, TITLE());
		await this.#keep(session.id);
		const unput = this.#unput.splice(0);
		for (const item of unput) session.addItem(item, session.items.at(-1)?.id ?? null);
		return session;
	}

	/** The conversation marked in the sidebar, pinned the first time (unpinned by the author after, it stays so). */
	async #mark(id) {
		if (!this.chatLibrary) return;
		try {
			const placed = await this.chatLibrary.placed(id);
			if (placed.channel === MARK) return;
			await this.chatLibrary.note(id, { channel: MARK });
			await this.chatLibrary.place([id], { pinned: true });
		} catch (error) {
			console.warn(`[retainnote] assistant: ${error instanceof Error ? error.message : error}`);
		}
	}

	/**
	 * 新对话: a new conversation from now on (what is said with it, said in it); the one before kept as it is, named for
	 * the day (「QQ 上的对话（11-23 之前）」), no longer pinned or marked.
	 */
	async #fresh(via, text, reply) {
		const before = await this.conversationId();
		if (before) {
			const date = new Date(this.now());
			const kept = await this.conversations
				.rename(before, t('QQ 上的对话（{date} 之前）', { date: `${date.getMonth() + 1}-${date.getDate()}` }))
				.then(() => true, () => false);
			if (kept && this.chatLibrary) {
				await this.chatLibrary.note(before, { channel: null }).catch(() => {});
				await this.chatLibrary.place([before], { pinned: false }).catch(() => {});
			}
		}
		await this.#begin();
		if (text.trim()) return this.#ask(via, text, reply);
		return reply(t('开了一个新的「QQ 上的对话」，之后在这里说的话都发到它那里。'));
	}

	/** Whether the conversation is doing something now. */
	async #busy() {
		const conversation = await this.conversationId();
		const session = conversation ? this.#live(conversation) : null;
		return session?.state === 'running' || session?.state === 'starting';
	}

	/**
	 * `text` said to the AI, its answer sent back to `via` once its turn is over. Said while it is busy (a turn asked
	 * from a channel, or the author's in the RetainNote): queued, said so (「排上了」), and said once it is free (what
	 * was queued meanwhile from the same place, together).
	 */
	async #ask(via, text, reply) {
		if (!text.trim()) return reply(t('要说点什么。发「帮助」看能做什么。'));
		const busy = this.#working || (await this.#busy());
		this.#queued.push({ via, text: text.trim(), reply });
		if (busy) await reply(t('排上了，等它做完这件事就接着做。'));
		if (!this.#working) void this.#work();
	}

	/** What was said told the AI, a turn at a time, till nothing is left; what went wrong said where it came from. */
	async #work() {
		this.#working = true;
		let replies = [];
		try {
			while (this.#queued.length) {
				const session = await this.#conversation();
				if (session.state === 'starting') await session.ready();
				// Busy with what the author said in the RetainNote: once that is over.
				if (session.state === 'running') await turnOver(session);
				// What came from the same place as the first, together; the rest after.
				const via = this.#queued[0].via;
				const taken = this.#queued.filter((each) => each.via === via);
				this.#queued = this.#queued.filter((each) => each.via !== via);
				replies = [...new Set(taken.map((each) => each.reply))];
				await this.#turn(session, taken.map((each) => each.text).join('\n\n'), via);
			}
		} catch (error) {
			replies = [...new Set([...replies, ...this.#queued.map((each) => each.reply)])];
			this.#queued = [];
			const why = t('没办成：{why}', { why: error instanceof Error ? error.message : String(error) });
			await Promise.all(replies.map((reply) => reply(why).catch(() => {})));
		} finally {
			this.#working = false;
		}
	}

	/** One turn of the conversation begun by `text` from `via`; its answer sent back there once it is over. */
	async #turn(session, text, via) {
		const from = session.items.length;
		session.prompt(text, {}, { via });
		const user = session.items.slice(from).find((item) => item.kind === 'user');
		if (!user) return;
		// Spoken in, so listed: marked in the sidebar (the first time).
		await this.#mark(session.id);
		const key = `ai-done:${session.id}:${user.id}`;
		this.#asked.set(key, { item: user.id, via });
		this.asking.add(session.id);
		this.#askedFrom.set(session.id, via);
		let ended;
		try {
			ended = await turnOver(session);
		} finally {
			// Taken out after the hooks that run at the turn's end (the notices of session-notices.mjs) have seen it.
			setTimeout(() => {
				this.asking.delete(session.id);
				this.#askedFrom.delete(session.id);
			}, 0);
		}
		const answer = answerOfTurn(session.items, user.id);
		const title = ended.error ? t('AI 没做完：{why}', { why: ended.error }) : t('AI 回答了');
		await this.notifier.send({ kind: 'ai-done', force: true, key, conversation: session.id, title, body: answer ? cut(answer) : '' });
		this.#asked.delete(key);
	}
}

/**
 * The notices put in `session` since its agent was last told (`notified` items not `told`): marked told, given to
 * tell it with what is said now (AgentSessions' `beforeTurn`: PromptContext `notices`). None: nothing.
 * @param {{ items: Array<Record<string, any>>, putItem(item: Record<string, any>): void }} session
 */
export function untoldNotices(session) {
	const untold = session.items.filter((item) => item.kind === 'notified' && !item.told);
	if (!untold.length) return {};
	for (const item of untold) {
		try {
			session.putItem({ ...item, told: true });
		} catch {
			// Gone meanwhile.
		}
	}
	return { notices: untold.map((item) => ({ kind: item.notice, title: item.title, body: item.body ?? '', at: item.at, conversation: item.conversation ?? null, page: item.page ?? null })) };
}

/** Once the turn going on in `session` is over: what went wrong, if something did. */
export function turnOver(session) {
	return new Promise((resolve) => {
		let done = false;
		let stop = null;
		const check = () => {
			if (done || session.state === 'running' || session.state === 'starting') return;
			done = true;
			stop?.();
			const last = session.items.at(-1);
			// Sent to a phone, off this machine: no keys, no home folder in it (redact.mjs).
			resolve({ error: redacted(session.state === 'failed' ? session.error || t('AI 出错了') : last?.kind === 'error' ? last.message || t('AI 出错了') : last?.kind === 'stop' && last.reason === 'cancelled' ? t('被停下了') : '') });
		};
		stop = session.subscribe(check);
		if (done) stop();
	});
}
