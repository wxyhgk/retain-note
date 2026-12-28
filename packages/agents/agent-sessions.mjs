import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { addAbortListener } from 'node:events';
import { realpath } from 'node:fs/promises';
import { delimiter, resolve } from 'node:path';

import { commandWords, loginShell } from '@blog/process/tasks.mjs';
import { AgentSession, ASLEEP, spokenTo } from './agent-session.mjs';
import { hasContent } from './session-record.mjs';
import { copyGeneratedFile } from './attachments.mjs';
import { exportConversationClone, importConversationClone } from './conversation-clone.mjs';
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
 * However many changes follow: no longer than this after the first not yet written (an answer that never pauses would
 * else be written only at its end, and lost whole with the program). A record that takes long to write, less often:
 * SAVE_SHARE of the time at most goes to it, up to SAVE_LATEST.
 */
const SAVE_WITHIN = 2000;
const SAVE_LATEST = 15_000;
const SAVE_SHARE = 0.05;
/**
 * An adapter left running takes 100–300 MB (Codex's two processes): those of conversations not spoken in for this
 * long are stopped, and of the others no more than so many are kept; each is woken (its session loaded again, about
 * 1.5 s) when spoken to next.
 */
const IDLE_SLEEP = 10 * 60_000;
const AWAKE_MAX = 3;
const TIDY_EVERY = 60_000;
const SPARE_MAX = 2;
const SPARE_TTL = 90_000;
const SPARE_RSS_KIB = 512 * 1024;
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

// Setting a goal is an explicit choice to keep a chat, even before the first prompt.
const listed = (session) => !ASLEEP.has(session.state) || hasContent(session);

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
	/** When the first change of each not yet written was made, and how long its last writing took. */
	#changed = new WeakMap();
	#saveTook = new WeakMap();
	/** The last write per conversation. A goal change and a pending transcript save must land in order. */
	#writing = new Map();
	#failedSaves = new Set();
	#rewriting = new Set();
	/** Conversations deleted: never written to chats/ again, whatever they say as they stop. */
	#removed = new WeakSet();
	/** The notes before and after each turn (turn-checkpoints.mjs); none: turns not kept. */
	checkpoints = null;
	/**
	 * A conversation's working folder before and after each turn, by its cwd (turn-checkpoints.mjs): null for one not
	 * kept (only a conversation's own folder is); none: only the notes kept.
	 * @type {((cwd: string) => import('./turn-checkpoints.mjs').TurnCheckpoints | null) | null}
	 */
	workspaceCheckpoints = null;
	/** Spare sessions, oldest first, with at most one per Agent. */
	#spares = new Map();
	/** Spares already claimed by a caller and still being initialized. */
	#claimedSpares = new Set();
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
	#listListeners = new Set();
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
	 * @param {{ binFolder: string, shell?: string, env?: NodeJS.ProcessEnv, store?: import('./chat-store.mjs').ChatStore | null, checkpoints?: import('./turn-checkpoints.mjs').TurnCheckpoints | null, workspaceCheckpoints?: ((cwd: string) => import('./turn-checkpoints.mjs').TurnCheckpoints | null) | null, inProcess?: import('./agent-session.mjs').InProcess | null, tell?: import('./telling.mjs').Tell, usage?: import('./agent-session.mjs').UsageLog | null, afterTurn?: ((session: AgentSession, turn: import('@blog/agent-protocol/conversation.ts').ConversationItem[]) => void) | null, beforeTurn?: ((session: AgentSession) => Promise<Record<string, unknown>> | Record<string, unknown>) | null, turnOver?: ((session: AgentSession) => void) | null, queuedPromptStarted?: ((session: AgentSession, desktop: boolean) => void) | null, prepareQueuedPrompt?: ((session: AgentSession) => Promise<void> | void) | null, changed?: ((session: AgentSession, event: Exclude<import('@blog/agent-protocol/conversation.ts').ServerConversationEvent, { type: 'all' }>) => void) | null, envOf?: ((session: AgentSession) => Record<string, string>) | null, startupTiming?: ((event: { traceId: string, agentId: string, stage: string, durationMs: number, outcome: string }) => void) | null }} options
	 * `binFolder`: the project's node_modules/.bin, where the adapters are, put first on their PATH; `store`: where
	 * the conversations are kept (none: forgotten when the server stops); `checkpoints`: where the notes are kept as
	 * they were before and after each turn (none: what a turn changed not listed, nor gone back to); `inProcess`: pi
	 * served in this process when an agent's command is `pi-acp` (none: pi-acp started as any adapter is); `tell`:
	 * how the agents are told where the author is (telling.mjs; none: `plainTell`, no host's conventions); `usage`: where
	 * what each turn used is noted, as its agent says it (none: not noted); `afterTurn`: told of each turn over (none: no one);
	 * `beforeTurn`: asked what more to tell as each turn begins; `turnOver`: told of each turn over, however it ended;
	 * `changed`: told each change of a listed conversation; `envOf`: what more goes in a conversation's agent's environment
	 */
	constructor({ binFolder, shell = process.env.SHELL || '/bin/zsh', env = process.env, store = null, checkpoints = null, workspaceCheckpoints = null, inProcess = null, tell = plainTell, usage = null, leaveGiven = null, afterTurn = null, beforeTurn = null, turnOver = null, queuedPromptStarted = null, prepareQueuedPrompt = null, changed = null, envOf = null, startupTiming = null, mcpServersOf = null, processes = listProcesses }) {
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
		/** The leave an agent asks that is given without asking the author: (session, call, options, tool) → the option, or null. */
		this.leaveGiven = leaveGiven;
		this.turnOver = turnOver;
		this.queuedPromptStarted = queuedPromptStarted;
		this.prepareQueuedPrompt = prepareQueuedPrompt;
		this.changed = changed;
		this.shell = shell;
		this.env = env;
		this.store = store;
		this.checkpoints = checkpoints;
		this.workspaceCheckpoints = workspaceCheckpoints;
		this.#tidying = setInterval(() => {
			void this.#tidy();
			void this.#trimSpareMemory();
		}, TIDY_EVERY);
		this.#tidying.unref?.();
	}

	/**
	 * Starts a conversation with `agent` (its ACP command) in `cwd`; resolves once its adapter has a session.
	 * `models`: the service it was started for (the RetainNote's ai-services.mjs), whose models are shown: Claude Code's tiers by the
	 * names of the models they stand for (`main`, `fast`), or pi's models of one service (`provider`), the first of
	 * them chosen if another was.
	 * @param {{ agent: { id: string, name: string, acp: string, nodeRequired?: string, uvRequired?: string }, cwd: string, slug?: string | null, env?: Record<string, string>, models?: { name: string, main?: string, fast?: string, provider?: string } | null, shellSandbox?: boolean, listed?: boolean, mcpServers?: boolean, signal?: AbortSignal }} options
	 */
	async start({ agent, cwd, slug = null, env = {}, models = null, shellSandbox = false, listed = true, mcpServers = false, signal }) {
		signal?.throwIfAborted();
		// The one made ready for these, if it is.
		const spare = listed ? await this.#takeSpare(agent, spareKey(agent, cwd, env, models, slug, shellSandbox), signal) : null;
		if (spare) {
			spare.activeAt = Date.now();
			this.#list(spare);
			await this.#tidy();
			return spare;
		}
		// As the agent sees it (no link in it: /private/var… on a Mac), so the paths it names are shown under it.
		const folder = await realpath(cwd);
		signal?.throwIfAborted();
		const session = new AgentSession({ agent, cwd: folder, slug, models, shellSandbox, id: listed ? this.store?.newId() : undefined, tell: this.tell });
		if (listed) {
			this.#list(session);
		} else {
			this.#unlisted.add(session);
			session.onClose = () => this.#unlisted.delete(session);
			session.leaveGiven = (call, options, tool) => this.leaveGiven?.(session, call, options, tool) ?? null;
			if (mcpServers) session.mcpServers = this.mcpServersOf?.(session, agent) ?? [];
		}
		const stop = signal && addAbortListener(signal, () => session.close());
		try {
			await this.#open(session, agent, env, false, listed, signal);
			if (models?.provider) await session.useService(models.provider);
			signal?.throwIfAborted();
		} finally {
			stop?.[Symbol.dispose]();
		}
		if (listed) await this.#tidy();
		return session;
	}

	/** Creates a persistent conversation host for a shared room without starting an ACP process for the host itself. */
	async startGroupHost({ agent, cwd, slug = null, members, maxRounds }) {
		if (!this.store) throw new Error('Group conversations need a persistent chat store');
		const folder = await realpath(cwd);
		const session = new AgentSession({ agent, cwd: folder, slug, id: this.store.newId(), tell: this.tell });
		session.groupChat = {
			members: members.map(({ id, name }) => ({ id, name })),
			maxRounds,
			round: 0,
			currentAgentId: null,
			roomState: 'waiting',
		};
		session.retitle(t('群聊 · {members}', { members: members.map(({ name }) => name).join('、') }), 'ai', { tell: false });
		session.setExternalState('idle');
		this.#list(session);
		return session;
	}

	/** Makes a fresh, unused session available for the next matching launch. */
	prepare({ agent, cwd, slug = null, env = {}, models = null, shellSandbox = false }) {
		const key = spareKey(agent, cwd, env, models, slug, shellSandbox);
		const previous = this.#spares.get(agent.id);
		if (this.#closed || previous?.key === key) return;
		if (previous) this.#dropSpare(previous);
		if (this.#spares.size >= SPARE_MAX) this.#dropSpare(this.#spares.values().next().value);
		const session = new AgentSession({ agent, cwd, slug, models, shellSandbox, id: this.store?.newId(), tell: this.tell });
		const abort = new AbortController();
		const spare = { key, session, abort, timer: null, ready: null };
		this.#spares.set(agent.id, spare);
		spare.timer = setTimeout(() => this.#dropSpare(spare), SPARE_TTL);
		spare.timer.unref?.();
		spare.ready = (async () => {
			session.cwd = await realpath(cwd);
			await this.#open(session, agent, env, false, true, abort.signal);
			if (models?.provider) await session.useService(models.provider);
			abort.signal.throwIfAborted();
			if (this.#spares.get(agent.id) === spare) void this.#trimSpareMemory();
			return true;
		})().catch(() => {
			this.#dropSpare(spare);
			return false;
		});
	}

	/** The conversation made ready for `key`, once it is, taken (null: none, or it failed). */
	async #takeSpare(agent, key, signal) {
		const spare = this.#spares.get(agent.id);
		if (spare?.key !== key) return null;
		this.#spares.delete(agent.id);
		this.#claimedSpares.add(spare);
		const stop = signal && addAbortListener(signal, () => this.#dropSpare(spare));
		try {
			const ready = await spare.ready;
			signal?.throwIfAborted();
			const { session } = spare;
			if (ready && !this.#closed && session.state === 'idle'
				&& JSON.stringify(session.mcpServers) === JSON.stringify(this.mcpServersOf?.(session, agent) ?? [])) return session;
			this.#dropSpare(spare);
			return null;
		} finally {
			stop?.[Symbol.dispose]();
			this.#claimedSpares.delete(spare);
			clearTimeout(spare.timer);
		}
	}

	#dropSpare(spare) {
		if (this.#spares.get(spare.session.agent.id) === spare) this.#spares.delete(spare.session.agent.id);
		clearTimeout(spare.timer);
		if (spare.abort.signal.aborted) return;
		spare.abort.abort();
		spare.session.close();
	}

	async #trimSpareMemory() {
		if (![...this.#spares.values()].some(({ session }) => session.pid)) return;
		const rows = await this.#processes().catch(() => []);
		const spares = [...this.#spares.values()].map((spare) => ({
			spare, rss: rows.reduce((total, row) => row.pgid === spare.session.pid ? total + (row.rssKiB ?? 0) : total, 0),
		}));
		let rss = spares.reduce((total, slot) => total + slot.rss, 0);
		for (const slot of spares) {
			if (rss <= SPARE_RSS_KIB) break;
			if (!slot.rss) continue;
			this.#dropSpare(slot.spare);
			rss -= slot.rss;
		}
	}

	/** The host's hooks of each turn (`afterTurn`, `beforeTurn`, `turnOver`) and of each change (`changed`), given a conversation listed. */
	#hooks(session) {
		session.leaveGiven = (call, options, tool) => this.leaveGiven?.(session, call, options, tool) ?? null;
		session.afterTurn = (turn) => this.afterTurn?.(session, turn);
		session.beforeTurn = () => this.beforeTurn?.(session) ?? {};
		session.turnOver = () => this.turnOver?.(session);
		session.queuedPromptStarted = (desktop) => this.queuedPromptStarted?.(session, desktop);
		session.prepareQueuedPrompt = () => this.prepareQueuedPrompt?.(session);
		let visible = hasContent(session);
		session.subscribe((event) => {
			if ((event.type === 'session' || (event.type === 'item' && event.item.kind === 'user')) && visible !== hasContent(session)) {
				visible = hasContent(session);
				this.#listChanged();
			}
			if (event.type !== 'all') this.changed?.(session, event);
			this.#limitChanged(session, event);
		});
	}

	/** A conversation among those listed, kept in chats/ once spoken to. */
	#list(session) {
		session.checkpoints = this.checkpoints;
		session.workspaceCheckpointsOf = this.workspaceCheckpoints;
		this.#hooks(session);
		this.#sessions.set(session.id, session);
		this.#forgetOld();
		this.#keep(session);
		if (this.store) session.page = this.store.page(session.id);
	}

	/**
	 * Keep at most AWAKE_MAX recent idle conversations, favoring one per recently used Agent.
	 * Stopped, it is as it was (state `saved`), woken when spoken to. One whose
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
			const rows = idle().some((session) => session.pid) ? await this.#processes().catch(() => []) : [];
			const now = Date.now();
			const eligible = [];
			for (const session of idle()) {
				const running = leftRunning(rows, session.pid);
				session.background = running.map((row) => shownCommand(row.command));
				if (running.length) {
					if (now - session.activeAt > BACKGROUND_KEEP) session.sleep();
					continue;
				}
				if (now - session.activeAt > IDLE_SLEEP) session.sleep();
				else eligible.push(session);
			}
			const byAgent = new Map();
			for (const session of eligible) {
				if (!byAgent.has(session.agent.id)) byAgent.set(session.agent.id, session);
			}
			const preferred = new Set(byAgent.values());
			const ordered = [...preferred, ...eligible.filter((session) => !preferred.has(session))];
			for (const session of ordered.slice(AWAKE_MAX)) session.sleep();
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
	 * @param {{ restart?: boolean, skip?: (id: string) => Promise<boolean> | boolean }} [options] `restart`: whether turns cut off are gone on with (设置 › AI)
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
			if (live ? live.contextOverflow : record.contextOverflow) continue;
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

	async #open(session, agent, env, again, listed = true, signal) {
		if (this.#closed) throw Object.assign(new Error(t('RetainNote 正在停下')), { statusCode: 503 });
		signal?.throwIfAborted();
		session.usageLog = this.usageLog;
		if (listed) session.mcpServers = this.mcpServersOf?.(session, agent) ?? [];
		// RETAINNOTE_PATH_FIRST: folders an agent's service puts before the login shell's PATH (its own program, the Node.js
		// it needs: DeepSeek Harness), not given to the agent as a variable.
		const { RETAINNOTE_PATH_FIRST: first, ...own } = env;
		const path = [this.binFolder, first, own.PATH ?? (await this.#loginPath())].filter(Boolean).join(delimiter);
		signal?.throwIfAborted();
		session.readOnly = own.RETAINNOTE_READ_ONLY === '1' || this.env.RETAINNOTE_READ_ONLY === '1';
		await session.open(commandWords(agent.acp), { ...this.env, ...own, ...(this.envOf?.(session) ?? {}), PATH: path }, {
			again,
			signal,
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
		session.workspaceCheckpointsOf = this.workspaceCheckpoints;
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
		return [...this.#sessions.values()].filter(listed).map((session) => session.summary());
	}

	/** Includes inline work omitted from live(), not just open chat tabs. */
	canReplaceHost() {
		if (this.#closed || this.#claimedSpares.size || this.#rewriting.size || this.#waking.size || this.#saving.size || this.#writing.size) return false;
		if (this.#failedSaves.size) return false;
		return [...this.#sessions.values(), ...this.#unlisted].every((session) => session.canReplaceHost());
	}

	/** Notify clients when they need to reload the conversation list. */
	subscribeList(listener) {
		this.#listListeners.add(listener);
		listener();
		return () => this.#listListeners.delete(listener);
	}

	#listChanged() {
		if (!this.#closed) for (const listener of this.#listListeners) listener();
	}

	/**
	 * Those going on, then those kept in chats/ (the latest first); none begun and not spoken to that is over. Once the
	 * author has dragged them (`order.json`), in that order, those new since (not in it) first.
	 */
	async list() {
		// Read from chats/ first, what is in memory looked at after: one read back meanwhile (opened as this was
		// read) is then listed as it is in memory, not left out of both.
		const heads = this.store ? await this.store.heads() : [];
		const rank = new Map(((await this.store?.order()) ?? []).map((id, index) => [id, index]));
		const live = [...this.#sessions.values()].filter(listed).reverse();
		// A page left empty, with neither messages nor a goal, is still omitted.
		const kept = heads.filter((head) => !this.#sessions.has(head.id) && head.content).map((head) => ({ ...head.summary }));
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
			if (this.store && hasContent(session)) {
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
		this.#listChanged();
		return { id, title: name };
	}

	/** The conversations in the order the author dragged them into. */
	async reorder(ids) {
		if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) throw Object.assign(new Error(t('顺序不对')), { statusCode: 400 });
		await this.store?.setOrder(ids);
		this.#listChanged();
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
		await this.#rewrite(session);
		return done;
	}

	/** Prompt acceptance and the history check run together. Never report a rejected prompt after it has begun. */
	async replacePrompt(session, text, where, with_, rewind) {
		if (this.#rewriting.has(session)) throw Object.assign(new Error(t('正在更新对话，请稍候')), { statusCode: 409 });
		session.prompt(text, where, { ...with_, rewind });
		this.#rewriting.add(session);
		try {
			await this.#rewrite(session);
		} catch {
			session.addItem({ kind: 'error', id: randomUUID(), message: t('改问已发送，但对话页面没能更新，请检查磁盘空间') });
		} finally {
			this.#rewriting.delete(session);
			if (session.state === 'idle' && this.store) this.#page(session);
		}
	}

	async #rewrite(session) {
		if (this.store && (session.madePage || session.pageThrough)) {
			const through = session.pageThrough ? session.items.findIndex((entry) => entry.id === session.pageThrough) + 1 : 0;
			const record = session.record();
			await this.store.rewrite(record, session.items.slice(0, through));
			await this.saveNow(session);
			session.pageWrote(session.pageThrough);
		}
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
		this.#listChanged();
		return (await this.find(record.id)).summary();
	}

	/** Export a saved conversation without machine-local runtime state. */
	async exportClone(id) {
		if (!this.store) throw Object.assign(new Error(t('对话没有地方存')), { statusCode: 500 });
		const session = await this.find(id);
		return exportConversationClone(session.record(), session.page ?? this.store.page(id));
	}

	/** Import a portable conversation as a new, unopened session on this machine. */
	async importClone(bundle, { cwd }) {
		if (!this.store) throw Object.assign(new Error(t('对话没有地方存')), { statusCode: 500 });
		const record = await importConversationClone(bundle, { store: this.store, cwd });
		this.#listChanged();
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

	/**
	 * Whether a conversation (going on, or kept in chats/, spoken to or not) works in `cwd`, other than `except`: a
	 * folder shared (a conversation from another, 另开对话; a 子 AI in its parent's) is never taken away while one
	 * still works there. Compared where they really are.
	 */
	async folderInUse(cwd, { except = null } = {}) {
		if (typeof cwd !== 'string' || !cwd) return false;
		const real = async (path) => realpath(path).catch(() => resolve(path));
		const folder = await real(cwd);
		const heads = this.store ? await this.store.heads() : [];
		const cwds = [
			...[...this.#sessions.values(), ...this.#unlisted].filter((session) => session.id !== except).map((session) => session.cwd),
			...heads.filter((head) => head.id !== except).map((head) => head.cwd),
		].filter((each) => typeof each === 'string' && each);
		for (const each of new Set(cwds)) if (each === cwd || (await real(each)) === folder) return true;
		return false;
	}

	/** A conversation gone: stopped, and its folder of chats/ removed. */
	async remove(id) {
		const session = this.#sessions.get(id);
		if (session) {
			// Never written again: what it says as it stops (a turn cut short) must not bring its folder back.
			this.#removed.add(session);
			this.#failedSaves.delete(session);
			clearTimeout(this.#saving.get(session));
			this.#saving.delete(session);
			session.close();
			await this.#writing.get(session)?.catch(() => {});
			this.#sessions.delete(id);
		}
		await this.store?.remove(id);
		this.#listChanged();
	}

	closeAll() {
		this.#closed = true;
		clearInterval(this.#tidying);
		for (const id of [...this.#limits.keys()]) this.#forgetLimit(id);
		for (const spare of this.#spares.values()) this.#dropSpare(spare);
		for (const spare of this.#claimedSpares) this.#dropSpare(spare);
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
		this.#listChanged();
	}

	/** Writes a conversation's current record immediately, for API operations that must not acknowledge before persistence. */
	async saveNow(session) {
		if (!this.store) return;
		clearTimeout(this.#saving.get(session));
		this.#saving.delete(session);
		this.#changed.delete(session);
		const previous = this.#writing.get(session);
		const write = async () => {
			if (this.#removed.has(session)) return;
			const from = performance.now();
			const record = session.record();
			await this.store.save(record);
			this.#saveTook.set(session, performance.now() - from);
			if (record.goal && !session.madePage && !spokenTo(session)) {
				// Saved sessions have a page. Never overwrite one created by a first turn racing this save.
				await this.store.rewrite(record, [], { onlyIfMissing: true });
				session.madePage = true;
			}
		};
		const current = previous ? previous.then(write, write) : write();
		this.#writing.set(session, current);
		try {
			await current;
			this.#failedSaves.delete(session);
		} catch (error) {
			if (!this.#removed.has(session)) this.#failedSaves.add(session);
			throw error;
		} finally {
			if (this.#writing.get(session) === current) this.#writing.delete(session);
		}
	}

	/**
	 * Each change to `session` written to chats/ a moment later (once spoken to, or when its goal changes); each turn, once over,
	 * put at the end of its page.
	 */
	#keep(session) {
		if (!this.store) return;
		let goal = session.goal;
		session.subscribe((event) => {
			const goalChanged = goal !== session.goal;
			goal = session.goal;
			if (event.type === 'all' || (event.type === 'session' && event.titled) || (!goalChanged && !spokenTo(session)) || this.#closed || this.#removed.has(session)) return;
			// After this event has reached every follower: the page written tells them after it, not before.
			if (session.state !== 'running' && session.state !== 'starting') setImmediate(() => !this.#closed && !this.#removed.has(session) && this.#page(session));
			clearTimeout(this.#saving.get(session));
			const now = performance.now();
			if (!this.#changed.has(session)) this.#changed.set(session, now);
			const within = Math.min(SAVE_LATEST, Math.max(SAVE_WITHIN, (this.#saveTook.get(session) ?? 0) / SAVE_SHARE));
			this.#saving.set(session, setTimeout(() => {
				this.#saving.delete(session);
				if (this.#removed.has(session)) return;
				this.saveNow(session).catch(() => {});
			}, Math.max(0, Math.min(SAVE_AFTER, this.#changed.get(session) + within - now))));
		});
	}

	/**
	 * What was said since the page was last added to, added at its end (at once, so that it is there once and only
	 * once whatever comes next); followers told once it is there.
	 */
	#page(session) {
		if (this.#rewriting.has(session) || session.state === 'running' || session.state === 'starting') return;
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
		const over = [...this.#sessions.values()].filter((session) => ASLEEP.has(session.state) && !this.#saving.has(session) && !this.#writing.has(session) && !this.#failedSaves.has(session));
		for (const session of over.slice(0, Math.max(0, over.length - KEPT_OVER))) this.#sessions.delete(session.id);
	}

	/**
	 * The PATH a login shell has (the author's terminal's, longer than the server's when the Mac app started it), asked
	 * once. Asked between marks, so what a shell's startup prints is not taken for it.
	 */
	async #loginPath() {
		// Windows has no login-shell PATH worth asking for (and a sh there answers in POSIX form): the process PATH stands.
		if (process.platform === 'win32') return this.env.PATH ?? '';
		this.#path ??= new Promise((resolve) => {
			execFile(loginShell(this.shell), ['-lc', 'printf "\\n__retainnote_path__%s\\n" "$PATH"'], { env: this.env, timeout: 5000, windowsHide: true }, (_error, stdout) => {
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
	if (items[at]?.via === 'delegation-summary') return false;
	const turn = at < 0 ? null : items[at].turn;
	if (!turn || !Number.isFinite(turn.startedAt) || turn.endedAt || now - turn.startedAt > RESTART_WITHIN) return false;
	return !items.slice(at + 1).some((item) => (item.kind === 'permission' && (!item.chosen || item.chosen === 'cancelled')) || (item.kind === 'question' && !item.answer));
}

/** Match launch settings without keeping the raw environment in the key. */
const spareKey = (agent, cwd, env, models, slug, sandbox) => createHash('sha256').update(JSON.stringify([
	agent.id, agent.acp, agent.nodeRequired, agent.uvRequired, agent.supportsMcpServers, cwd, slug, sandbox,
	Object.entries(env).sort(([a], [b]) => a.localeCompare(b)), models,
])).digest('hex');
