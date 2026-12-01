import { execFile } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { delimiter } from 'node:path';

import { commandWords, loginShell } from '@blog/process/tasks.mjs';
import { AgentSession, ASLEEP, spokenTo } from './agent-session.mjs';
import { copyGeneratedFile } from './attachments.mjs';
import { leftRunning, listProcesses, shownCommand } from './background-work.mjs';
import { dueToGoOn } from './usage-limits.mjs';
import { passageOf, titleFrom } from './item-text.mjs';
import { plainTell } from './telling.mjs';
import { t } from '@blog/i18n/index.mjs';

export { AgentSession } from './agent-session.mjs';
export { passageOf, titleFrom, trimmedDiff } from './item-text.mjs';

/**
 * The AI panel's conversations, all of them (each an AgentSession, agent-session.mjs): begun, made ready before they
 * are asked for (`prepare`), found, listed, renamed, put in order, gone back in, forked, searched, removed; kept in
 * chats/ as they go (a store given: chat-store.mjs) and read back from there, woken when spoken to again; the adapters
 * of those not spoken in for a while stopped.
 */

/** Conversations kept in memory once over (closed, failed, or read back from chats/); the oldest go. */
const KEPT_OVER = 20;
/** How long after a change a conversation is written to chats/ (another change in that time, later). */
const SAVE_AFTER = 400;
/**
 * An adapter left running takes 100–300 MB (Codex's two processes): those of conversations not spoken in for this
 * long are stopped, and of the others no more than so many are kept; each is woken (its session loaded again, about
 * 1.5 s) when spoken to next.
 */
const IDLE_SLEEP = 10 * 60_000;
const AWAKE_MAX = 3;
const TIDY_EVERY = 60_000;
/**
 * One whose agent left work running in the background (a calculation it started: background-work.mjs) is not stopped
 * while it goes on, nor counted among the AWAKE_MAX, up to this long after anything last happened in it.
 */
const BACKGROUND_KEEP = 4 * 60 * 60_000;
/**
 * A turn cut off by RetainNote going away is gone on with once it is back (goOnAfterRestart), if it began no longer
 * ago than this, and no more than RESTARTS_MAX times in RESTARTS_WINDOW (one that brings the server down each time is
 * not gone on with forever). After t3code's RestartContinuation.ts (MIT; THIRD_PARTY_NOTICES.md).
 */
const RESTART_WITHIN = 24 * 60 * 60_000;
const RESTARTS_MAX = 3;
const RESTARTS_WINDOW = 5 * 60_000;
/** The longest a timer waits (setTimeout's); a reset further off is waited for in steps. */
const LONGEST_WAIT = 2 ** 31 - 1;

export class AgentSessions {
	/** @type {Map<string, AgentSession>} */
	#sessions = new Map();
	/** Those of the RetainNote's own (inline-ai.mjs): not the panel's conversations, ended with them. */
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
	/** How an agent is served in this process instead of started (pi, by the RetainNote's pi-agent.mjs); none: always started. */
	#inProcess = null;
	/** How what goes with what the author says is told (telling.mjs), the host's; given to each conversation. */
	tell = plainTell;
	/** The processes of this machine (background-work.mjs), asked to see what an agent left running. */
	#processes = listProcesses;
	/** Of those whose usage limit stopped them: the timer that goes on with each when it resets, and the stop it is of. */
	#limits = new Map();
	/** #tidy going on (it asks for the processes), and whether it is to be done again once it is over. */
	#tidyBusy = false;
	#tidyAgain = false;
	/**
	 * The host's: a conversation to speak to, its agent started again if it is asleep (panel-conversations.mjs
	 * `awake`), for what is gone on with on its own (after a restart, a usage limit reset). None: not gone on with.
	 * @type {((id: string) => Promise<AgentSession>) | null}
	 */
	awake = null;
	/** Where what the agents say their turns used is noted (the host's: 设置 › AI › 用量); none: not noted. */
	usageLog = null;

	/**
	 * The host's, told of each turn of a listed conversation once it is over (not of the editor's AI): the conversation
	 * and the turn's items, from what the author said on. None: no one told.
	 * @type {((session: AgentSession, turn: import('@blog/agent-protocol/conversation.ts').ConversationItem[]) => void) | null}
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
	/** @type {((session: AgentSession, desktop: boolean) => void) | null} The host's callback when a queued prompt begins. */
	queuedPromptStarted = null;
	/** @type {((session: AgentSession) => Promise<void> | void) | null} The host's persistence barrier before a queued prompt is delivered. */
	prepareQueuedPrompt = null;
	/**
	 * The host's, told each change of a listed conversation as its followers are (`item`, `append`, `session`…; not the
	 * first `all`): what it asks the author as it asks it (leave, a question), for one. None: no one.
	 * @type {((session: AgentSession, event: Exclude<import('@blog/agent-protocol/conversation.ts').ServerConversationEvent, { type: 'all' }>) => void) | null}
	 */
	changed = null;
	/**
	 * The host's: what more goes in the environment of a conversation's agent (and of the programs it runs), as it
	 * is started: which conversation it is, for one. None: nothing more.
	 * @type {((session: AgentSession) => Record<string, string>) | null}
	 */
	envOf = null;
	/** @type {((event: { traceId: string, agentId: string, stage: string, durationMs: number, outcome: string }) => void) | null} ACP startup timings; content and environment values are never included. */
	startupTiming = null;

	/**
	 * @param {{ binFolder: string, shell?: string, env?: NodeJS.ProcessEnv, store?: import('./chat-store.mjs').ChatStore | null, checkpoints?: import('./turn-checkpoints.mjs').TurnCheckpoints | null, inProcess?: import('./agent-session.mjs').InProcess | null, tell?: import('./telling.mjs').Tell, usage?: import('./agent-session.mjs').UsageLog | null, afterTurn?: ((session: AgentSession, turn: import('@blog/agent-protocol/conversation.ts').ConversationItem[]) => void) | null, beforeTurn?: ((session: AgentSession) => Promise<Record<string, unknown>> | Record<string, unknown>) | null, turnOver?: ((session: AgentSession) => void) | null, queuedPromptStarted?: ((session: AgentSession, desktop: boolean) => void) | null, prepareQueuedPrompt?: ((session: AgentSession) => Promise<void> | void) | null, changed?: ((session: AgentSession, event: Exclude<import('@blog/agent-protocol/conversation.ts').ServerConversationEvent, { type: 'all' }>) => void) | null, envOf?: ((session: AgentSession) => Record<string, string>) | null, startupTiming?: ((event: { traceId: string, agentId: string, stage: string, durationMs: number, outcome: string }) => void) | null }} options
	 * `binFolder`: the project's node_modules/.bin, where the adapters are, put first on their PATH; `store`: where
	 * the conversations are kept (none: forgotten when the server stops); `checkpoints`: where the notes are kept as
	 * they were before and after each turn (none: what a turn changed not listed, nor gone back to); `inProcess`: pi
	 * served in this process when an agent's command is `pi-acp` (none: pi-acp started as any adapter is); `tell`:
	 * how the agents are told where the author is (telling.mjs; none: `plainTell`, no host's conventions); `usage`: where
	 * what each turn used is noted, as its agent says it (none: not noted); `afterTurn`: told of each turn over (none: no one);
	 * `beforeTurn`: asked what more to tell as each turn begins; `turnOver`: told of each turn over, however it ended;
	 * `changed`: told each change of a listed conversation; `envOf`: what more goes in a conversation's agent's environment
	 */
	constructor({ binFolder, shell = process.env.SHELL || '/bin/zsh', env = process.env, store = null, checkpoints = null, inProcess = null, tell = plainTell, usage = null, afterTurn = null, beforeTurn = null, turnOver = null, queuedPromptStarted = null, prepareQueuedPrompt = null, changed = null, envOf = null, startupTiming = null, mcpServersOf = null, processes = listProcesses }) {
		this.#processes = processes;
		this.envOf = envOf;
		this.startupTiming = startupTiming;
		this.binFolder = binFolder;
		this.usageLog = usage;
		this.#inProcess = inProcess;
		this.tell = tell;
		this.afterTurn = afterTurn;
		this.beforeTurn = beforeTurn;
		this.mcpServersOf = mcpServersOf;
		this.turnOver = turnOver;
		this.queuedPromptStarted = queuedPromptStarted;
		this.prepareQueuedPrompt = prepareQueuedPrompt;
		this.changed = changed;
		this.shell = shell;
		this.env = env;
		this.store = store;
		this.checkpoints = checkpoints;
		this.#tidying = setInterval(() => void this.#tidy(), TIDY_EVERY);
		this.#tidying.unref?.();
	}

	/**
	 * Starts a conversation with `agent` (its ACP command) in `cwd`; resolves once its adapter has a session.
	 * `models`: the service it was started for (panel-models.mjs), whose models are shown: Claude Code's tiers by the
	 * names of the models they stand for (`main`, `fast`), or pi's models of one service (`provider`), the first of
	 * them chosen if another was.
	 * @param {{ agent: { id: string, name: string, acp: string, nodeRequired?: string, uvRequired?: string }, cwd: string, slug?: string | null, env?: Record<string, string>, models?: { name: string, main?: string, fast?: string, provider?: string } | null, shellSandbox?: boolean }} options
	 */
	async start({ agent, cwd, slug = null, env = {}, models = null, shellSandbox = false, listed = true }) {
		// The one made ready for these, if it is.
		const spare = listed ? await this.#takeSpare(spareKey(agent, cwd, env, models)) : null;
		if (spare) {
			this.#list(spare);
			await this.#tidy();
			return spare;
		}
		// As the agent sees it (no link in it: /private/var… on a Mac), so the paths it names are shown under it.
		const session = new AgentSession({ agent, cwd: await realpath(cwd), slug, models, shellSandbox, id: listed ? this.store?.newId() : undefined, tell: this.tell });
		if (listed) {
			this.#list(session);
		} else {
			this.#unlisted.add(session);
			session.onClose = () => this.#unlisted.delete(session);
		}
		await this.#open(session, agent, env, false, listed);
		if (models?.provider) await session.useService(models.provider);
		if (listed) await this.#tidy();
		return session;
	}

	/**
	 * A conversation made ready with `agent` (its adapter started, a session of its own), for the next begun with the
	 * same; one made ready for others before is let go.
	 */
	prepare({ agent, cwd, env = {}, models = null, shellSandbox = false }) {
		const key = spareKey(agent, cwd, env, models);
		if (this.#closed || this.#spare?.key === key) return;
		this.#dropSpare();
		const session = new AgentSession({ agent, cwd, slug: null, models, shellSandbox, id: this.store?.newId(), tell: this.tell });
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
		session.queuedPromptStarted = (desktop) => this.queuedPromptStarted?.(session, desktop);
		session.prepareQueuedPrompt = () => this.prepareQueuedPrompt?.(session);
		session.subscribe((event) => {
			if (event.type !== 'all') this.changed?.(session, event);
			this.#limitChanged(session, event);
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
	 * the latest AWAKE_MAX are kept running. Stopped, it is as it was (state `saved`), woken when spoken to. One whose
	 * agent left work running in the background (background-work.mjs: stopping it would stop that) is left running
	 * and not counted, up to BACKGROUND_KEEP since anything last happened in it.
	 */
	async #tidy() {
		if (this.#tidyBusy) {
			this.#tidyAgain = true;
			return;
		}
		this.#tidyBusy = true;
		try {
			const due = (idle, now) => idle.some((session, at) => at >= AWAKE_MAX || now - session.activeAt > IDLE_SLEEP);
			const idle = () => [...this.#sessions.values()].filter((session) => session.state === 'idle').sort((a, b) => b.activeAt - a.activeAt);
			if (!due(idle(), Date.now())) return;
			// Only asked when one would be stopped: what each left running.
			const rows = idle().some((session) => session.pid) ? await this.#processes().catch(() => []) : [];
			const now = Date.now();
			const left = new Map(idle().map((session) => [session, leftRunning(rows, session.pid)]));
			const counted = idle().filter((session) => !left.get(session)?.length);
			for (const session of idle()) {
				const running = left.get(session) ?? [];
				session.background = running.map((row) => shownCommand(row.command));
				if (running.length) {
					if (now - session.activeAt > BACKGROUND_KEEP) session.sleep();
					continue;
				}
				const at = counted.indexOf(session);
				if (at >= AWAKE_MAX || now - session.activeAt > IDLE_SLEEP) session.sleep();
			}
		} finally {
			this.#tidyBusy = false;
			if (this.#tidyAgain) {
				this.#tidyAgain = false;
				void this.#tidy();
			}
		}
	}

	/**
	 * Once RetainNote is back after going away (restarted, or gone wrong): the conversations whose turn it cut off gone
	 * on with, each told to check what it already did before doing again what changes anything (AgentSession.again
	 * `restart`). Not those whose turn began more than RESTART_WITHIN ago, that were waiting for the author (leave, a
	 * question), gone on with so RESTARTS_MAX times in RESTARTS_WINDOW already, or that the host leaves out (`skip`: an
	 * archived one). And the turns a usage limit stopped, gone on with when it resets (#limitChanged). Resolves with
	 * the ids of those gone on with.
	 * @param {{ restart?: boolean, skip?: (id: string) => Promise<boolean> | boolean }} [options] `restart`: whether turns cut off are gone on with (设置 › AI › 模型和账号)
	 */
	async goOnAfterRestart({ restart = true, skip = () => false } = {}) {
		if (!this.store) return [];
		const records = await this.store.list().catch(() => []);
		const now = Date.now();
		const gone = [];
		for (const record of records) {
			// One in memory is as it is now (written to chats/ a moment after each change).
			const live = this.#sessions.get(record.id);
			if (live && !ASLEEP.has(live.state)) continue;
			const items = live ? live.items : Array.isArray(record.items) ? record.items : [];
			// Stopped by its usage limit: gone on with when it resets.
			const last = items.at(-1);
			if (last?.kind === 'error' && dueToGoOn(last.limit, { now, last: true }) !== 'never') {
				try {
					this.#limitChanged(await this.find(record.id), { type: 'item', item: last });
				} catch {
					// Read back another time, when it is opened.
				}
				continue;
			}
			if (!restart || !cutByRestart(items, now)) continue;
			const restarts = (live ? live.restarts : Array.isArray(record.restarts) ? record.restarts : []).filter((at) => now - at < RESTARTS_WINDOW);
			if (restarts.length >= RESTARTS_MAX) continue;
			if (!this.awake || (await skip(record.id))) continue;
			try {
				const session = await this.awake(record.id);
				if (session.state !== 'idle') continue;
				session.restarts = [...restarts, now];
				session.again({ why: 'restart' });
				gone.push(record.id);
			} catch {
				// Its agent cannot be started now: left as it is, to be spoken to.
			}
		}
		return gone;
	}

	/**
	 * Told each change of a conversation: a turn its usage limit stopped (an error item with `limit`) waited on, to be
	 * gone on with when that resets (dueToGoOn); anything else said after it, or going on turned off, and it is not.
	 */
	#limitChanged(session, event) {
		const waiting = this.#limits.get(session.id);
		const item = event.type === 'item' && event.item?.kind === 'error' && event.item.limit ? event.item : null;
		if (!item) {
			// Something said after the stop it waits on: not gone on with.
			if (waiting && session.items.at(-1)?.id !== waiting.item) this.#forgetLimit(session.id);
			return;
		}
		this.#forgetLimit(session.id);
		const now = Date.now();
		const due = dueToGoOn(item.limit, { now, last: session.items.at(-1)?.id === item.id });
		if (due === 'never' || this.#closed) return;
		const timer = setTimeout(() => void this.#goOnAfterLimit(session.id, item.id), Math.min(LONGEST_WAIT, Math.max(0, item.limit.resetAt - now)));
		timer.unref?.();
		this.#limits.set(session.id, { item: item.id, timer });
	}

	#forgetLimit(id) {
		clearTimeout(this.#limits.get(id)?.timer);
		this.#limits.delete(id);
	}

	/** The turn its usage limit stopped gone on with, now it has reset: once, if nothing was said since. */
	async #goOnAfterLimit(id, itemId) {
		this.#limits.delete(id);
		try {
			const session = await this.find(id);
			const item = session.item(itemId);
			const due = dueToGoOn(item?.limit, { now: Date.now(), last: session.items.at(-1)?.id === itemId });
			// Waited in steps (a reset weeks off), or the clock moved: waited on again.
			if (due === 'later') return this.#limitChanged(session, { type: 'item', item });
			if (due !== 'now' || !this.awake) return;
			session.setLimit(itemId, { resumed: true });
			const awake = await this.awake(id);
			if (awake.state === 'idle') awake.again({ why: 'limit' });
		} catch {
			// Its agent cannot be started now: the author goes on with it.
		}
	}

	/**
	 * Goes on with a conversation over (read back from chats/, closed, or its agent gone): `agent` started again, its
	 * session of before loaded; resolves once it can be spoken to. One going on is as it is.
	 * @param {AgentSession} session
	 * @param {{ agent: { id: string, name: string, acp: string, nodeRequired?: string, uvRequired?: string }, env?: Record<string, string>, models?: object | null }} options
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
			await this.#tidy();
			return session;
		})().finally(() => this.#waking.delete(session));
		this.#waking.set(session, woken);
		return woken;
	}

	async #open(session, agent, env, again, listed = true) {
		session.usageLog = this.usageLog;
		if (listed) session.mcpServers = this.mcpServersOf?.(session, agent) ?? [];
		// RETAINNOTE_PATH_FIRST: folders an agent's service puts before the login shell's PATH (its own program, the Node.js
		// it needs: DeepSeek Harness), not given to the agent as a variable.
		const { RETAINNOTE_PATH_FIRST: first, ...own } = env;
		const path = [this.binFolder, first, own.PATH ?? (await this.#loginPath())].filter(Boolean).join(delimiter);
		await session.open(commandWords(agent.acp), { ...this.env, ...own, ...(this.envOf?.(session) ?? {}), PATH: path }, {
			again,
			inProcess: this.#inProcess,
			startupTiming: this.startupTiming,
			runtimeRequirements: {
				...(typeof agent.nodeRequired === 'string' ? { nodeRequired: agent.nodeRequired } : {}),
				...(typeof agent.uvRequired === 'string' ? { uvRequired: agent.uvRequired } : {}),
			},
		});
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
	 * Only those in memory (going on, or read back), as the list says them: what the chat list asks again and again for
	 * how each is now (at work, waiting for the author), without reading chats/.
	 */
	live() {
		return [...this.#sessions.values()].filter((session) => spokenTo(session) || !ASLEEP.has(session.state)).map((session) => session.summary());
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
			await this.store.save({
				...record,
				title: name,
				...(by === 'ai' ? { aiTitled: true } : { named: true }),
				acpSessionId: record.acpSessionId ?? null,
				slug: record.slug ?? null,
				updated: record.updated ?? record.created,
				service: record.service ?? null,
				configOptions: record.configOptions ?? [],
				pageThrough: record.pageThrough === undefined ? record.items.at(-1)?.id ?? null : record.pageThrough,
			});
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
		const record = { id: this.store.newId(), agent: source.agent, acpSessionId: null, cwd: source.cwd, slug: source.slug, title: t('{title}（分支）', { title: summary.title || t('新对话') }), named: true, created: now, updated: now, service: summary.service, shellSandbox: source.shellSandbox, configOptions: source.configOptions, items, pageThrough: items.at(-1)?.id ?? null, forkOrigin: { conversationId: source.id, itemId: item }, ...(asides.length ? { asides } : {}), ...(source.goal ? { goal: structuredClone(source.goal) } : {}) };
		for (const entry of items) if (entry.kind === 'attachment') await copyGeneratedFile(source.page, this.store.page(record.id), entry);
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
		for (const id of [...this.#limits.keys()]) this.#forgetLimit(id);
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
				this.store?.save(session.record(), { sync: true }).catch(() => {});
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

	/** Writes a conversation's current record immediately, for API operations that must not acknowledge before persistence. */
	async saveNow(session) {
		if (!this.store) return;
		clearTimeout(this.#saving.get(session));
		this.#saving.delete(session);
		await this.store.save(session.record());
	}

	/**
	 * Each change to `session` written to chats/ a moment later (once it has been spoken to); each turn, once over,
	 * put at the end of its page.
	 */
	#keep(session) {
		if (!this.store) return;
		session.subscribe((event) => {
			if (event.type === 'all' || (event.type === 'session' && event.titled) || !spokenTo(session) || this.#closed || this.#removed.has(session)) return;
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
			console.warn(`[retainnote] 没能把对话写进 ${session.id}/index.md：${error instanceof Error ? error.message : error}`); // i18n-ignore: developer log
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
			execFile(loginShell(this.shell), ['-lc', 'printf "\\n__retainnote_path__%s\\n" "$PATH"'], { env: this.env, timeout: 5000 }, (_error, stdout) => {
				const line = String(stdout ?? '').split('\n').find((text) => text.startsWith('__retainnote_path__'));
				resolve(line ? line.slice('__retainnote_path__'.length) : this.env.PATH ?? '');
			});
		});
		return this.#path;
	}
}

/**
 * Whether a conversation's last turn (its `items`, as kept) was cut off by RetainNote going away, to be gone on with:
 * begun (its record has when) not RESTART_WITHIN ago, never ended (stopped, done, failed say so), and not waiting for
 * the author when it was (leave asked, left `cancelled` as it was kept; a question not answered).
 */
function cutByRestart(items, now) {
	const at = items.findLastIndex((item) => item.kind === 'user' && !item.steer);
	const turn = at < 0 ? null : items[at].turn;
	if (!turn || !Number.isFinite(turn.startedAt) || turn.endedAt || now - turn.startedAt > RESTART_WITHIN) return false;
	return !items.slice(at + 1).some((item) => (item.kind === 'permission' && (!item.chosen || item.chosen === 'cancelled')) || (item.kind === 'question' && !item.answer));
}

/** What a conversation made ready is for: the same agent, place, and service. */
const spareKey = (agent, cwd, env, models) => JSON.stringify([agent.id, agent.acp, agent.supportsMcpServers, cwd, env, models]);
