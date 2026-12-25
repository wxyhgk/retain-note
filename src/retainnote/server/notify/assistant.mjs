import { randomUUID } from 'node:crypto';

import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';
import { t } from '@blog/i18n/index.mjs';
import { redacted } from '@blog/agents/redact.mjs';
import { answerOf, answerOfTurn, commandOf, cut, helpText, noticeText, waitingOf } from './assistant-messages.mjs';

/**
 * 助手: the one conversation the author talks to the RetainNote in from wherever they are (their phone's QQ, Telegram;
 * WeChat… later), and what goes back there. Each place is a channel (`addChannel`): it only hears and sends
 * (QQ: qq-link.mjs; Telegram: telegram-link.mjs); who may speak to it (its owner, bound) it sees to itself. Here, for whichever it came from:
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
 * asked from it, and what is meant for the phone (`push`: 帮我留意's findings). QQ also takes regular notifications
 * under the author's notification settings. Both channels receive title-only AI completion reminders. Notices kept
 * in 消息 (notice-inbox.mjs) are shown in the 助手 timeline as
 * `notified` cards, excluding notices about the 助手 conversation itself. `untoldNotices` supplies context for later turns.
 */

/** The conversation last told of is gone on with from the phone within this. */
const ABOUT_FOR = 2 * 60 * 60_000;
/** Notices kept for the conversation while there is none yet (put in it once it is made). */
const UNPUT_MAX = 20;
/**
 * What the conversation is called, and how it is marked in the chat library (the left column lists it apart:
 * shell/AssistantRow.tsx, not among AI 问答's). Before 2026-12-04 it was 「QQ 上的对话」, marked `qq`: one so marked is
 * the assistant's, marked anew when seen (`#mark`).
 */
const TITLE = () => t('助手');
const OLD_TITLE = () => t('QQ 上的对话');
const MARK = 'assistant';
const OLD_MARK = 'qq';
/**
 * What is pushed to the phone from outside (`push`), kept from being too many: anything on this machine can ask it
 * (an AI too), and it goes whatever the settings. One in this long, `PUSH_PER_DAY` a day (counted in memory).
 */
const PUSH_EVERY = 5 * 60_000;
const PUSH_PER_DAY = 12;

/**
 * @typedef {object} AssistantChannel where the author speaks to the assistant from
 * @property {string} name `qq`, `telegram`: kept as the `via` of what is said from it
 * @property {() => boolean} ready connected, and someone bound to send to
 * @property {() => boolean} [listed] whether the 助手 page shows it (set up, or on; none: always)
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
	/** The inbox items put in the conversation (or kept for it) already: each put once. */
	#put = new Set();
	/** What came to 消息 being put in the conversation now. */
	#putting = new Set();
	/** Stops following the inbox. */
	#unsubscribe = () => {};
	/** @type {Map<string, AssistantChannel>} */
	#channels = new Map();
	/** What was pushed: when last, and how many the day (`push`). */
	#pushed = { at: -Infinity, day: '', count: 0 };

	/**
	 * @param {{ settingsFile: string, notifier: import('./notifier.mjs').Notifier,
	 *   conversations: import('@blog/agents/agent-sessions.mjs').AgentSessions,
	 *   panel: ReturnType<typeof import('../ai/panel-conversations.mjs').panelConversations>,
	 *   agentSettings: import('../ai/agent-settings.mjs').AgentSettings, chatLibrary?: import('../ai/chat-library.mjs').ChatLibrary | null,
	 *   followUps?: import('./follow-ups.mjs').FollowUps | null,
	 *   inbox?: import('./notice-inbox.mjs').NoticeInbox | null, asking?: Set<string>, now?: () => number }} options
	 *   `inbox`: 消息, each notice kept there put in the conversation; `asking`: the conversations a turn asked from a
	 *   channel is going on in (their end told there, not again by session-notices.mjs; not the author's at the desk)
	 */
	constructor({ settingsFile, notifier, conversations, panel, agentSettings, chatLibrary = null, inbox = null, asking = new Set(), now = Date.now, followUps = null }) {
		this.followUps = followUps;
		this.settingsFile = settingsFile;
		this.notifier = notifier;
		this.conversations = conversations;
		this.panel = panel;
		this.agentSettings = agentSettings;
		this.chatLibrary = chatLibrary;
		this.inbox = inbox;
		this.asking = asking;
		this.now = now;
		if (inbox) {
			this.#unsubscribe = inbox.subscribe((event) => {
				if (event.type !== 'added') return;
				const putting = this.#putNotice(event.item)
					.catch((error) => console.warn(`[retainnote] assistant: ${error instanceof Error ? error.message : error}`))
					.finally(() => this.#putting.delete(putting));
				this.#putting.add(putting);
			});
		}
	}

	/** No longer following the inbox. */
	stop() {
		this.#unsubscribe();
	}

	/** Once what has come to 消息 so far is put in the conversation, or kept for it (each reads the settings first). */
	async settled() {
		while (this.#putting.size) await Promise.all(this.#putting);
	}

	/** The conversation kept (said in `qqBot` before 2026-12-04). */
	async conversationId() {
		const settings = await readSettings(this.settingsFile).catch(() => ({}));
		const kept = settings.assistant?.conversation ?? settings.qqBot?.conversation;
		return typeof kept === 'string' && kept ? kept : null;
	}

	// A missing record is different from a locked file, a corrupt record or an
	// unavailable AI host. Only a confirmed deletion can unlink the assistant.
	async #existing() {
		const kept = await this.conversationId();
		if (!kept) return null;
		try {
			return await this.conversations.find(kept);
		} catch (error) {
			if (error?.statusCode !== 404) throw error;
			const current = await updateSettings(this.settingsFile, (settings) => {
				if ((settings.assistant?.conversation ?? settings.qqBot?.conversation) !== kept) return settings;
				for (const name of ['assistant', 'qqBot']) {
					if (settings[name]?.conversation === kept) delete settings[name].conversation;
				}
				return settings;
			});
			// Another client may have installed a new conversation during the lookup.
			const next = current.assistant?.conversation ?? current.qqBot?.conversation;
			return next ? this.conversations.find(next) : null;
		}
	}

	async #keep(conversation) {
		await updateSettings(this.settingsFile, (settings) => ({ ...settings, assistant: { ...(settings.assistant ?? {}), conversation } }));
	}

	/** The channels (those set up: `listed`), each whether it can be sent to now. */
	channels() {
		return [...this.#channels.values()].filter((channel) => channel.listed?.() ?? true).map((channel) => ({ name: channel.name, ready: channel.ready() }));
	}

	/**
	 * `channel` heard from and sent to; returns the Notifier's channel made of it (added to it).
	 * @param {AssistantChannel} channel
	 */
	addChannel(channel) {
		this.#channels.set(channel.name, channel);
		/** @param {import('./notifier.mjs').Notice} notice */
		const completionReminder = (notice) => notice.kind === 'ai-done' && notice.force !== true;
		const notifierChannel = {
			name: channel.name,
			ready: () => channel.ready(),
			accepts: (notice) => {
				if (notice.kind === 'test' || notice.push === true) return true;
				if (notice.kind === 'ai-done' && notice.force === true) return this.#asked.get(notice.key)?.via === channel.name;
				const source = notice.kind === 'ai-waiting' ? this.#askedFrom.get(notice.conversation) : null;
				if (source) return source === channel.name;
				return channel.name === 'qq' || (channel.name === 'telegram' && completionReminder(notice));
			},
			send: async (notice) => {
				if (completionReminder(notice)) {
					await channel.send(notice.title);
					return;
				}
				const asked = notice.key ? this.#asked.get(notice.key) : null;
				const waitingHere = notice.kind === 'ai-waiting' && this.#askedFrom.get(notice.conversation) === channel.name;
				if (notice.kind === 'ai-waiting' && !waitingHere) {
					await channel.send(`${notice.title}\n${t('这个问题要在 RetainNote 里回答。')}`);
					return;
				}
				if (notice.conversation && (waitingHere || asked?.via === channel.name)) this.#about = { id: notice.conversation, at: this.now() };
				const session = notice.conversation ? await this.conversations.find(notice.conversation).catch(() => null) : null;
				let shown = notice;
				// The answer to what was asked from there: whole (cut), whoever told of the turn being over.
				if (asked && session) {
					this.#asked.delete(notice.key);
					const answer = answerOfTurn(session.items, asked.item);
					if (answer) shown = { ...notice, body: answer };
				}
				await channel.send(noticeText(shown, { conversationTitle: session?.summary().title ?? null, waiting: waitingOf(session) }));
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

	/** The public face of the conversation: its id (null: none yet), and each channel and whether it can be sent to. */
	async shown() {
		return { conversation: (await this.#existing())?.id ?? null, channels: this.channels() };
	}

	/**
	 * The conversation opened in the RetainNote (the 助手 page): the one kept, or one made if there is none (or it was
	 * deleted); marked. Not woken: the page goes on with it as with any other. Its id.
	 */
	async open() {
		const found = await this.#existing();
		const session = found ?? (await this.#begin());
		await this.#mark(session.id);
		return session.id;
	}

	/**
	 * An inbox item (notice-inbox.mjs) put in the conversation as the RetainNote's (`notified`): what it was, what became
	 * of it (`outcome`), what it is about; once per item. Not one about the conversation itself (its own turn over, what
	 * it waits on). Kept till the conversation is made, if there is none.
	 * @param {import('./notice-inbox.mjs').InboxItem} entry
	 */
	async #putNotice(entry) {
		if (this.#put.has(entry.id)) return;
		this.#put.add(entry.id);
		const id = await this.conversationId();
		if (id && entry.conversation === id) return;
		const item = notifiedOf(entry);
		const session = id ? await this.conversations.find(id).catch(() => null) : null;
		if (!session) {
			this.#unput = [...this.#unput, item].slice(-UNPUT_MAX);
			return;
		}
		if (session.items.some((each) => each.kind === 'notified' && each.inbox === entry.id)) return;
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
			if (command?.name === 'help') return await reply(helpText(via));
			if (command?.name === 'status') return await reply(await this.#status());
			if (command?.name === 'stop') return await reply(await this.#stop());
			if (command?.name === 'new') return await this.#fresh(via, command.text, reply);
			// What an AI waits on: in the conversation last told of (lately), else in the assistant's own.
			const conversation = await this.conversationId();
			for (const about of new Set([this.#recent(), conversation].filter(Boolean))) {
				const waiting = waitingOf(this.#live(about));
				if (!waiting) continue;
				const answer = answerOf(text, waiting);
				if (answer && (answer.retainnote || !this.#askedFrom.has(about))) return await reply(t('这个问题要在 RetainNote 里回答。'));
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

	/**
	 * A new conversation: begun, named, kept as the one, marked; the notices kept for it put in it, and (but for
	 * 新对话, `fresh`) before them the latest of 消息 not put in one yet (as told its AI already: what was before it).
	 */
	async #begin({ fresh = false } = {}) {
		const agent = (await this.agentSettings.config(this.panel.used)).default;
		const session = await this.conversations.start(await this.panel.begun(agent));
		await this.conversations.rename(session.id, TITLE());
		await this.#keep(session.id);
		const unput = this.#unput.splice(0);
		const had = new Set(unput.map((item) => item.inbox));
		const before = fresh ? [] : (await this.#earlier(session, UNPUT_MAX - unput.length)).filter((item) => !had.has(item.inbox));
		for (const item of [...before, ...unput]) {
			if (item.inbox) this.#put.add(item.inbox);
			session.addItem(item, session.items.at(-1)?.id ?? null);
		}
		await this.#mark(session.id);
		return session;
	}

	/**
	 * The latest of 消息 (at most `count`, oldest first) not in `session` yet, as its items, told its AI already: not
	 * one put in it already (by its inbox item, or — those of before 2026-12-04, sent to QQ — by its title, within a
	 * minute), nor one about the conversation itself.
	 */
	async #earlier(session, count) {
		if (!this.inbox || count <= 0) return [];
		const had = session.items.filter((each) => each.kind === 'notified');
		const inside = (entry) => had.some((each) => each.inbox === entry.id || (!each.inbox && each.title === entry.title && Math.abs(each.at - entry.at) < 60_000));
		return (await this.inbox.list().catch(() => ({ items: [] }))).items
			.filter((entry) => entry.conversation !== session.id && !this.#put.has(entry.id) && !inside(entry))
			.slice(0, count)
			.reverse()
			.map((entry) => ({ ...notifiedOf(entry), told: true }));
	}

	/**
	 * The conversation marked in the chat library (the left column lists it apart). One marked `qq` (before
	 * 2026-12-04) marked anew, its old name 「QQ 上的对话」 now 「助手」 (one the author renamed kept).
	 */
	async #mark(id) {
		if (!this.chatLibrary) return;
		try {
			const placed = await this.chatLibrary.placed(id);
			if (placed.channel === MARK) return;
			await this.chatLibrary.note(id, { channel: MARK });
			if (placed.channel === OLD_MARK) {
				const session = await this.conversations.find(id).catch(() => null);
				if (session?.summary().title === OLD_TITLE()) await this.conversations.rename(id, TITLE()).catch(() => {});
				// 消息 is in it now: what was in 消息 before, put in it once (at its end, as told its AI already).
				if (session) {
					for (const item of await this.#earlier(session, UNPUT_MAX)) {
						this.#put.add(item.inbox);
						session.addItem(item, session.items.at(-1)?.id ?? null);
					}
				}
			}
		} catch (error) {
			console.warn(`[retainnote] assistant: ${error instanceof Error ? error.message : error}`);
		}
	}

	/**
	 * 新对话: a new conversation from now on (what is said with it, said in it); the one before kept as it is, named for
	 * the day (「助手（11-23 之前）」), no longer marked (nor pinned, as those of before 2026-12-04 were): listed among
	 * the others.
	 */
	async #fresh(via, text, reply) {
		const before = await this.conversationId();
		if (before) {
			const date = new Date(this.now());
			const kept = await this.conversations
				.rename(before, t('助手（{date} 之前）', { date: `${date.getMonth() + 1}-${date.getDate()}` }))
				.then(() => true, () => false);
			if (kept && this.chatLibrary) {
				await this.chatLibrary.note(before, { channel: null }).catch(() => {});
				await this.chatLibrary.place([before], { pinned: false }).catch(() => {});
			}
		}
		await this.#begin({ fresh: true });
		if (text.trim()) return this.#ask(via, text, reply);
		return reply(t('开了一个新的「助手」对话，之后在这里说的话都发到它那里。'));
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
		// Marked (made before 2026-12-04, it may not be yet).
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

/** The conversation's item of an inbox item: the RetainNote's notice, what became of it, what it is about. */
function notifiedOf(entry) {
	return {
		kind: 'notified',
		id: randomUUID(),
		notice: String(entry.kind),
		title: String(entry.title ?? ''),
		body: cut(String(entry.body ?? ''), 1200),
		at: typeof entry.at === 'number' ? entry.at : Date.now(),
		inbox: entry.id,
		outcome: String(entry.outcome ?? ''),
		conversation: entry.conversation ?? null,
		page: entry.page ?? null,
		// Where it went (none: one of before 2026-12-05, QQ).
		...(Array.isArray(entry.channels) && entry.channels.length ? { channels: entry.channels.map(String) } : {}),
		// A connection test: shown, not told its AI.
		...(entry.kind === 'test' ? { told: true } : {}),
	};
}

/** The notices told the AI at most at a time: the latest; those before them only marked told. */
export const NOTICES_TOLD = 10;

/**
 * The notices put in `session` since its agent was last told (`notified` items not `told`): marked told, the latest
 * `NOTICES_TOLD` given with what is said now (AgentSessions' `beforeTurn`: PromptContext `notices`).
 * AI turn-end cards are for the timeline and do not count toward that limit.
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
	const context = untold.filter((item) => item.notice !== 'ai-done' && item.notice !== 'follow-up').slice(-NOTICES_TOLD);
	if (!context.length) return {};
	return { notices: context.map((item) => ({ kind: item.notice, title: item.title, body: item.body ?? '', at: item.at, conversation: item.conversation ?? null, page: item.page ?? null, ...(item.outcome ? { outcome: item.outcome } : {}) })) };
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
