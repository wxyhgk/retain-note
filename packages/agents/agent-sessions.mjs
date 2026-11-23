import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { basename, delimiter, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable, Writable } from 'node:stream';
import { client, ndJsonStream, PROTOCOL_VERSION } from '@agentclientprotocol/sdk';

import { commandWords, endWithServer, loginShell } from '@blog/process/tasks.mjs';
import { goalAfter } from './goal.mjs';
import { handoffOf } from './handoff.mjs';
import { refusedByService } from './refused.mjs';
import { plainTell, saidWhole, withContext } from './telling.mjs';
import { t } from '@blog/i18n/index.mjs';

/**
 * The AI panel's conversations: a coding agent (Claude Code, Codex) that reads, runs and writes by itself, spoken to
 * through the Agent Client Protocol (ACP) by its adapter (`claude-agent-acp`, `codex-acp`), one adapter process per
 * conversation, in the article's folder. What the agent does comes as typed updates (its words, its thinking, each
 * tool it calls and how that went, its plan, what it asks leave for); they are kept here as a transcript of items,
 * which a page following the conversation is sent whole and then item by item.
 *
 * What the items are (`user`, `message`, `thought`, `tool`, `plan`, `compaction`, `question`, `permission`, `notice`,
 * `stop`, `error`, `changes`), what a conversation's summary is, and the events a follower is sent (`all`, `item`,
 * `append`, `gone`, `session`, `aside`): the types of @blog/agent-protocol/conversation.ts (`ConversationItem`,
 * `Conversation`, `ConversationEvent`), which the page is checked against. This file is not type-checked: what it
 * sends is kept to them by hand.
 *
 * What the author said is kept with the notes as they were just before (`checkpoint` of a user item), so that the
 * conversation can go back to before it (回退), its files too; what a turn changed (turn-checkpoints.mjs) is its
 * `changes` item, at its end.
 *
 * Given a store (chat-store.mjs), each conversation is kept in `chats/` as it goes, and is there after the Studio
 * restarts: shown as it was (state `saved`, no adapter running), and gone on with when it is next spoken to, the
 * agent's own session loaded again (ACP `session/resume` or `session/load`), so that it remembers what was said.
 */

/** What the adapter wrote to stderr, kept to say why it failed. */
const STDERR_KEPT = 4000;
/** Conversations kept in memory once over (closed, failed, or read back from chats/); the oldest go. */
const KEPT_OVER = 20;
/** How long after a change a conversation is written to chats/ (another change in that time, later). */
const SAVE_AFTER = 400;
/** States a conversation is gone on with from: its agent's session loaded again, in a new adapter. */
const ASLEEP = new Set(['saved', 'closed', 'failed']);
/** The pictures the author may give with what they say, by extension. */
/** What says a turn went wrong or was stopped: taken away when it is gone on with (again). */
const GONE_WRONG = new Set(['error', 'notice', 'stop']);
/**
 * What is put after a turn by the host, not by its agent (what it changed of the notes, of the memory; a notice the
 * author was sent, `notified`): not what the turn ended with.
 */
const AFTER_TURN = new Set(['changes', 'remembered', 'notified']);

/** Told an agent other than pi in this process when a turn that failed or was stopped is gone on with (重试, 继续). */
const AGAIN = '[上一次回答中途出错或被停下了，没有完成。请从中断的地方接着完成我上面的请求；已经做完的步骤不用重做。]'; // i18n-ignore: for the AI

const PICTURE_TYPES = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
/**
 * An adapter left running takes 100–300 MB (Codex's two processes): those of conversations not spoken in for this
 * long are stopped, and of the others no more than so many are kept; each is woken (its session loaded again, about
 * 1.5 s) when spoken to next.
 */
const IDLE_SLEEP = 10 * 60_000;
const AWAKE_MAX = 3;
const TIDY_EVERY = 60_000;
/** How long one told to stop may take to, before it is stopped by force (AgentSession #forceStop). */
const STOP_WAIT = 10_000;

export class AgentSessions {
	/** @type {Map<string, AgentSession>} */
	#sessions = new Map();
	/** Those of the Studio's own (inline-ai.mjs): not the panel's conversations, ended with them. */
	#unlisted = new Set();
	/** All closed (the server going away): one that comes up after is closed at once. */
	#closed = false;
	#path = null;
	/** Conversations being woken (their agent started again), each its waking: asked again meanwhile, the same. */
	#waking = new Map();
	/** Conversations changed and not yet written: each one's timer. */
	#saving = new Map();
	/** Conversations deleted: never written to chats/ again, whatever they say as they stop. */
	#removed = new WeakSet();
	/** The notes before and after each turn (turn-checkpoints.mjs); none: turns not kept. */
	checkpoints = null;
	/**
	 * A conversation made ready before it is asked for (an agent takes 2–5 s to start): the next begun with the same
	 * agent, place and service takes it, and another is made ready. One at most.
	 * @type {{ key: string, session: AgentSession, ready: Promise<boolean> } | null}
	 */
	#spare = null;
	#tidying = null;
	/** How an agent is served in this process instead of started (pi, by the Studio's pi-agent.mjs); none: always started. */
	#inProcess = null;
	/** How what goes with what the author says is told (telling.mjs), the host's; given to each conversation. */
	tell = plainTell;
	/** Where what the agents say their turns used is noted (the host's: 设置 › AI › 用量); none: not noted. */
	usageLog = null;

	/**
	 * The host's, told of each turn of a listed conversation once it is over (not of the editor's AI): the conversation
	 * and the turn's items, from what the author said on. None: no one told.
	 * @type {((session: AgentSession, turn: Array<Record<string, any>>) => void) | null}
	 */
	afterTurn = null;
	/**
	 * The host's, asked as each turn of a listed conversation begins, before its agent is told anything: what more to
	 * tell it (fields of a PromptContext, as `memory`), or nothing. None: nothing more told.
	 * @type {((session: AgentSession) => Promise<Record<string, unknown>> | Record<string, unknown>) | null}
	 */
	beforeTurn = null;
	/**
	 * The host's, told of each turn of a listed conversation over, however it ended (stopped, gone wrong too). None: no one.
	 * @type {((session: AgentSession) => void) | null}
	 */
	turnOver = null;
	/**
	 * The host's, told each change of a listed conversation as its followers are (`item`, `append`, `session`…; not the
	 * first `all`): what it asks the author as it asks it (leave, a question), for one. None: no one.
	 * @type {((session: AgentSession, event: Record<string, any>) => void) | null}
	 */
	changed = null;
	/**
	 * The host's: what more goes in the environment of a conversation's agent (and of the programs it runs), as it
	 * is started: which conversation it is, for one. None: nothing more.
	 * @type {((session: AgentSession) => Record<string, string>) | null}
	 */
	envOf = null;

	/**
	 * @param {{ binFolder: string, shell?: string, env?: NodeJS.ProcessEnv, store?: import('./chat-store.mjs').ChatStore | null, checkpoints?: import('./turn-checkpoints.mjs').TurnCheckpoints | null, inProcess?: InProcess | null, tell?: import('./telling.mjs').Tell, usage?: UsageLog | null, afterTurn?: ((session: AgentSession, turn: Array<Record<string, any>>) => void) | null, beforeTurn?: ((session: AgentSession) => Promise<Record<string, unknown>> | Record<string, unknown>) | null, turnOver?: ((session: AgentSession) => void) | null, changed?: ((session: AgentSession, event: Record<string, any>) => void) | null, envOf?: ((session: AgentSession) => Record<string, string>) | null }} options
	 * `binFolder`: the project's node_modules/.bin, where the adapters are, put first on their PATH; `store`: where
	 * the conversations are kept (none: forgotten when the server stops); `checkpoints`: where the notes are kept as
	 * they were before and after each turn (none: what a turn changed not listed, nor gone back to); `inProcess`: pi
	 * served in this process when an agent's command is `pi-acp` (none: pi-acp started as any adapter is); `tell`:
	 * how the agents are told where the author is (telling.mjs; none: `plainTell`, no host's conventions); `usage`: where
	 * what each turn used is noted, as its agent says it (none: not noted); `afterTurn`: told of each turn over (none: no one);
	 * `beforeTurn`: asked what more to tell as each turn begins; `turnOver`: told of each turn over, however it ended;
	 * `changed`: told each change of a listed conversation; `envOf`: what more goes in a conversation's agent's environment
	 */
	constructor({ binFolder, shell = process.env.SHELL || '/bin/zsh', env = process.env, store = null, checkpoints = null, inProcess = null, tell = plainTell, usage = null, afterTurn = null, beforeTurn = null, turnOver = null, changed = null, envOf = null }) {
		this.envOf = envOf;
		this.binFolder = binFolder;
		this.usageLog = usage;
		this.#inProcess = inProcess;
		this.tell = tell;
		this.afterTurn = afterTurn;
		this.beforeTurn = beforeTurn;
		this.turnOver = turnOver;
		this.changed = changed;
		this.shell = shell;
		this.env = env;
		this.store = store;
		this.checkpoints = checkpoints;
		this.#tidying = setInterval(() => this.#tidy(), TIDY_EVERY);
		this.#tidying.unref?.();
	}

	/**
	 * Starts a conversation with `agent` (its ACP command) in `cwd`; resolves once its adapter has a session.
	 * `models`: the service it was started for (panel-models.mjs), whose models are shown: Claude Code's tiers by the
	 * names of the models they stand for (`main`, `fast`), or pi's models of one service (`provider`), the first of
	 * them chosen if another was.
	 * @param {{ agent: { id: string, name: string, acp: string }, cwd: string, slug?: string | null, env?: Record<string, string>, models?: { name: string, main?: string, fast?: string, provider?: string } | null }} options
	 */
	async start({ agent, cwd, slug = null, env = {}, models = null, listed = true }) {
		// The one made ready for these, if it is.
		const spare = listed ? await this.#takeSpare(spareKey(agent, cwd, env, models)) : null;
		if (spare) {
			this.#list(spare);
			this.#tidy();
			return spare;
		}
		// As the agent sees it (no link in it: /private/var… on a Mac), so the paths it names are shown under it.
		const session = new AgentSession({ agent, cwd: await realpath(cwd), slug, models, id: listed ? this.store?.newId() : undefined, tell: this.tell });
		if (listed) {
			this.#list(session);
		} else {
			this.#unlisted.add(session);
			session.onClose = () => this.#unlisted.delete(session);
		}
		await this.#open(session, agent, env, false);
		if (models?.provider) await session.useService(models.provider);
		if (listed) this.#tidy();
		return session;
	}

	/**
	 * A conversation made ready with `agent` (its adapter started, a session of its own), for the next begun with the
	 * same; one made ready for others before is let go.
	 */
	prepare({ agent, cwd, env = {}, models = null }) {
		const key = spareKey(agent, cwd, env, models);
		if (this.#closed || this.#spare?.key === key) return;
		this.#dropSpare();
		const session = new AgentSession({ agent, cwd, slug: null, models, id: this.store?.newId(), tell: this.tell });
		const ready = (async () => {
			session.cwd = await realpath(cwd);
			await this.#open(session, agent, env, false);
			if (models?.provider) await session.useService(models.provider);
			return true;
		})().catch(() => false);
		this.#spare = { key, session, ready };
	}

	/** The conversation made ready for `key`, once it is, taken (null: none, or it failed). */
	async #takeSpare(key) {
		const spare = this.#spare;
		if (!spare || spare.key !== key) return null;
		this.#spare = null;
		if ((await spare.ready) && spare.session.state === 'idle') return spare.session;
		spare.session.close();
		return null;
	}

	#dropSpare() {
		const spare = this.#spare;
		this.#spare = null;
		if (spare) void spare.ready.then(() => spare.session.close());
	}

	/** The host's hooks of each turn (`afterTurn`, `beforeTurn`, `turnOver`) and of each change (`changed`), given a conversation listed. */
	#hooks(session) {
		session.afterTurn = (turn) => this.afterTurn?.(session, turn);
		session.beforeTurn = () => this.beforeTurn?.(session) ?? {};
		session.turnOver = () => this.turnOver?.(session);
		session.subscribe((event) => {
			if (event.type !== 'all') this.changed?.(session, event);
		});
	}

	/** A conversation among those listed, kept in chats/ once spoken to. */
	#list(session) {
		session.checkpoints = this.checkpoints;
		this.#hooks(session);
		this.#sessions.set(session.id, session);
		this.#forgetOld();
		this.#keep(session);
		if (this.store) session.page = this.store.page(session.id);
	}

	/**
	 * The adapters left running, few: a conversation not spoken in for IDLE_SLEEP has its stopped, and of the others idle
	 * the latest AWAKE_MAX are kept running. Stopped, it is as it was (state `saved`), woken when spoken to.
	 */
	#tidy() {
		const now = Date.now();
		const idle = [...this.#sessions.values()].filter((session) => session.state === 'idle').sort((a, b) => b.activeAt - a.activeAt);
		idle.forEach((session, at) => {
			if (at >= AWAKE_MAX || now - session.activeAt > IDLE_SLEEP) session.sleep();
		});
	}

	/**
	 * Goes on with a conversation over (read back from chats/, closed, or its agent gone): `agent` started again, its
	 * session of before loaded; resolves once it can be spoken to. One going on is as it is.
	 * @param {AgentSession} session
	 * @param {{ agent: { id: string, name: string, acp: string }, env?: Record<string, string>, models?: object | null }} options
	 */
	wake(session, { agent, env = {}, models = null }) {
		// Being started already (woken by another request): that one waited for, not a second agent started.
		const going = this.#waking.get(session);
		if (going) return going;
		if (!ASLEEP.has(session.state)) return session.ready();
		const woken = (async () => {
			session.models = models;
			await this.#open(session, agent, env, true);
			if (models?.provider) await session.useService(models.provider);
			this.#tidy();
			return session;
		})().finally(() => this.#waking.delete(session));
		this.#waking.set(session, woken);
		return woken;
	}

	async #open(session, agent, env, again) {
		session.usageLog = this.usageLog;
		const path = `${this.binFolder}${delimiter}${env.PATH ?? (await this.#loginPath())}`;
		await session.open(commandWords(agent.acp), { ...this.env, ...env, ...(this.envOf?.(session) ?? {}), PATH: path }, { again, inProcess: this.#inProcess });
		if (this.#closed) {
			session.close();
			throw Object.assign(new Error(t('RetainNote 正在停下')), { statusCode: 503 });
		}
	}

	/** A conversation going on (or over, still in memory). */
	get(id) {
		const session = this.#sessions.get(id);
		if (!session) throw Object.assign(new Error(t('没有这个对话')), { statusCode: 404 });
		return session;
	}

	/** A conversation going on, or one kept in chats/, read back (state `saved`). */
	async find(id) {
		const known = this.#sessions.get(id);
		if (known || !this.store) return known ?? this.get(id);
		const record = await this.store.read(id);
		// Read twice at once: the first one read.
		if (this.#sessions.has(id)) return this.#sessions.get(id);
		const session = AgentSession.kept(record, this.store.page(id), this.tell);
		session.checkpoints = this.checkpoints;
		this.#hooks(session);
		this.#sessions.set(id, session);
		this.#forgetOld();
		this.#keep(session);
		return session;
	}

	/**
	 * Those going on, then those kept in chats/ (the latest first); none begun and not spoken to that is over. Once the
	 * author has dragged them (`order.json`), in that order, those new since (not in it) first.
	 */
	async list() {
		// Read from chats/ first, what is in memory looked at after: one read back meanwhile (opened as this was
		// read) is then listed as it is in memory, not left out of both.
		const records = this.store ? await this.store.list() : [];
		const rank = new Map(((await this.store?.order()) ?? []).map((id, index) => [id, index]));
		const live = [...this.#sessions.values()].filter((session) => spokenTo(session) || !ASLEEP.has(session.state)).reverse();
		// Kept ones never spoken to (begun as pages, left empty) are not listed.
		const kept = records.filter((record) => !this.#sessions.has(record.id) && record.items?.some((item) => item.kind === 'user')).map(AgentSession.summaryOf);
		const all = [...live.map((session) => session.summary()), ...kept];
		if (!rank.size) return all;
		const placed = (entry) => rank.get(entry.id) ?? -1;
		return all
			.map((entry, index) => ({ entry, index }))
			.sort((a, b) => placed(a.entry) - placed(b.entry) || a.index - b.index)
			.map(({ entry }) => entry);
	}

	/**
	 * A conversation named by the author (`by: 'you'`): kept so (the agent's own title no longer put over it), its page's
	 * title too. Or titled by the host's AI that tidies conversations (`by: 'ai'`): never over the author's name (null
	 * then), nor the agent's own put over it; the author may still name it.
	 */
	async rename(id, title, { by = 'you' } = {}) {
		const name = String(title ?? '').trim();
		if (!name) throw Object.assign(new Error(t('名字不能为空')), { statusCode: 400 });
		const session = this.#sessions.get(id);
		if (session) {
			if (by === 'ai' && session.named) return null;
			// Told once kept: told first, what keeps it on each change would keep it as spoken in now.
			session.retitle(name, by, { tell: false });
			if (this.store && spokenTo(session)) {
				// Named, not spoken in: when it was last spoken in stays as it was.
				const updated = session.updated;
				const record = session.record();
				session.updated = record.updated = updated;
				await this.store.save(record);
			}
			session.announce();
		} else if (this.store) {
			const { aiTitled, ...record } = await this.store.read(id);
			if (by === 'ai' && record.named) return null;
			await this.store.save(by === 'ai' ? { ...record, title: name, aiTitled: true } : { ...record, title: name, named: true });
		}
		await this.store?.retitle(id, name);
		return { id, title: name };
	}

	/** The conversations in the order the author dragged them into. */
	async reorder(ids) {
		if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) throw Object.assign(new Error(t('顺序不对')), { statusCode: 400 });
		await this.store?.setOrder(ids);
		return { ids };
	}

	close(id) {
		this.get(id).close();
	}

	/**
	 * The conversation `id` gone back to before what the author said in `item` (回退): that and all after it taken
	 * out (its page written again without them), the agent's memory of them too; `files`, the files the turns since
	 * changed put back as they were. Resolves with what was said there (to be put back in the input), and the files
	 * put back or not.
	 */
	async rewind(id, item, { files = false } = {}) {
		const session = await this.find(id);
		const done = await session.rewind(item, { files });
		if (this.store && (session.madePage || session.pageThrough)) {
			const through = session.pageThrough ? session.items.findIndex((entry) => entry.id === session.pageThrough) + 1 : 0;
			const record = session.record();
			await this.store.rewrite(record, session.items.slice(0, through));
			await this.store.save(record);
			session.pageWrote(session.pageThrough);
		}
		return done;
	}

	/**
	 * A conversation of its own from `id` as it was through the turn of `item` (另开对话): what was said till then
	 * copied, the first is left as it is; its agent, spoken to, begins a session of its own, told the gist of it.
	 */
	async fork(id, item) {
		if (!this.store) throw Object.assign(new Error(t('对话没有地方存')), { statusCode: 500 });
		const source = await this.find(id);
		const at = source.items.findIndex((entry) => entry.id === item);
		if (at < 0) throw Object.assign(new Error(t('没有这一条')), { statusCode: 404 });
		// Through the end of its turn: up to the next thing the author said (not a word said while it worked).
		let end = at + 1;
		while (end < source.items.length && !(source.items[end].kind === 'user' && !source.items[end].steer)) end += 1;
		const items = structuredClone(source.items.slice(0, end)).map((entry) => (entry.kind === 'permission' && !entry.chosen ? { ...entry, chosen: 'cancelled' } : entry));
		const now = new Date().toISOString();
		const summary = source.summary();
		const kept = new Set(items.map((entry) => entry.id));
		const asides = structuredClone(source.asides.filter((aside) => kept.has(aside.item)));
		const record = { id: this.store.newId(), agent: source.agent, acpSessionId: null, cwd: source.cwd, slug: source.slug, title: t('{title}（分支）', { title: summary.title || t('新对话') }), named: true, created: now, updated: now, service: summary.service, configOptions: source.configOptions, items, pageThrough: items.at(-1)?.id ?? null, ...(asides.length ? { asides } : {}), ...(source.goal ? { goal: structuredClone(source.goal) } : {}) };
		await this.store.save(record);
		await this.store.rewrite(record, items);
		return (await this.find(record.id)).summary();
	}

	/**
	 * The conversations kept with all of `query`'s words (any case) in their title or in what was said: the latest
	 * first, each with a few lines where they are.
	 */
	async search(query, { limit = 50 } = {}) {
		const words = String(query ?? '').toLowerCase().split(/\s+/u).filter(Boolean);
		if (!words.length) return [];
		const live = new Map([...this.#sessions.values()].filter(spokenTo).map((session) => [session.id, { id: session.id, agent: session.agent, title: session.summary().title, named: true, items: session.items, created: session.created, updated: session.updated }]));
		const kept = this.store ? (await this.store.list()).filter((record) => !live.has(record.id)) : [];
		const all = [...live.values(), ...kept].sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
		const found = [];
		for (const record of all) {
			const said = (record.items ?? []).filter((item) => (item.kind === 'user' || item.kind === 'message') && typeof item.text === 'string');
			if (!said.some((item) => item.kind === 'user')) continue;
			const title = record.named ? (record.title ?? '') : titleFrom(record.title ?? '') || titleFrom(said.find((item) => item.kind === 'user')?.text ?? '');
			const text = [title, ...said.map((item) => item.text)].join('\n').toLowerCase();
			if (!words.every((word) => text.includes(word))) continue;
			const hits = said.filter((item) => words.some((word) => item.text.toLowerCase().includes(word))).slice(0, 3).map((item) => ({ kind: item.kind, text: passageOf(item.text, words) }));
			found.push({ id: record.id, title, agent: record.agent, updated: record.updated ?? record.created, hits });
			if (found.length >= limit) break;
		}
		return found;
	}

	/** A conversation gone: stopped, and its folder of chats/ removed. */
	async remove(id) {
		const session = this.#sessions.get(id);
		if (session) {
			// Never written again: what it says as it stops (a turn cut short) must not bring its folder back.
			this.#removed.add(session);
			clearTimeout(this.#saving.get(session));
			this.#saving.delete(session);
			session.close();
			this.#sessions.delete(id);
		}
		await this.store?.remove(id);
	}

	closeAll() {
		this.#closed = true;
		clearInterval(this.#tidying);
		this.#dropSpare();
		for (const session of [...this.#sessions.values(), ...this.#unlisted]) session.close();
		// What changed last, written before the server goes.
		// A turn going on as the server stops: what there is of it put on the page.
		for (const session of this.#sessions.values()) {
			if (this.store && session.unwritten().length) {
				this.#page(session);
				this.#saving.set(session, null);
			}
		}
		for (const [session, timer] of this.#saving) {
			clearTimeout(timer);
			try {
				this.store?.save(session.record(), { sync: true });
			} catch {
				// Kept as it was last written.
			}
		}
		this.#saving.clear();
	}

	/** A conversation begun to be a page (opened in the editor): its page and record there at once, before it is spoken to. */
	async makePage(session) {
		if (!this.store) throw Object.assign(new Error(t('对话没有地方存')), { statusCode: 500 });
		await this.store.append(session.record(), []);
		await this.store.save(session.record());
		session.madePage = true;
	}

	/**
	 * Each change to `session` written to chats/ a moment later (once it has been spoken to); each turn, once over,
	 * put at the end of its page.
	 */
	#keep(session) {
		if (!this.store) return;
		session.subscribe((event) => {
			if (event.type === 'all' || event.titled || !spokenTo(session) || this.#closed || this.#removed.has(session)) return;
			// After this event has reached every follower: the page written tells them after it, not before.
			if (session.state !== 'running' && session.state !== 'starting') setImmediate(() => !this.#closed && !this.#removed.has(session) && this.#page(session));
			clearTimeout(this.#saving.get(session));
			this.#saving.set(session, setTimeout(() => {
				this.#saving.delete(session);
				if (this.#removed.has(session)) return;
				this.store.save(session.record()).catch(() => {});
			}, SAVE_AFTER));
		});
	}

	/**
	 * What was said since the page was last added to, added at its end (at once, so that it is there once and only
	 * once whatever comes next); followers told once it is there.
	 */
	#page(session) {
		const turn = session.unwritten();
		if (!turn.length) return;
		try {
			this.store.append(session.record(), turn, { sync: true });
			session.pageWrote(turn.at(-1).id);
		} catch (error) {
			console.warn(`[studio] 没能把对话写进 ${session.id}/index.md：${error instanceof Error ? error.message : error}`); // i18n-ignore: developer log
		}
	}

	#forgetOld() {
		const over = [...this.#sessions.values()].filter((session) => ASLEEP.has(session.state) && !this.#saving.has(session));
		for (const session of over.slice(0, Math.max(0, over.length - KEPT_OVER))) this.#sessions.delete(session.id);
	}

	/**
	 * The PATH a login shell has (the author's terminal's, longer than the server's when the Mac app started it), asked
	 * once. Asked between marks, so what a shell's startup prints is not taken for it.
	 */
	async #loginPath() {
		this.#path ??= new Promise((resolve) => {
			execFile(loginShell(this.shell), ['-lc', 'printf "\\n__studio_path__%s\\n" "$PATH"'], { env: this.env, timeout: 5000 }, (_error, stdout) => {
				const line = String(stdout ?? '').split('\n').find((text) => text.startsWith('__studio_path__'));
				resolve(line ? line.slice('__studio_path__'.length) : this.env.PATH ?? '');
			});
		});
		return this.#path;
	}
}

/** One conversation: its adapter, its ACP session, its transcript, who follows it. */
class AgentSession {
	/** 'starting' | 'idle' | 'running' | 'closed' | 'failed' | 'saved' (read back from chats/, no adapter) */
	state = 'starting';
	title = '';
	/** Named by the author (renamed): the agent's own title is no longer put over it. */
	named = false;
	/** Titled by the host's AI that tidies conversations (AgentSessions.rename by 'ai'): nor is the agent's put over it. */
	aiTitled = false;
	error = '';
	/** @type {Array<Record<string, any>>} */
	items = [];
	/**
	 * 问问 asked beside it (ai-aside.mjs), kept with it but not in it (its AI never told): each its id, the answer it
	 * was asked of (`item`) and the words selected, its questions and answers (`turns`).
	 * @type {Array<{ id: string, item: string, selected: string, created: string, turns: Array<{ question: string, answer: string, failed?: string }> }>}
	 */
	asides = [];
	/**
	 * Its goal (/goal: goal.mjs), told its agent with each thing said while it is there; null for none.
	 * @type {import('./goal.mjs').Goal | null}
	 */
	goal = null;
	/** @type {Map<string, Record<string, any>>} */
	#byId = new Map();
	/** @type {Set<(event: Record<string, any>) => void>} */
	#listeners = new Set();
	/** Leave asked, or a question, not yet answered: the item's id → how to answer. */
	#asked = new Map();
	/** Its turns, counted: one ended by force is not ended again when its answer comes after all. */
	#turns = 0;
	/** Whether its adapter takes words while it works over ACP's steering extension (Claude Code's, Codex's). */
	#steering = false;
	/** Whether its agent takes pictures in what it is told. */
	/** Whether its agent takes pictures: null till it has said (as it starts), so a picture given meanwhile is not refused. */
	#seesPictures = null;
	configOptions = [];
	modes = null;
	commands = [];
	usage = null;
	/** Where what its turns used is noted (AgentSessions' `usageLog`); none: not noted. */
	usageLog = null;
	/** What its agent last said the conversation has cost (in this adapter: a new one starts again from nothing). */
	#costSaid = null;
	/** What was said, as of when `updated` was last set (saidKey): a save with nothing new said keeps `updated`. */
	#said = '';
	/**
	 * The model its agent last said it used (Claude Code, with what the conversation cost: `_meta['_claude/model']`), for
	 * the turn's tokens said just after, so that both are one model's.
	 */
	#modelSaid = null;
	#child = null;
	/** pi served in this process instead of a child (AgentSessions' `inProcess`): how to stop it. */
	#here = null;
	#connection = null;
	#acpId = null;
	#stderr = '';
	/** Words the agent sends unasked when a session begins, left out of the conversation. */
	#prelude = null;
	/** What was said before, told again by an adapter as its session is loaded: not said anew. */
	#replaying = false;
	/** Gone on with in a new session of the agent's (the one before could not be loaded): it is told where what was said is. */
	#forgot = false;
	/** The notes before and after each turn (turn-checkpoints.mjs), given by AgentSessions; none: not kept. */
	checkpoints = null;
	/** The notes as they were when the turn going on began (a snapshot), to say what it changed once it is over. */
	#turnFrom = null;
	/** Stopped while the notes were being kept, before the agent was told anything: not told then. */
	#stoppedEarly = false;
	/** Told of each turn over, ended as it should (AgentSessions' `afterTurn`): its items, from what the author said on. */
	afterTurn = null;
	/** Asked as each turn begins what more to tell its agent (AgentSessions' `beforeTurn`). */
	beforeTurn = null;
	/** Told of each turn over, however it ended (AgentSessions' `turnOver`). */
	turnOver = null;
	/**
	 * The memory last told its agent (PromptContext `memory`, its `key`), told again only when it changes, or to a session
	 * of the agent's begun anew; pi in this process has it in its system prompt each run.
	 */
	#memoryTold = null;
	/** Whether its agent has been told to cite the notes (PromptContext `cite`): once a session of the agent's, as the memory. */
	#citeTold = false;
	/** Resolves once the turn going on has been told the agent (words said in between wait for it). */
	#told = Promise.resolve();
	/** Resolves once what the last turn changed is listed (#changed). */
	#listing = Promise.resolve();
	#forget = () => {};

	/** @param {{ agent: { id: string, name: string }, cwd: string, slug: string | null, models?: object | null, id?: string, tell?: import('./telling.mjs').Tell }} options */
	constructor({ agent, cwd, slug, models = null, id = randomUUID(), tell = plainTell }) {
		this.id = id;
		/** How it tells its agent where the author is (AgentSessions' `tell`). */
		this.tell = tell;
		this.agent = { id: agent.id, name: agent.name };
		this.cwd = cwd;
		this.slug = slug;
		this.models = models;
		this.created = new Date().toISOString();
		/** When it was last spoken in (said to, or said something): the list's order. Opened, woken, its model chosen: not. */
		this.updated = this.created;
		this.#said = saidKey(this);
		/** Where it is kept as a page (chats/…/index.md), if it is. */
		this.page = null;
		/** The last item put on that page (null: none yet). */
		this.pageThrough = null;
		/** Begun as a page (AgentSessions.makePage), before anything was said. */
		this.madePage = false;
		/** How long it may take to stop when told to, before it is stopped by force. */
		this.stopWait = STOP_WAIT;
	}

	/** A conversation of chats/, as it was left: shown, not going on until it is woken (AgentSessions.wake). */
	static kept(record, page, tell = plainTell) {
		const session = new AgentSession({ agent: record.agent, cwd: record.cwd, slug: record.slug ?? null, id: record.id, tell });
		session.state = 'saved';
		session.title = record.named ? (record.title ?? '') : titleFrom(record.title ?? '');
		session.named = record.named === true;
		session.aiTitled = !session.named && record.aiTitled === true;
		session.created = record.created;
		session.updated = record.updated ?? record.created;
		session.configOptions = record.configOptions ?? [];
		// What was going when it was left (the Studio closed or gone mid-turn) is not going now.
		session.items = (record.items ?? []).map((item) => {
			const kept = cutOff(item) ?? item;
			// pi's tries again, kept before they came as passing (the flag lost on the way): passing now.
			if (kept.kind === 'notice' && !kept.passing && TRIED_AGAIN.test(kept.title)) return { ...kept, passing: true };
			// Kept before diffs were cut to the change: cut now (written so when it is saved next).
			return kept.kind === 'tool' && Array.isArray(kept.content) ? { ...kept, content: kept.content.map(trimmedDiff) } : kept;
		});
		for (const item of session.items) session.#byId.set(item.id, item);
		session.#acpId = record.acpSessionId ?? null;
		session.asides = Array.isArray(record.asides) ? record.asides : [];
		session.goal = goalOf(record);
		session.page = page;
		session.madePage = true;
		// Kept before pages were added to turn by turn: all of it was written on it.
		session.pageThrough = record.pageThrough === undefined ? session.items.at(-1)?.id ?? null : record.pageThrough;
		session.#said = saidKey(session);
		return session;
	}

	/** What the list says of a conversation of chats/ not read back. */
	static summaryOf(record) {
		return { id: record.id, agent: record.agent, slug: record.slug ?? null, cwd: record.cwd, title: record.named ? (record.title ?? '') : titleFrom(record.title ?? ''), ...titledBy(record), state: 'saved', error: '', created: record.created, updated: record.updated ?? record.created, configOptions: record.configOptions ?? [], modes: null, commands: [], usage: null, service: record.service ?? null, pageThrough: record.pageThrough === undefined ? record.items?.at(-1)?.id ?? null : record.pageThrough, onPage: true, goal: goalOf(record) };
	}

	summary() {
		return { id: this.id, agent: this.agent, slug: this.slug, cwd: this.cwd, title: this.#title(), ...titledBy(this), state: this.state, error: this.error, created: this.created, updated: this.updated, configOptions: this.#shownOptions(), modes: this.modes, commands: this.commands, usage: this.usage, service: this.models?.name ?? null, serviceId: this.models?.id ?? null, pageThrough: this.pageThrough, onPage: this.madePage || spokenTo(this), canSteer: this.#here !== null || this.#steering, seesPictures: this.#seesPictures, goal: this.goal };
	}

	/**
	 * Gone on with by another agent (asleep: AgentSessions.wake starts it): a session of its own, told where what was
	 * said before is.
	 */
	handTo(agent) {
		if (!ASLEEP.has(this.state)) throw Object.assign(new Error(t('它还在做事：等它做完再换')), { statusCode: 409 });
		this.agent = { id: agent.id, name: agent.name };
		this.#acpId = null;
		this.configOptions = [];
	}

	/** The items since the last put on its page. */
	unwritten() {
		const from = this.pageThrough ? this.items.findIndex((item) => item.id === this.pageThrough) + 1 : 0;
		return this.items.slice(from);
	}

	/** Its page has what was said up to the item `id`: its followers told (a page open in the editor reads it again). */
	pageWrote(id) {
		this.pageThrough = id;
		this.#tell({ type: 'session', session: this.summary() });
	}

	/** Named by the author (`you`), or titled by the host's AI (`ai`): followers told (`tell`; else by `announce`). */
	retitle(title, by = 'you', { tell = true } = {}) {
		this.title = title;
		this.named = by !== 'ai';
		this.aiTitled = by === 'ai';
		if (tell) this.announce();
	}

	/**
	 * Followers told its title now (`titled`: not a change to keep as spoken in — AgentSessions' rename has kept it, as
	 * it was last spoken in).
	 */
	announce() {
		this.#tell({ type: 'session', session: this.summary(), titled: true });
	}

	/** The title its agent gave it, or (Codex gives none) the start of what the author said first. */
	#title() {
		if (this.title) return this.title;
		return titleFrom(this.items.find((item) => item.kind === 'user')?.text ?? '');
	}

	/** It as kept in chats/ (chat-store.mjs): leave still asked, refused, as it will be once it is read back. */
	record() {
		// Only when something new was said: opening it, waking it, choosing its model must not move it in the list.
		const said = saidKey(this);
		if (said !== this.#said) {
			this.#said = said;
			this.updated = new Date().toISOString();
		}
		const items = this.items.map((item) => (item.kind === 'permission' && !item.chosen ? { ...item, chosen: 'cancelled' } : item));
		return { id: this.id, agent: this.agent, acpSessionId: this.#acpId, cwd: this.cwd, slug: this.slug, title: this.#title(), ...(this.named ? { named: true } : this.aiTitled ? { aiTitled: true } : {}), created: this.created, updated: this.updated, service: this.models?.name ?? null, configOptions: this.configOptions, items, pageThrough: this.pageThrough, ...(this.asides.length ? { asides: this.asides } : {}), ...(this.goal ? { goal: this.goal } : {}) };
	}

	/**
	 * Its goal set, paused, gone on with or cleared (/goal: goal.mjs goalAfter); told its agent from the next thing said.
	 * @param {import('./goal.mjs').GoalCommand} command
	 */
	setGoal(command) {
		this.goal = goalAfter(this.goal, command);
		this.#tell({ type: 'session', session: this.summary() });
		return this.summary();
	}

	/**
	 * Its options as the page shows them: on another service, the models are that service's (Claude Code's tiers are
	 * all it was told of: the main model for the default, opus and sonnet, the fast one for haiku), not Claude's.
	 */
	#shownOptions() {
		if (!this.models || (!this.models.main && !this.models.provider)) return this.configOptions;
		const { main, fast, provider, providers = [provider] } = this.models;
		return this.configOptions.map((option) => {
			if (option.category !== 'model' || option.type !== 'select') return option;
			if (provider) return { ...option, options: modelChoices(option).filter((choice) => providers.some((id) => choice.value.startsWith(`${id}/`))) };
			const options = [{ value: 'default', name: main }, ...(fast && fast !== main ? [{ value: 'haiku', name: t('{fast}（快）', { fast }) }] : [])];
			return { ...option, options, currentValue: option.currentValue === 'haiku' && options.length > 1 ? 'haiku' : 'default' };
		});
	}

	/** Follows the conversation: told it whole at once, then each change. Returns how to stop. */
	subscribe(listener) {
		listener({ type: 'all', session: this.summary(), items: this.items, asides: this.asides });
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	/**
	 * Starts its adapter and a session of the agent's; `again`: the session it had loaded instead (a new one if that
	 * cannot be, the agent then told where what was said is); `inProcess`: how pi is served in this process, if it is.
	 * @param {string[]} argv
	 * @param {Record<string, string>} env
	 * @param {{ again?: boolean, inProcess?: InProcess | null }} [options]
	 */
	async open(argv, env, { again = false, inProcess = null } = {}) {
		if (!argv.length) throw Object.assign(new Error(t('{name} 没有 ACP 命令', { name: this.agent.name })), { statusCode: 400 });
		if (again) {
			this.error = '';
			this.#stderr = '';
			this.#setState('starting');
		}
		this.#costSaid = null;
		this.#modelSaid = null;
		const app = client({ name: 'studio' })
			.onNotification('session/update', ({ params }) => this.#update(params.update))
			.onRequest('session/request_permission', ({ params, signal }) => this.#askLeave(params, signal))
			.onRequest('elicitation/create', ({ params, signal }) => this.#askForm(params, signal));
		/** Resolves when its adapter ends (with why, if it failed); pi in this process never does. */
		let exited;
		if (inProcess && servedHere(argv)) {
			// The project's pi-acp: pi in this process instead, no process started.
			const pi = await inProcess(env);
			this.#child = null;
			this.#here = pi.stop;
			exited = new Promise(() => {});
			this.#connection = app.connect(pi.stream);
		} else {
			const child = spawn(argv[0], argv.slice(1), { cwd: this.cwd, env, stdio: ['pipe', 'pipe', 'pipe'], detached: true });
			this.#child = child;
			if (child.pid) this.#forget = endWithServer(child.pid);
			child.stderr.setEncoding('utf8');
			child.stderr.on('data', (text) => {
				this.#stderr = (this.#stderr + text).slice(-STDERR_KEPT);
			});
			for (const stream of [child.stdin, child.stdout, child.stderr]) stream.on('error', () => {});
			exited = new Promise((resolve) => {
				child.on('error', (error) => resolve(error));
				child.on('close', (code, signal) => resolve(code === 0 || signal === 'SIGTERM' ? null : new Error(t('退出码 {code}', { code: code ?? signal }))));
			});
			// An adapter of before (gone on with in another) ends unheeded.
			void exited.then((error) => this.#child === child && this.#ended(error));
			this.#connection = app.connect(ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout)));
		}
		// What was chosen of its options (model, effort, mode…) before it was stopped: chosen again once it is started.
		const chosen = again ? this.configOptions : [];
		try {
			const agent = this.#connection.agent;
			const opening = (async () => {
				// Questions it asks (Claude Code's AskUserQuestion) as forms in the conversation; notices, and its context
				// compacted, as lines of their own.
				const begun = await agent.request('initialize', { protocolVersion: PROTOCOL_VERSION, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false, elicitation: { form: {} }, session: { notices: {}, compaction: {} } } });
				this.#steering = begun._meta?.steering?.supported === true;
				this.#seesPictures = begun.agentCapabilities?.promptCapabilities?.image === true;
				const before = again ? await this.#loadAgain(agent, begun.agentCapabilities ?? {}) : null;
				if (before) return before;
				if (again && this.items.length) this.#forgot = true;
				this.#memoryTold = null;
				this.#citeTold = false;
				return agent.request('session/new', { cwd: this.cwd, mcpServers: [] });
			})();
			// An adapter that exits before it answers (not installed, not logged in) says so on stderr.
			const made = await Promise.race([opening, exited.then((error) => Promise.reject(error ?? new Error(t('提前退出了'))))]);
			this.#acpId = made.sessionId ?? this.#acpId;
			// What pi-acp says of pi when a session begins (its version, skills, extensions): not an answer.
			this.#prelude = made._meta?.piAcp?.startupInfo ?? null;
			this.configOptions = made.configOptions ?? [];
			this.modes = made.modes ?? null;
			await this.#chooseAgain(agent, chosen);
			this.#setState('idle');
		} catch (error) {
			this.error = this.#why(error);
			this.close();
			this.#setState('failed');
			throw Object.assign(new Error(t('{name} 没能启动：{error}', { name: this.agent.name, error: this.error })), { statusCode: 502 });
		}
	}

	/**
	 * Its options as they were chosen (`chosen`, before its agent was stopped and started again): an agent started again
	 * has its own defaults, its session resumed or not (Codex its config.toml's model, which a ChatGPT account may not
	 * take: woken after ten minutes idle, it failed till another model was chosen). Those it still has, with a value it
	 * still offers; one it refuses left as it is.
	 */
	async #chooseAgain(agent, chosen) {
		for (const was of chosen) {
			const now = this.configOptions.find((option) => option.id === was.id);
			if (!now || now.currentValue === was.currentValue) continue;
			if (now.type === 'select' && !modelChoices(now).some((choice) => choice.value === was.currentValue)) continue;
			try {
				const done = await agent.request('session/set_config_option', { sessionId: this.#acpId, configId: was.id, value: was.currentValue });
				this.configOptions = done.configOptions ?? this.configOptions;
			} catch {
				// Not taken: its own stays.
			}
		}
		const mode = this.configOptions.find((option) => option.category === 'mode');
		if (mode && this.modes) this.modes = { ...this.modes, currentModeId: mode.currentValue };
	}

	/**
	 * Its agent's session of before, loaded again (resumed, as Codex can, or loaded, what was said told again and left
	 * out); null when there was none or it is not there any more.
	 */
	async #loadAgain(agent, capabilities) {
		if (!this.#acpId) return null;
		const asked = { sessionId: this.#acpId, cwd: this.cwd, mcpServers: [] };
		try {
			if (capabilities.sessionCapabilities?.resume) return { sessionId: this.#acpId, ...(await agent.request('session/resume', asked)) };
			if (!capabilities.loadSession) return null;
			this.#replaying = true;
			return { sessionId: this.#acpId, ...(await agent.request('session/load', asked)) };
		} catch {
			return null;
		} finally {
			this.#replaying = false;
		}
	}

	/** A model of the service `provider` (pi's `provider/model`), if the one chosen is another's. */
	async useService(provider) {
		const option = this.configOptions.find((entry) => entry.category === 'model' && entry.type === 'select');
		if (!option || String(option.currentValue).startsWith(`${provider}/`)) return;
		const first = modelChoices(option).find((choice) => choice.value.startsWith(`${provider}/`));
		if (first) await this.configure(option.id, first.value).catch(() => {});
	}

	/**
	 * Tells the agent `text`, with what the host adds of where the author is (`context`: the article open, the lines
	 * selected in it, the articles named with @, each by its file; said as its `tell` says); resolves when it has begun,
	 * the turn going on by itself. The conversation shows what the author said, and the context as what it names.
	 * @param {string} text
	 * @param {import('./telling.mjs').PromptContext} [context]
	 * @param {{ pictures?: string[], files?: string[], quotes?: string[], pastes?: string[] }} [with_] pictures sent with it
	 *   (keepPicture's paths), files given with it (keepFile's), what was quoted of the conversation (Markdown), put
	 *   before it, and what was pasted at length, after it
	 */
	prompt(text, context = {}, { pictures = [], files = [], quotes = [], pastes = [] } = {}) {
		if (this.state !== 'idle') throw Object.assign(new Error(this.state === 'running' ? t('它还在做上一件事：等它做完，或者先停下') : t('这个对话已经结束了')), { statusCode: 409 });
		if (typeof text !== 'string' || (!text.trim() && !pastes.some((paste) => typeof paste === 'string' && paste.trim()))) throw Object.assign(new Error(t('要说点什么')), { statusCode: 400 });
		const named = {
			article: context.article?.title ?? null,
			selection: context.selection ? lineRange(context.selection) : null,
			mentions: (context.mentions ?? []).map((mention) => mention.title),
			// Which articles they are, for the panel to open them.
			articleSlug: context.article?.slug ?? null,
			mentionSlugs: (context.mentions ?? []).map((mention) => mention.slug ?? ''),
			...(context.widgets?.length ? { widgets: context.widgets.map((widget) => widget.title) } : {}),
		};
		let shown = this.#picturesOf(pictures);
		// The agent runs on this machine and reads files: what it is given is a file it is told of, a picture too when it
		// takes none (it can still work on it, with a program).
		const attached = this.#filesOf(files);
		if (shown.length && this.#seesPictures === false) {
			attached.push(...shown.map((picture) => picture.path));
			shown = [];
		}
		const quoted = quotes.filter((quote) => typeof quote === 'string' && quote.trim()).map((quote) => quote.trim());
		const pasted = pastes.filter((paste) => typeof paste === 'string' && paste.trim());
		const said = saidWhole({ text, quotes: quoted, pastes: pasted });
		// A slash command (/compact) as it is: what the Studio adds after it would be taken for its arguments.
		const command = /^\/\S/u.test(text) && !quoted.length && !pasted.length;
		// Running before what was said is added: a turn is put on the page once it is over, not as it begins.
		this.#setState('running');
		// Gone on with by an agent that does not remember it (another AI, or its own session not loaded again): its gist,
		// from what was said before this (handoff.mjs).
		const handoff = this.#forgot && !command ? handoffOf(this.items, this.page ? relative(this.cwd, this.page) : '') : '';
		const asked = { kind: 'user', id: randomUUID(), text, context: command ? { article: null, selection: null, mentions: [] } : named, ...(quoted.length ? { quotes: quoted } : {}), ...(pasted.length ? { pastes: pasted } : {}), ...(shown.length ? { pictures: shown.map((picture) => picture.path) } : {}), ...(attached.length ? { files: attached } : {}) };
		this.#add(asked);
		const where = command ? {} : { ...context, ...(attached.length ? { files: attached } : {}), ...(handoff ? { handoff } : this.#forgot && this.page ? { history: relative(this.cwd, this.page) } : {}), ...(this.goal ? { goal: this.goal } : {}) };
		if (!command) this.#forgot = false;
		const images = shown.map(({ data, mimeType }) => ({ type: 'image', data, mimeType }));
		// pi in this process takes where the author is (the article open) into its system prompt for this run; what goes
		// with what is said (the lines selected, the articles named, the files given) goes with it, as for the others:
		// its system prompt is changed only where it differs, so the same lines selected again would be told it once.
		// What the host does first and tells with it (the page a link said alone is to, read): the program's, not left
		// to the agent, which may not do it and say what it thinks the page says (telling.mjs `before`).
		const before = command ? null : (this.tell.before?.(text) ?? null);
		this.#follow(
			this.#kept(
				asked,
				(found) => {
					const told = { ...where, ...found };
					// The memory told once to an agent that keeps its session (told again when it changes).
					if (told.memory && !this.#here) {
						if (told.memory.key && told.memory.key === this.#memoryTold) delete told.memory;
						else this.#memoryTold = told.memory.key ?? null;
					}
					// How to cite the notes, likewise told once to an agent that keeps its session.
					if (told.cite && !this.#here) {
						if (this.#citeTold) delete told.cite;
						else this.#citeTold = true;
					}
					return this.#here
						? this.#connection.agent.request('session/prompt', { sessionId: this.#acpId, prompt: [{ type: 'text', text: withContext(said, told, 'message', this.tell) }, ...images], _meta: { studioContext: this.tell.context(told, 'standing') } })
						: this.#connection.agent.request('session/prompt', { sessionId: this.#acpId, prompt: [{ type: 'text', text: withContext(said, told, 'all', this.tell) }, ...images] });
				},
				before,
			),
		);
	}

	/**
	 * The host's step before the agent is told (`before`), shown as a step of the turn while it goes, done or failed:
	 * what it found, for the agent to be told with what was said. Stopped meanwhile: nothing.
	 * @param {NonNullable<ReturnType<NonNullable<import('./telling.mjs').Tell['before']>>>} step
	 */
	async #before(step) {
		const item = { kind: 'tool', id: randomUUID(), title: step.title, toolKind: step.kind ?? 'fetch', status: 'in_progress', content: [], locations: [], rawInput: step.input ?? null, output: '', exitCode: null, startedAt: Date.now() };
		this.#add(item);
		let done;
		try {
			done = await step.run();
		} catch (error) {
			done = { failed: true, output: this.#why(error), context: {} };
		}
		if (this.#stoppedEarly) return {};
		this.#put({ ...item, status: done.failed ? 'failed' : 'completed', output: done.output ?? '', endedAt: Date.now() }, true);
		return done.context ?? {};
	}

	/**
	 * A turn begun once the notes are kept as they are (its user item, if any, keeps the snapshot: it can be gone
	 * back to), and the host's step before it done (`before`): `send` tells the agent, with what that step found. Stopped
	 * meanwhile, the agent is not told.
	 */
	async #kept(asked, send, before = null) {
		this.#stoppedEarly = false;
		let told = () => {};
		this.#told = new Promise((resolve) => {
			told = resolve;
		});
		try {
			this.#turnFrom = this.checkpoints ? await this.checkpoints.take().catch(() => null) : null;
			if (this.#turnFrom && asked && this.#byId.has(asked.id)) this.#put({ ...this.#byId.get(asked.id), checkpoint: this.#turnFrom }, true);
			if (this.#stoppedEarly) return { stopReason: 'cancelled' };
			// What the host tells with it (the memory), asked of it once the notes are kept: never in the way of the turn.
			const host = await Promise.resolve(this.beforeTurn?.()).catch(() => null);
			if (this.#stoppedEarly) return { stopReason: 'cancelled' };
			const found = before ? await this.#before(before) : {};
			if (this.#stoppedEarly) return { stopReason: 'cancelled' };
			return send({ ...(host && typeof host === 'object' ? host : {}), ...found });
		} finally {
			told();
		}
	}

	/**
	 * The files the turn just over changed, if any: listed at its end (a `changes` item), there even when something
	 * was said meanwhile (its turn over, the author need not wait for this).
	 */
	#changed() {
		const from = this.#turnFrom;
		this.#turnFrom = null;
		const after = this.items.at(-1)?.id ?? null;
		if (!from || !this.checkpoints) return;
		this.#listing = (async () => {
			try {
				const to = await this.checkpoints.take();
				const files = await this.checkpoints.changes(from, to);
				if (files.length) this.#addAfter(after, { kind: 'changes', id: randomUUID(), from, to, files, undone: [] });
			} catch {
				// Not listed.
			}
		})();
	}

	/** Once what the last turn changed is listed (if it changed anything). */
	changesListed() {
		return this.#listing;
	}

	/**
	 * The last turn, gone wrong or stopped, gone on with where it was (重试, 继续): what said so taken away (the error, the
	 * notices of tries, the stop), the agent asked to finish it, nothing said again. pi in this process leaves its broken
	 * answer out and is told so in a message of its own (`_studio/again`); another agent is told so in words.
	 */
	again() {
		if (this.state !== 'idle') throw Object.assign(new Error(this.state === 'running' ? t('它还在做：等它做完，或者先停下') : t('这个对话已经结束了')), { statusCode: 409 });
		const asked = this.items.findLastIndex((item) => item.kind === 'user' && !item.steer);
		if (asked < 0) throw Object.assign(new Error(t('还没有说过什么')), { statusCode: 400 });
		// What said it went wrong after it (what it changed meanwhile stays listed).
		const gone = [];
		for (let at = this.items.length - 1; at > asked; at -= 1) {
			if (GONE_WRONG.has(this.items[at].kind)) gone.unshift(this.items[at]);
			else if (!AFTER_TURN.has(this.items[at].kind)) break;
		}
		this.#drop(gone);
		this.#setState('running');
		// Gone on with by an agent that does not remember it (another AI chosen to try it again): what was asked told it
		// again, with the gist of what came before (handoff.mjs), as a first thing said to it is.
		if (this.#forgot) {
			const last = this.items[asked];
			const handoff = handoffOf(this.items.slice(0, asked), this.page ? relative(this.cwd, this.page) : '');
			const text = withContext(saidWhole({ text: last.text, quotes: last.quotes ?? [], pastes: last.pastes ?? [] }), { ...(handoff ? { handoff } : {}), ...(this.goal ? { goal: this.goal } : {}) }, 'all', this.tell);
			this.#forgot = false;
			return this.#follow(this.#kept(null, () => this.#connection.agent.request('session/prompt', { sessionId: this.#acpId, prompt: [{ type: 'text', text }] })));
		}
		this.#follow(
			this.#kept(null, () =>
				this.#here
					? this.#connection.agent.request('_studio/again', { sessionId: this.#acpId })
					: this.#connection.agent.request('session/prompt', { sessionId: this.#acpId, prompt: [{ type: 'text', text: AGAIN }] }),
			),
		);
	}

	/**
	 * Gone back to before what the author said in `item` (回退): it and all after it taken out; `files`, what the turns
	 * since changed put back as it was (turn-checkpoints.mjs). The agent forgets them too: pi in this process goes back
	 * along its session's tree; another agent (or pi, when that cannot be) begins a session anew when next spoken to,
	 * told the gist of what is left (as when its session cannot be loaded). Resolves with what was said there.
	 */
	async rewind(item, { files = false } = {}) {
		if (this.state === 'running' || this.state === 'starting') throw Object.assign(new Error(t('它还在做事：等它做完，或者先停下')), { statusCode: 409 });
		const at = this.items.findIndex((entry) => entry.id === item && entry.kind === 'user' && !entry.steer);
		if (at < 0) throw Object.assign(new Error(t('没有这句话')), { statusCode: 404 });
		const said = this.items[at];
		const since = this.items.slice(at);
		let put = { restored: [], failed: [] };
		if (files && this.checkpoints) {
			const changes = since.filter((entry) => entry.kind === 'changes');
			const paths = [...new Set(changes.flatMap((entry) => entry.files.map((file) => file.path)))];
			const from = said.checkpoint ?? changes[0]?.from;
			if (paths.length && from) put = await this.checkpoints.restore(from, paths);
		}
		const keep = this.items.slice(0, at).filter((entry) => entry.kind === 'user').length;
		this.#drop(since);
		let wentBack = false;
		if (this.state === 'idle' && this.#here) {
			const done = await this.#connection.agent.request('_studio/rewind', { sessionId: this.#acpId, keep, text: said.text }).catch(() => null);
			wentBack = done?.done === true;
		}
		if (!wentBack) {
			this.sleep();
			this.#acpId = null;
			this.#forgot = false;
		}
		this.#tell({ type: 'session', session: this.summary() });
		return { text: said.text, quotes: said.quotes ?? [], restored: put.restored, failed: put.failed };
	}

	/**
	 * What a turn changed put back (`paths`, or all of it), as it was before it (its `changes` item): those changed
	 * again since are named first, not put back, unless `force`.
	 */
	async undo(item, paths = null, { force = false } = {}) {
		const changes = this.#byId.get(item);
		if (changes?.kind !== 'changes' || !this.checkpoints) throw Object.assign(new Error(t('没有这些改动')), { statusCode: 404 });
		if (this.state === 'running' || this.state === 'starting') throw Object.assign(new Error(t('它还在做事：等它做完，或者先停下')), { statusCode: 409 });
		const undone = new Set(changes.undone ?? []);
		const listed = new Set(changes.files.map((file) => file.path));
		const wanted = (Array.isArray(paths) ? paths : [...listed]).filter((path) => listed.has(path) && !undone.has(path));
		if (!force) {
			const since = await this.checkpoints.changedSince(changes.to, wanted);
			if (since.length) return { changedSince: since, restored: [], failed: [] };
		}
		const put = await this.checkpoints.restore(changes.from, wanted);
		this.#put({ ...this.#byId.get(item), undone: [...undone, ...put.restored] }, true);
		return { changedSince: [], restored: put.restored, failed: put.failed };
	}

	/** A file a turn changed, before and after it (text; null where it was not, or is not text). */
	async changeOf(item, path) {
		const changes = this.#byId.get(item);
		if (changes?.kind !== 'changes' || !this.checkpoints || !changes.files.some((file) => file.path === path)) throw Object.assign(new Error(t('没有这些改动')), { statusCode: 404 });
		return this.checkpoints.texts(changes.from, changes.to, path);
	}

	/**
	 * An item of the host's own (a suggestion after a turn: not the agent's, never told it), put after the item `after`
	 * (or at the end); put again with its id, in its place; taken out (`removeItem`). Followers told, and it is kept.
	 */
	addItem(item, after = null) {
		this.#addAfter(after, item);
	}

	putItem(item) {
		if (!this.#byId.has(item.id)) throw Object.assign(new Error(t('没有这一条')), { statusCode: 404 });
		this.#put(item, true);
	}

	removeItem(id) {
		const item = this.#byId.get(id);
		if (item) this.#drop([item]);
	}

	/** The item with this id (none: undefined). */
	item(id) {
		return this.#byId.get(id);
	}

	/** A 问问 asked beside it, kept with it as it now is (asked again: in its place); followers told. */
	keepAside(aside) {
		const at = this.asides.findIndex((entry) => entry.id === aside.id);
		this.asides = at >= 0 ? this.asides.map((entry, index) => (index === at ? aside : entry)) : [...this.asides, aside];
		this.#tell({ type: 'aside', aside });
	}

	/** Items taken out of the conversation (what said a turn went wrong, gone on with now); its page still had them up to before. */
	#drop(gone) {
		if (!gone.length) return;
		const ids = new Set(gone.map((item) => item.id));
		if (this.pageThrough && ids.has(this.pageThrough)) {
			const at = this.items.findIndex((item) => item.id === this.pageThrough);
			const kept = this.items.slice(0, at).findLast((item) => !ids.has(item.id));
			this.pageThrough = kept?.id ?? null;
		}
		this.items = this.items.filter((item) => !ids.has(item.id));
		for (const id of ids) this.#byId.delete(id);
		// What was asked beside the answers taken out goes with them.
		this.asides = this.asides.filter((aside) => !ids.has(aside.item));
		this.#tell({ type: 'gone', ids: [...ids] });
	}

	/** The host told a turn is over (`turnOver`), however it ended. */
	#over() {
		try {
			this.turnOver?.();
		} catch {
			// The host's: the conversation goes on.
		}
	}

	/** A turn begun (`turn`, the agent's answer to it): over, said as it ended. */
	#follow(turn) {
		const turnNumber = ++this.#turns;
		void turn.then(
			(done) => {
				// Stopped by force meanwhile (#forceStop): over already.
				if (this.#turns !== turnNumber) return;
				this.#settle();
				this.#turnUsed(done);
				const turn = this.items.slice(this.items.findLastIndex((item) => item.kind === 'user') + 1);
				if (done.stopReason !== 'end_turn') this.#add({ kind: 'stop', id: randomUUID(), reason: done.stopReason });
				// A turn over with nothing said or done: its service refused it (pi-acp says no more than that).
				else if (!turn.length) this.#add({ kind: 'error', id: randomUUID(), message: t('{name} 没有回答：可能是 API key 不对、模型用不了，或者连不上网络', { name: this.agent.name }) });
				// Over after thinking or running tools, nothing said: some models end so (all their output thinking).
				else if (!turn.some((item) => item.kind === 'message' && item.text.trim())) {
					this.#add({ kind: 'notice', id: randomUUID(), severity: 'warning', title: t('{name} 停下了，但没有说结论', { name: this.agent.name }), description: t('模型有时想完或做完就结束了这一轮。'), resume: true });
				}
				this.#changed();
				this.#over();
				if (this.state === 'running') this.#setState('idle');
				// Told once it is over: what it does after (a suggestion put after the turn) comes after it.
				if (done.stopReason === 'end_turn' && turn.length) {
					try {
						this.afterTurn?.(this.items.slice(this.items.findLastIndex((item) => item.kind === 'user' && !item.steer)));
					} catch {
						// The host's: the conversation goes on.
					}
				}
			},
			(error) => {
				if (this.#turns !== turnNumber || this.state === 'closed' || this.state === 'failed') return;
				this.#settle();
				const message = this.#why(error);
				// Refused by its service for what is in the conversation: said so, and gone back from (Items.tsx).
				this.#add({ kind: 'error', id: randomUUID(), message, ...(refusedByService(message) ? { refused: true } : {}) });
				this.#changed();
				this.#over();
				this.#setState('idle');
			},
		);
	}

	/** The pictures kept for it (keepPicture), read to be sent: those not of its folder left out. */
	#picturesOf(paths) {
		const folder = this.page ? join(dirname(this.page), 'ai', 'pictures') : null;
		if (!folder || !Array.isArray(paths)) return [];
		return paths
			.filter((path) => typeof path === 'string' && dirname(path) === folder)
			.map((path) => ({ path, data: readFileSync(path).toString('base64'), mimeType: PICTURE_TYPES[path.split('.').pop()] ?? 'image/png' }));
	}

	/** The files kept for it (keepFile), as they are given: those not of its folder left out. */
	#filesOf(paths) {
		const folder = this.page ? join(dirname(this.page), 'ai', 'files') : null;
		if (!folder || !Array.isArray(paths)) return [];
		return paths.filter((path) => typeof path === 'string' && dirname(dirname(path)) === folder);
	}

	/**
	 * A file the author gives with what they say (a PDF, a table, an output), kept in its folder (ai/files/<id>/, its own
	 * name kept, for the agent to know it by): its path, to send it by.
	 */
	keepFile(name, bytes) {
		const plain = basename(String(name ?? '')).replace(/[\u0000-\u001f/\\:]/gu, '_').trim();
		if (!plain || plain === '.' || plain === '..') throw Object.assign(new Error(t('要给出文件名')), { statusCode: 400 });
		if (!this.page) throw Object.assign(new Error(t('这个对话没有地方放文件')), { statusCode: 409 });
		const path = join(dirname(this.page), 'ai', 'files', randomUUID().slice(0, 8), plain);
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, bytes);
		return path;
	}

	/** A picture the author gives with what they say, kept in its folder (ai/pictures/): its path, to send it by. */
	keepPicture(bytes, mimeType) {
		const extension = Object.entries(PICTURE_TYPES).find(([, type]) => type === mimeType)?.[0];
		if (!extension) throw Object.assign(new Error(t('只收图片（png、jpg、gif、webp）')), { statusCode: 415 });
		if (!this.page) throw Object.assign(new Error(t('这个对话没有地方放图片')), { statusCode: 409 });
		const path = join(dirname(this.page), 'ai', 'pictures', `${randomUUID()}.${extension}`);
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, bytes);
		return path;
	}

	/**
	 * Words of the author's while it works (`canSteer`): shown as said, taken by it as soon as it can (pi once its step
	 * is done; Claude Code and Codex over ACP's steering extension), the turn going on.
	 */
	steer(text) {
		if (this.state !== 'running' || !(this.#here || this.#steering)) throw Object.assign(new Error(t('现在不能插话：等它做完，或者先停下')), { statusCode: 409 });
		if (typeof text !== 'string' || !text.trim()) throw Object.assign(new Error(t('要说点什么')), { statusCode: 400 });
		this.#add({ kind: 'user', id: randomUUID(), text, context: { article: null, selection: null, mentions: [] }, steer: true });
		const missed = (error) => this.#add({ kind: 'error', id: randomUUID(), message: t('插话没送到：{error}', { error: this.#why(error) }) });
		// Said before the turn was told it (the notes still being kept): after it, not to an agent with nothing going.
		void this.#told.then(() => {
			if (this.#here) return void this.#connection.agent.request('_studio/steer', { sessionId: this.#acpId, text }).catch(missed);
			// Its turn over meanwhile: said to be sent again (as something said, not words in between).
			void this.#connection.agent
				.request('_session/steering', { sessionId: this.#acpId, prompt: [{ type: 'text', text }], _meta: { steering: { idleBehavior: 'promptRequired' } } })
				.then((done) => {
					if (done?.outcome === 'promptRequired') missed(new Error(t('它刚好做完了这一轮：再发一次')));
					else if (done?.outcome === 'failed') missed(new Error(done.reason ?? t('它没收下')));
				}, missed);
		});
	}

	/**
	 * A question it asks (ACP's form elicitation: Claude Code's AskUserQuestion), shown as a form in the conversation;
	 * resolves with the answer (accept with what was chosen, decline: skipped) or cancel when stopped. One that asks
	 * to open an address is declined.
	 */
	#askForm(params, signal) {
		if (params.mode === 'url' || !params.requestedSchema) return Promise.resolve({ action: 'decline' });
		const id = randomUUID();
		const item = { kind: 'question', id, toolCallId: params.toolCallId ?? null, message: params.message ?? '', schema: params.requestedSchema, answer: null };
		const answered = new Promise((resolve) => {
			const answer = (response) => {
				if (!this.#asked.has(id)) return;
				this.#asked.delete(id);
				const given = response?.action === 'accept' ? { action: 'accept', content: response.content ?? {} } : response?.action === 'decline' ? { action: 'decline' } : { action: 'cancel' };
				this.#put({ ...item, answer: given }, true);
				resolve(given);
			};
			this.#asked.set(id, answer);
			signal?.addEventListener('abort', () => answer(null), { once: true });
		});
		this.#add(item);
		return answered;
	}

	/** The author's answer to a question it asked (`#askForm`). */
	reply(question, response) {
		const answer = this.#asked.get(question);
		if (!answer || this.#byId.get(question)?.kind !== 'question') throw Object.assign(new Error(t('这个问题已经回答过了')), { statusCode: 409 });
		answer(response && typeof response === 'object' ? response : null);
	}

	/**
	 * Stops what it is doing: what it asked leave for is refused. One that does not stop (an adapter stuck, a service
	 * not answering) is stopped by force a while later (#forceStop).
	 */
	cancel() {
		if (this.state !== 'running') return;
		this.#stoppedEarly = true;
		for (const answer of this.#asked.values()) answer(null);
		void this.#connection.agent.notify('session/cancel', { sessionId: this.#acpId }).catch(() => {});
		const turn = this.#turns;
		const timer = setTimeout(() => {
			if (this.state === 'running' && this.#turns === turn) this.#forceStop();
		}, this.stopWait);
		timer.unref?.();
	}

	/** Its agent let go, still working: what was going cut off, said so; woken again when spoken to, as one asleep. */
	#forceStop() {
		this.#turns += 1;
		this.#settle();
		this.#add({ kind: 'notice', id: randomUUID(), severity: 'warning', title: t('{name} 停不下来，已经强制停下', { name: this.agent.name }), description: t('再说话时会重新接上这个对话。') });
		this.#setState('idle');
		this.sleep('SIGKILL');
		this.#changed();
		this.#over();
	}

	/** What was going when its turn ended: cut off (status `interrupted`), not left turning. */
	#settle() {
		for (const item of [...this.items]) {
			const cut = cutOff(item);
			if (cut) this.#put(cut, true);
		}
	}

	/** The author's answer to leave asked (`optionId`), or no (`null`). */
	answer(permission, optionId) {
		const answer = this.#asked.get(permission);
		if (!answer) throw Object.assign(new Error(t('这个请求已经回答过了')), { statusCode: 409 });
		answer(optionId);
	}

	/** One of its options (model, mode, effort…) set to `value`. */
	async configure(configId, value) {
		if (this.state !== 'idle' && this.state !== 'running') throw Object.assign(new Error(t('这个对话已经结束了')), { statusCode: 409 });
		const done = await this.#connection.agent.request('session/set_config_option', { sessionId: this.#acpId, configId, value });
		this.configOptions = done.configOptions ?? this.configOptions;
		const mode = this.configOptions.find((option) => option.category === 'mode');
		if (mode && this.modes) this.modes = { ...this.modes, currentModeId: mode.currentValue };
		this.#tell({ type: 'session', session: this.summary() });
		return this.summary();
	}

	/**
	 * Resolves once it is no longer starting (its agent started, or failed to): what is said to it meanwhile (just after
	 * another AI or model was chosen, its agent being started for it) waits for that, not refused.
	 */
	ready() {
		if (this.state !== 'starting') return Promise.resolve(this);
		return new Promise((resolve) => {
			const stop = this.subscribe(() => {
				if (this.state === 'starting') return;
				queueMicrotask(() => stop());
				resolve(this);
			});
		});
	}

	/** When something last happened in it (said, done, changed): the latest are left running (AgentSessions #tidy). */
	activeAt = Date.now();

	/**
	 * Its agent stopped for now, idle (an adapter takes memory): kept as it is (state `saved`), woken when spoken to
	 * (AgentSessions.wake), its session loaded again.
	 */
	sleep(signal = 'SIGTERM') {
		if (this.state !== 'idle') return;
		const child = this.#child;
		// Its end not taken for a failure.
		this.#child = null;
		this.#connection?.close();
		this.#letHereGo();
		this.#forget();
		if (child?.pid && child.exitCode === null) {
			try {
				process.kill(-child.pid, signal);
			} catch {
				// Over already.
			}
		}
		this.#setState('saved');
	}

	/** pi in this process (servedHere, by `inProcess`), its sessions let go. */
	#letHereGo() {
		const stop = this.#here;
		this.#here = null;
		stop?.();
	}

	/** Told when it is closed (unlisted ones are let go then). */
	onClose = () => {};

	close() {
		this.onClose();
		for (const answer of this.#asked.values()) answer(null);
		this.#connection?.close();
		this.#letHereGo();
		if (this.#child?.pid && this.#child.exitCode === null) {
			try {
				process.kill(-this.#child.pid, 'SIGTERM');
			} catch {
				// Over already.
			}
		}
		if (this.state !== 'failed') this.#setState('closed');
	}

	#ended(error) {
		this.#forget();
		for (const answer of this.#asked.values()) answer(null);
		if (this.state === 'closed' || this.state === 'failed') return;
		this.#settle();
		this.error = this.#why(error ?? new Error(t('它结束了')));
		this.#add({ kind: 'error', id: randomUUID(), message: t('{name} 停了：{error}', { name: this.agent.name, error: this.error }) });
		this.#setState('failed');
	}

	/** Why it failed: the error, with the last line the adapter wrote that says something. */
	#why(error) {
		const said = this.#stderr.split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('[session/')).at(-1);
		const message = error instanceof Error ? error.message : String(error);
		return said && !message.includes(said) ? `${message}（${said.slice(0, 300)}）` : message;
	}

	#update(update) {
		// What was said before, as a session is loaded: kept already.
		if (this.#replaying && !['config_option_update', 'current_mode_update', 'available_commands_update'].includes(update.sessionUpdate)) return;
		switch (update.sessionUpdate) {
			case 'agent_message_chunk':
				// A picture it sends (some agents attach one): kept, and in its words as Markdown, shown there.
				if (update.content?.type === 'image') return this.#picture(update);
				return this.#words('message', update);
			case 'agent_thought_chunk':
				return this.#words('thought', update);
			case 'tool_call':
			case 'tool_call_update':
				return this.#tool(update);
			case 'plan':
				return this.#put({ kind: 'plan', id: 'plan', entries: update.entries ?? [] }, true);
			case 'notice':
				return this.#add({ kind: 'notice', id: randomUUID(), severity: update.severity, title: update.title, description: update.description ?? '', ...(update._meta?.studio?.passing ? { passing: true } : {}) });
			// Its context compacted (what was said before made a summary): a line, the summary under it.
			case 'compaction_update': {
				const id = `compaction-${update.compactionId}`;
				const before = this.#byId.get(id);
				return this.#put({ kind: 'compaction', id, status: update.status ?? 'in_progress', error: update.error ?? '', summary: before?.summary ?? '' }, Boolean(before));
			}
			case 'compaction_summary_chunk': {
				const id = `compaction-${update.compactionId}`;
				const before = this.#byId.get(id) ?? { kind: 'compaction', id, status: 'in_progress', error: '', summary: '' };
				return this.#put({ ...before, summary: before.summary + (update.content?.text ?? '') }, this.#byId.has(id));
			}
			case 'session_info_update':
				if (typeof update.title === 'string' && !this.named && !this.aiTitled) this.title = titleFrom(withoutContext(update.title, this.items.find((item) => item.kind === 'user')?.text ?? '', this.tell));
				break;
			case 'config_option_update':
				this.configOptions = update.configOptions ?? this.configOptions;
				break;
			case 'current_mode_update':
				if (this.modes) this.modes = { ...this.modes, currentModeId: update.currentModeId };
				break;
			case 'available_commands_update':
				this.commands = (update.availableCommands ?? []).map(({ name, description, input }) => ({ name, description, hint: input?.hint ?? '' }));
				break;
			case 'usage_update':
				this.usage = { used: update.used, size: update.size, cost: update.cost ?? this.usage?.cost ?? null };
				this.#costGrew(update);
				break;
			default:
				return;
		}
		this.#tell({ type: 'session', session: this.summary() });
	}

	/**
	 * What a turn used, as its agent says it with its answer (ACP's `usage`; pi's in this process also its cost and model,
	 * in `_meta.studio`), noted; an agent that says nothing has nothing noted.
	 */
	#turnUsed(done) {
		const usage = done?.usage;
		const said = done?._meta?.studio ?? {};
		if (!usage || typeof usage !== 'object') return;
		const count = (value) => (Number.isFinite(value) && value >= 0 ? value : 0);
		this.#noteUsage({
			...(typeof said.model === 'string' ? { model: said.model } : this.#modelSaid ? { model: this.#modelSaid } : {}),
			input: count(usage.inputTokens),
			output: count(usage.outputTokens),
			cacheRead: count(usage.cachedReadTokens),
			cacheWrite: count(usage.cachedWriteTokens),
			...(Number.isFinite(said.cost?.amount) ? { cost: said.cost.amount, currency: said.cost.currency || 'USD' } : {}),
			turn: true,
		});
	}

	/**
	 * What the conversation has cost so far, as its agent says it (Claude Code: the whole of it, each turn): what it grew
	 * by noted. Less than before is an agent started again, counting from nothing.
	 */
	#costGrew(update) {
		const cost = update.cost;
		if (!cost || !Number.isFinite(cost.amount)) return;
		const before = this.#costSaid;
		this.#costSaid = cost;
		const grown = before && before.currency === cost.currency && cost.amount >= before.amount ? cost.amount - before.amount : cost.amount;
		const model = update._meta?.['_claude/model'];
		if (typeof model === 'string' && model) this.#modelSaid = model;
		if (grown > 0) this.#noteUsage({ ...(typeof model === 'string' ? { model } : {}), cost: grown, currency: cost.currency || 'USD' });
	}

	#noteUsage(entry) {
		if (!this.usageLog) return;
		try {
			this.usageLog.record({ conversation: this.id, agent: this.agent.id, agentName: this.agent.name, ...entry, model: entry.model || this.#modelName() });
		} catch {
			// Not noted: the conversation goes on.
		}
	}

	/** The model chosen, as the panel names it ('' when it has no choice of models). */
	#modelName() {
		const option = this.#shownOptions().find((entry) => entry.category === 'model' && entry.type === 'select');
		if (!option) return '';
		return modelChoices(option).find((choice) => choice.value === option.currentValue)?.name ?? String(option.currentValue ?? '');
	}

	/** Its words or thinking: added to the last item if that is the same (the same message), else a new one. */
	#words(kind, update) {
		const text = update.content?.type === 'text' ? update.content.text : '';
		if (!text) return;
		if (kind === 'message' && this.#prelude && text === this.#prelude) {
			this.#prelude = null;
			return;
		}
		const last = this.items.at(-1);
		if (last?.kind === kind && (!update.messageId || last.messageId === update.messageId)) {
			last.text += text;
			this.#tell({ type: 'append', id: last.id, text });
			return;
		}
		this.#add({ kind, id: randomUUID(), messageId: update.messageId ?? null, text });
	}

	/**
	 * A picture the agent sent, kept in its conversation's folder (chats/<id>/ai/pictures/), or where it says it is (a
	 * file:// uri); its words take it as Markdown, which the panel shows. One of a conversation not kept is left out.
	 */
	#picture(update) {
		const { data, mimeType, uri } = update.content;
		let path = typeof uri === 'string' && uri.startsWith('file://') ? fileURLToPath(uri) : null;
		if (!path && typeof data === 'string' && this.page) {
			const extension = { 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg' }[mimeType] ?? 'png';
			path = join(dirname(this.page), 'ai', 'pictures', `${randomUUID()}.${extension}`);
			mkdirSync(dirname(path), { recursive: true });
			writeFileSync(path, Buffer.from(data, 'base64'));
		}
		if (path) this.#words('message', { ...update, content: { type: 'text', text: `\n\n![](${path})\n\n` } });
	}

	/** A tool call, made or changed: its fields as they now are; what a command prints added to its output. */
	#tool(update) {
		const known = this.#byId.get(update.toolCallId);
		const item = known ? { ...known } : { kind: 'tool', id: update.toolCallId, title: '', toolKind: 'other', status: 'pending', content: [], locations: [], rawInput: null, output: '', exitCode: null };
		for (const [field, key] of [['title', 'title'], ['toolKind', 'kind'], ['status', 'status'], ['content', 'content'], ['locations', 'locations'], ['rawInput', 'rawInput'], ['rawOutput', 'rawOutput']]) {
			if (update[key] !== undefined && update[key] !== null) item[field] = update[key];
		}
		// A change kept as the change, not the whole file twice (a long article's every edit was its text, before and after).
		if (Array.isArray(update.content)) item.content = item.content.map(trimmedDiff);
		// Codex streams what a command prints beside the update, the client having no terminal of its own.
		const printed = update._meta?.terminal_output_delta?.data;
		if (typeof printed === 'string') item.output += printed;
		const exit = update._meta?.terminal_exit;
		if (exit) item.exitCode = exit.exit_code ?? null;
		// Subagents it runs (pi-agent.mjs subagentsOf), each as it is now: shown apart, not folded in with the steps.
		const subagents = update._meta?.studio?.subagents;
		if (Array.isArray(subagents)) item.subagents = subagents;
		// When it began and ended: how long a command took, said beside it (as vibex says it, of the long ones only).
		item.startedAt ??= Date.now();
		if (['completed', 'failed', 'interrupted'].includes(item.status)) item.endedAt ??= Date.now();
		this.#put(item, Boolean(known));
	}

	/** Leave asked: an item the author answers in the page; refused if the turn is stopped or the page asks too late. */
	#askLeave(params, signal) {
		const id = randomUUID();
		const call = params.toolCall ?? {};
		if (call.toolCallId) this.#tool({ ...call, status: call.status ?? 'pending' });
		const item = { kind: 'permission', id, toolCallId: call.toolCallId ?? null, title: call.title ?? '', options: params.options ?? [], chosen: null };
		const answered = new Promise((resolve) => {
			const answer = (optionId) => {
				if (!this.#asked.has(id)) return;
				this.#asked.delete(id);
				const chosen = params.options?.find((option) => option.optionId === optionId);
				this.#put({ ...item, chosen: chosen ? chosen.optionId : 'cancelled' }, true);
				resolve(chosen ? { outcome: { outcome: 'selected', optionId: chosen.optionId } } : { outcome: { outcome: 'cancelled' } });
			};
			this.#asked.set(id, answer);
			signal?.addEventListener('abort', () => answer(null), { once: true });
		});
		// Shown once it can be answered: a follower may answer at once.
		this.#add(item);
		return answered;
	}

	#add(item) {
		this.items.push(item);
		this.#byId.set(item.id, item);
		this.#tell({ type: 'item', item });
	}

	/** `item` put just after the one with the id `after` (followers told where), or at the end. */
	#addAfter(after, item) {
		const at = after ? this.items.findIndex((entry) => entry.id === after) : -1;
		if (at < 0 || at === this.items.length - 1) return this.#add(item);
		this.items.splice(at + 1, 0, item);
		this.#byId.set(item.id, item);
		this.#tell({ type: 'item', item, after });
	}

	/** `item` in place of the one with its id (`known`), or added. */
	#put(item, known) {
		const at = known ? this.items.findIndex((entry) => entry.id === item.id) : -1;
		if (at < 0) return this.#add(item);
		this.items[at] = item;
		this.#byId.set(item.id, item);
		this.#tell({ type: 'item', item });
	}

	#setState(state) {
		this.state = state;
		this.#tell({ type: 'session', session: this.summary() });
	}

	#tell(event) {
		this.activeAt = Date.now();
		for (const listener of this.#listeners) {
			try {
				listener(event);
			} catch {
				// A page gone: its stream is closed by the route.
			}
		}
	}
}

/**
 * Whether an adapter is served in this process rather than started, when AgentSessions is given how (`inProcess`): the
 * project's pi-acp, named as the presets name it. One named by its path (another's, a test's stand-in) is started as it is.
 */
const servedHere = (argv) => argv.length === 1 && argv[0] === 'pi-acp';

/**
 * pi served in this process (the Studio's pi-agent.mjs `piInProcess`): given the environment it would have had as a
 * process, the ACP stream to speak to it over, and how to stop it.
 * @typedef {{ stream: ReturnType<typeof ndJsonStream>, stop: () => void }} PiServed
 * @typedef {(env: Record<string, string>) => PiServed | Promise<PiServed>} InProcess
 */

/**
 * Where what the agents say their turns used is noted (the Studio's ai-usage.mjs): a turn's tokens (`turn`), or what a
 * conversation's cost grew by; what an agent did not say is left out.
 * @typedef {{ record(entry: { conversation: string, agent: string, agentName?: string, model?: string, input?: number, output?: number, cacheRead?: number, cacheWrite?: number, cost?: number, currency?: string, turn?: boolean }): void }} UsageLog
 */

/** What a conversation made ready is for: the same agent, place, and service. */
const spareKey = (agent, cwd, env, models) => JSON.stringify([agent.id, agent.acp, cwd, env, models]);

/** Whether the author has said something in it (one never spoken to is not kept, nor listed once over). */
const spokenTo = (session) => session.items.some((item) => item.kind === 'user');

/** What has been said in a conversation, in short: its items (the last one's length grows as it is written) and asides. */
function saidKey(session) {
	const last = session.items.at(-1);
	return `${session.items.length}|${last?.id ?? ''}|${last ? JSON.stringify(last).length : 0}|${session.asides?.length ?? 0}`;
}

/** Who titled a conversation (a session, or its record), as the list says it: the author, the host's AI, or neither. */
const titledBy = (from) => (from.named ? { titledBy: 'you' } : from.aiTitled ? { titledBy: 'ai' } : {});

/** The goal kept with a conversation of chats/ (one kept wrong: none). */
function goalOf(record) {
	const goal = record?.goal;
	return goal && typeof goal.objective === 'string' && goal.objective.trim() && (goal.status === 'active' || goal.status === 'paused') ? { objective: goal.objective, status: goal.status, updated: String(goal.updated ?? '') } : null;
}

/** A select option's choices, its groups flattened. */
function modelChoices(option) {
	return (option.options ?? []).flatMap((entry) => (Array.isArray(entry.options) ? entry.options : [entry]));
}

/** The lines selected, as the conversation shows them (what the author said is about). */
const lineRange = ({ start, end }) => (start === end ? t('第 {start} 行', { start }) : t('第 {start}–{end} 行', { start, end }));

/** Lines kept around a change in a diff kept, and of the change itself at most (the panel shows the change). */
const DIFF_AROUND = 3;
const DIFF_LINES = 400;

/**
 * A file's change (ACP's diff: its text before and after) as kept: the lines changed and a few around them, not the
 * whole file twice; a change longer than DIFF_LINES, its start and how many more. Anything else as it is.
 */
export function trimmedDiff(content) {
	if (content?.type !== 'diff' || typeof content.newText !== 'string') return content;
	const old = typeof content.oldText === 'string' ? content.oldText.split('\n') : null;
	const next = content.newText.split('\n');
	const before = old ?? [];
	let head = 0;
	while (head < before.length && head < next.length && before[head] === next[head]) head += 1;
	let tail = 0;
	while (tail < before.length - head && tail < next.length - head && before[before.length - 1 - tail] === next[next.length - 1 - tail]) tail += 1;
	const from = Math.max(0, head - DIFF_AROUND);
	const part = (lines) => {
		const kept = lines.slice(from, Math.min(lines.length, lines.length - tail + DIFF_AROUND));
		return kept.length > DIFF_LINES + 2 * DIFF_AROUND ? [...kept.slice(0, DIFF_LINES), t('…（还有 {count} 行）', { count: kept.length - DIFF_LINES })] : kept;
	};
	const cutNew = part(next);
	if (from === 0 && cutNew.length === next.length && (!old || part(old).length === old.length)) return content;
	return { ...content, oldText: old ? part(old).join('\n') : content.oldText, newText: cutNew.join('\n'), ...(from ? { line: from + 1 } : {}) };
}

/** pi's notice that the model is tried again (pi-agent.mjs auto_retry_start), as it was worded. */
const TRIED_AGAIN = /^模型没回应，\d+ 秒后再试/u; // i18n-ignore: matches words kept in conversations

/**
 * An item still going when its turn is over (stopped, failed, the Studio gone): cut off (`interrupted`; a subagent
 * still going too), not left turning; null for one that is not.
 */
function cutOff(item) {
	if (item.kind === 'tool' && (item.status === 'pending' || item.status === 'in_progress')) {
		const subagents = item.subagents?.map((agent) => (agent.status === 'running' || agent.status === 'waiting' ? { ...agent, status: 'interrupted', doing: '' } : agent));
		return { ...item, status: 'interrupted', ...(subagents ? { subagents } : {}) };
	}
	if (item.kind === 'compaction' && item.status === 'in_progress') return { ...item, status: 'cancelled' };
	return null;
}

/** Where the first of `words` is in `text`: a line of it around them, its ends cut (…). */
export function passageOf(text, words) {
	const flat = String(text).replace(/\s+/gu, ' ').trim();
	const lower = flat.toLowerCase();
	const at = Math.max(0, Math.min(...words.map((word) => lower.indexOf(word)).filter((index) => index >= 0), flat.length));
	const from = Math.max(0, at - 30);
	const to = Math.min(flat.length, at + 90);
	return `${from > 0 ? '…' : ''}${flat.slice(from, to)}${to < flat.length ? '…' : ''}`;
}

/**
 * A conversation's title from what was first said: its first line of words, not of a formula (a passage quoted, a
 * formula selected and asked of: `\\begin{array}…` is no title); a formula's words when it is all there is
 * (`$\\mathcal{H}_{elec}$` → `H elec`). At most 40 characters.
 */
export function titleFrom(said) {
	const lines = String(said).split('\n').map((line) => line.replace(/^\s*(?:>\s*)+/u, '').trim()).filter(Boolean);
	const formulaic = (line) => /^(\$\$|\\\[|```)/u.test(line) || (line.match(/\\[a-zA-Z]+/gu)?.length ?? 0) >= 2 || /^[\s\\{}_^$&=+\-*/()[\]0-9a-zA-Z.,|]*$/u.test(line) && /[\\{}_^]/u.test(line);
	const plain = (line) =>
		line
			.replace(/\\(?:begin|end)\{[^}]*\}(?:\{[^}]*\})?/gu, ' ')
			.replace(/\\(?:mathrm|mathcal|mathbf|mathit|text|operatorname)\s*\{([^{}]*)\}/gu, '$1')
			.replace(/\\[a-zA-Z]+/gu, ' ')
			.replace(/[{}$^_&]|\\\\/gu, ' ')
			.replace(/\s+/gu, ' ')
			.trim();
	const words = lines.find((line) => !formulaic(line));
	// A formula's few letters (`\\mathcal{H}` → H) are no title: none then (the panel says 新对话).
	const readable = (text) => (text.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= 3;
	const title = words ? plain(words) : (lines.map(plain).find(readable) ?? '');
	return title.length > 40 ? `${title.slice(0, 40)}…` : title;
}

/**
 * A title some agents make of the first thing told (cut short, perhaps): what the author said of it, not what the
 * host added after it (its tell's `context`, telling.mjs).
 */
function withoutContext(title, said, tell = plainTell) {
	const at = said ? title.indexOf(said.trim()) : -1;
	if (at >= 0 && /^\s*</u.test(title.slice(at + said.trim().length))) return title.slice(0, at + said.trim().length).trim();
	return tell.untold(title).trim();
}
