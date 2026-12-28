import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable, Writable } from 'node:stream';
import { client, ndJsonStream, PROTOCOL_VERSION } from '@agentclientprotocol/sdk';

import { endWithServer, spawnProgram } from '@blog/process/tasks.mjs';
import { goalAfter } from './goal.mjs';
import { liveConversationSummary } from './conversation-summary.ts';
import { handoffOf } from './handoff.mjs';
import { titleFrom } from './item-text.mjs';
import { filesOf, keepFile, keepPicture, picturePathsOf, picturesOf } from './attachments.mjs';
import { afterRestartSaid, goneWrongAfter, goOnNotice, goOnWords, workedBefore } from './going-on.mjs';
import { cutOff, delegatedFromOf, forkOriginOf, goalOf, keptItems, saidKey, spokenTo, summaryOf } from './session-record.mjs';
import { Transcript } from './transcript.mjs';
import { ConversationEvents } from './conversation-events.ts';
import { pageBefore } from './conversation-pages.ts';
import { persistentConversationRecord } from './conversation-record.ts';
import { refusedByService } from './refused.mjs';
import { redacted } from './redact.mjs';
import { usageLimitOf } from './usage-limits.mjs';
import { contextOverflowError } from './trouble-kinds.mjs';
import { addTurnUsage, UsageMeter } from './usage-meter.mjs';
import { plainTell, saidWhole, withContext } from './telling.mjs';
import { preflightAgent, resolveExecutable } from './acp-preflight.mjs';
import { t } from '@blog/i18n/index.mjs';

/**
 * One of the AI panel's conversations (AgentSessions, agent-sessions.mjs, keeps them all): a coding agent (Claude
 * Code, Codex) that reads, runs and writes by itself, spoken to
 * through the Agent Client Protocol (ACP) by its adapter (`claude-agent-acp`, `codex-acp`), one adapter process per
 * conversation, in the article's folder. What the agent does comes as typed updates (its words, its thinking, each
 * tool it calls and how that went, its plan, what it asks leave for); they are kept here as a transcript of items,
 * which a page following the conversation is sent whole and then item by item.
 *
 * What the items are (`user`, `message`, `thought`, `tool`, `plan`, `compaction`, `question`, `permission`, `notice`,
 * `stop`, `error`, `changes`), what a conversation's summary is, and the events a follower is sent (`all`, `item`,
 * `append`, `gone`, `session`, `aside`): the types of @blog/agent-protocol/conversation.ts (`ConversationItem`,
 * `Conversation`, `ServerConversationEvent`), checked in conversation-events.ts where updates are sent.
 *
 * What the author said is kept with the notes as they were just before (`checkpoint` of a user item), so that the
 * conversation can go back to before it (回退), its files too; what a turn changed (turn-checkpoints.mjs) is its
 * `changes` item, at its end. Working in a folder of its own (a conversation's, chat-workspaces.mjs; a 子 AI in its
 * parent's), that folder is kept the same way beside the notes (`workspaceCheckpoint`, the item's `workspace`).
 *
 * Given a store (chat-store.mjs), each conversation is kept in `chats/` as it goes, and is there after the RetainNote
 * restarts: shown as it was (state `saved`, no adapter running), and gone on with when it is next spoken to, the
 * agent's own session loaded again (ACP `session/resume` or `session/load`), so that it remembers what was said.
 */

/** What the adapter wrote to stderr, kept to say why it failed. */
const STDERR_KEPT = 4000;
/** States a conversation is gone on with from: its agent's session loaded again, in a new adapter. */
export const ASLEEP = new Set(['saved', 'closed', 'failed']);
/** How long one told to stop may take to, before it is stopped by force (AgentSession #forceStop). */
const STOP_WAIT = 10_000;
const CODEX_AGENT = 'codex';
const AIR_RECOMMENDED_CONFIG_VALUE = 'recommendedValue';
const PROMPT_QUEUE_LIMIT = 20;
const PROMPT_QUEUE_BYTES = 1024 * 1024;
const PROMPT_QUEUE_TOTAL_BYTES = 4 * 1024 * 1024;

/** One conversation: its adapter, its ACP session, its transcript, who follows it. */
export class AgentSession {
	/** @type {import('@blog/agent-protocol/conversation.ts').Conversation['state']} */
	state = 'starting';
	title = '';
	/** Named by the author (renamed): the agent's own title is no longer put over it. */
	named = false;
	/** Titled by the host's AI that tidies conversations (AgentSessions.rename by 'ai'): nor is the agent's put over it. */
	aiTitled = false;
	error = '';
	/** Its items, found by id, and what its agent says made into them (transcript.mjs); each change told its followers. */
	#transcript = new Transcript((event) => this.#events.transcript(event));
	/**
	 * 问问 asked beside it (ai-aside.mjs), kept with it but not in it (its AI never told): each its id, the answer it
	 * was asked of (`item`) and the words selected, its questions and answers (`turns`). Another AI's look at an answer
	 * (`kind` opinion, `by` who looked) is told its AI, with what the author says next (#opinions; `told`: how many of
	 * its turns have been).
	 * @type {Array<{ id: string, item: string, selected: string, created: string, turns: Array<{ question: string, answer: string, failed?: string }>, kind?: 'opinion', by?: { agentId: string, agent: string, value: string, model: string }, told?: number }>}
	 */
	asides = [];
	/**
	 * Its goal (/goal: goal.mjs), told its agent with each thing said while it is there; null for none.
	 * @type {import('./goal.mjs').Goal | null}
	 */
	goal = null;
	/** @type {import('@blog/agent-protocol/conversation.ts').ForkOrigin | undefined} */
	forkOrigin = undefined;
	/** A 子 AI's conversation: where it was delegated from (delegation-manager.mjs). @type {import('@blog/agent-protocol/conversation.ts').DelegatedFrom | undefined} */
	delegatedFrom = undefined;
	/** Runtime permission of the active adapter. Rechecked on wake, never taken from the saved transcript. */
	readOnly = false;
	/** @type {import('@blog/agent-protocol/conversation.ts').ConversationRecord['imported']} */
	imported = undefined;
	/**
	 * When it was gone on with on its own after RetainNote restarted (AgentSessions.goOnAfterRestart), the latest few:
	 * no more than so many in a while, so a turn that brings the server down each time is not gone on with forever.
	 * @type {number[]}
	 */
	restarts = [];
	/** What its agent left running in the background, as AgentSessions last found it (background-work.mjs): kept awake for it. */
	background = [];
	#events = new ConversationEvents(() => { this.activeAt = Date.now(); }, (id) => this.#transcript.get(id));
	/** Leave asked, or a question, not yet answered: the item's id → how to answer. */
	#asked = new Map();
	/** Its turns, counted: one ended by force is not ended again when its answer comes after all. */
	#turns = 0;
	/** Whether its adapter takes words while it works over ACP's steering extension (Claude Code's, Codex's). */
	#steering = false;
	/** Whether its agent takes pictures in what it is told. */
	/** @type {boolean | null} Whether its agent takes pictures, null till it has said. */
	#seesPictures = null;
	configOptions = [];
	/** @type {import('@agentclientprotocol/sdk/unstable').SessionModeState | null} */
	modes = null;
	/** @type {import('@blog/agent-protocol/conversation.ts').Conversation['commands']} */
	commands = [];
	/** @type {import('@blog/agent-protocol/conversation.ts').Conversation['usage']} */
	usage = null;
	/** Where what its turns used is noted (AgentSessions' `usageLog`); none: not noted. */
	usageLog = null;
	/** What its turns used, as its agent says it (usage-meter.mjs), noted where AgentSessions' `usageLog` is. */
	#meter = new UsageMeter((entry) => {
		// What the conversation's cost grew by meanwhile (Claude Code's, said apart from its tokens): the turn's.
		if (!entry.turn && this.#turnSpent && Number.isFinite(entry.cost) && entry.cost > 0) {
			this.#turnSpent = { cost: this.#turnSpent.cost + entry.cost, currency: entry.currency || this.#turnSpent.currency || 'USD' };
		}
		this.#noteUsage(entry);
	});
	/** While a turn goes on: what its agent said it cost meanwhile (kept with the turn as it ends: #turnEnds). */
	#turnSpent = null;
	/** What was said, as of when `updated` was last set (saidKey): a save with nothing new said keeps `updated`. */
	#said = '';
	#child = null;
	/** pi served in this process instead of a child (AgentSessions' `inProcess`): how to stop it. */
	#here = null;
	#connection = null;
	#acpId = null;
	#stderr = '';
	#startupTiming = null;
	#startupTraceId = null;
	#measureFirstPrompt = false;
	#firstUpdateStartedAt = null;
	#firstTextStartedAt = null;
	/** Words the agent sends unasked when a session begins, left out of the conversation. */
	#prelude = null;
	/** What was said before, told again by an adapter as its session is loaded: not said anew. */
	#replaying = false;
	/** Gone on with in a new session of the agent's (the one before could not be loaded): it is told where what was said is. */
	#forgot = false;
	/** The notes before and after each turn (turn-checkpoints.mjs), given by AgentSessions; none: not kept. */
	checkpoints = null;
	/**
	 * Its working folder before and after each turn, when it is one kept (a conversation's own: AgentSessions'
	 * `workspaceCheckpoints`, by its cwd); none: only the notes kept.
	 * @type {((cwd: string) => import('./turn-checkpoints.mjs').TurnCheckpoints | null) | null}
	 */
	workspaceCheckpointsOf = null;
	/** The notes as they were when the turn going on began (a snapshot), to say what it changed once it is over. */
	#turnFrom = null;
	/** Its working folder then (a snapshot), when it is kept. */
	#workspaceFrom = null;
	/** Stopped while the notes were being kept, before the agent was told anything: not told then. */
	#stoppedEarly = false;
	/**
	 * Told of each turn over, ended as it should (AgentSessions' `afterTurn`): its items, from what the author said on.
	 * @type {((turn: import('@blog/agent-protocol/conversation.ts').ConversationItem[]) => void) | null}
	 */
	afterTurn = null;
	/** Asked as each turn begins what more to tell its agent (AgentSessions' `beforeTurn`). */
	beforeTurn = null;
	mcpServers = [];
	/** Told of each turn over, however it ended (AgentSessions' `turnOver`). */
	turnOver = null;
	/** @type {((desktop: boolean) => void) | null} The host's callback when an accepted queued prompt begins. */
	queuedPromptStarted = null;
	/** @type {(() => Promise<void> | void) | null} The host's persistence barrier before a queued prompt is delivered. */
	prepareQueuedPrompt = null;
	/**
	 * The memory last told its agent (PromptContext `memory`, its `key`), told again only when it changes, or to a session
	 * of the agent's begun anew; pi in this process has it in its system prompt each run.
	 */
	#memoryTold = null;
	/** Whether its agent has been told to cite the notes (PromptContext `cite`): once a session of the agent's, as the memory. */
	#citeTold = false;
	/**
	 * The page open last told its agent (PromptContext `open`, its path), told again only when another is open (or one
	 * after none), or to a session of the agent's begun anew; pi in this process has it in its system prompt each run.
	 */
	#openTold = null;
	/** Resolves once the turn going on has been told the agent (words said in between wait for it). */
	#told = Promise.resolve();
	/** @type {Promise<{ from: string, to: string, openSlug?: string, files: import('./turn-checkpoints.mjs').Changed[] } | null>} */
	#listing = Promise.resolve(null);
	#forget = () => {};
	#runtimeRequirements = {};
	/** Prompts accepted while this conversation is busy; serialized with the conversation record. */
	/** @type {import('@blog/agent-protocol/conversation.ts').QueuedPrompt[]} */
	#queuedPrompts = [];
	contextOverflow = null;
	historyVersion = randomUUID();
	#queuePaused = false;
	#delivering = false;
	/** @type {{ value: string, name: string, applying?: boolean } | null} */
	pendingModel = null;
	modelSwitchFailed = false;
	/** @type {null | (() => Promise<unknown>)} */
	#applyModel = null;
	/** A shared room's ordered members and scheduling state, persisted with the conversation. */
	groupChat = null;

	/** @param {{ agent: { id: string, name: string, nodeRequired?: string, uvRequired?: string }, cwd: string, slug: string | null, models?: object | null, id?: string, tell?: import('./telling.mjs').Tell }} options */
	constructor({ agent, cwd, slug, models = null, shellSandbox = false, id = randomUUID(), tell = plainTell }) {
		this.id = id;
		/** How it tells its agent where the author is (AgentSessions' `tell`). */
		this.tell = tell;
		this.agent = { id: agent.id, name: agent.name };
		this.#runtimeRequirements = {
			...(typeof agent.nodeRequired === 'string' ? { nodeRequired: agent.nodeRequired } : {}),
			...(typeof agent.uvRequired === 'string' ? { uvRequired: agent.uvRequired } : {}),
		};
		this.cwd = cwd;
		this.slug = slug;
		this.models = models;
		this.shellSandbox = shellSandbox === true;
		this.created = new Date().toISOString();
		/** When it was last spoken in (said to, or said something): the list's order. Opened, woken, its model chosen: not. */
		this.updated = this.created;
		this.#said = saidKey(this);
		/** Where it is kept as a page (chats/…/index.md), if it is. */
		this.page = null;
		/** @type {string | null} The last item put on that page. */
		this.pageThrough = null;
		/** Begun as a page (AgentSessions.makePage), before anything was said. */
		this.madePage = false;
		/** How long it may take to stop when told to, before it is stopped by force. */
		this.stopWait = STOP_WAIT;
		/**
		 * The leave its agent asks that the host gives without asking the author (AgentSessions' `leaveGiven`): given the
		 * tool call asked about, the options, the tool's item as kept; the option chosen, or null to ask.
		 * @type {((call: any, options: any[], tool: any) => string | null) | null}
		 */
		this.leaveGiven = null;
	}

	/** @type {import('@blog/agent-protocol/conversation.ts').ConversationItem[]} what was said, in order (its transcript's). */
	get items() {
		return this.#transcript.items;
	}

	/**
	 * A conversation of chats/, as it was left: shown, not going on until it is woken (AgentSessions.wake).
	 * @param {import('@blog/agent-protocol/conversation.ts').ConversationRecordRead} record
	 * @param {string | null} page
	 * @param {import('./telling.mjs').Tell} [tell]
	 */
	static kept(record, page, tell = plainTell) {
		const session = new AgentSession({ agent: record.agent, cwd: record.cwd, slug: record.slug ?? null, id: record.id, tell });
		session.shellSandbox = record.shellSandbox === true;
		session.state = 'saved';
		session.title = record.named ? (record.title ?? '') : titleFrom(record.title ?? '');
		session.named = record.named === true;
		session.aiTitled = !session.named && record.aiTitled === true;
		session.created = record.created;
		session.updated = record.updated ?? record.created;
		session.configOptions = record.configOptions ?? [];
		// The service it ran on (its name and id): woken on it again where the AI's services are each conversation's (Codex's).
		if (typeof record.serviceId === 'string' && record.serviceId) session.models = { id: record.serviceId, name: record.service ?? record.serviceId, ...(typeof record.serviceModel === 'string' && record.serviceModel ? { current: record.serviceModel } : {}) };
		// What was going when it was left (the RetainNote closed or gone mid-turn) is not going now.
		session.#transcript.reset(keptItems(record.items));
		session.#acpId = record.acpSessionId ?? null;
		session.#forgot = record.handoffPending === true;
		session.asides = Array.isArray(record.asides) ? record.asides : [];
		session.goal = goalOf(record);
		session.forkOrigin = forkOriginOf(record);
		session.delegatedFrom = delegatedFromOf(record);
		session.imported = record.imported;
		session.#queuedPrompts = Array.isArray(record.queuedPrompts) ? record.queuedPrompts : [];
		session.contextOverflow = record.contextOverflow ?? null;
		session.#queuePaused = Boolean(record.queuePaused);
		session.modelSwitchFailed = Boolean(record.modelSwitchFailed && session.#queuedPrompts.length);
		session.groupChat = record.groupChat ?? null;
		session.restarts = Array.isArray(record.restarts) ? record.restarts.filter(Number.isFinite) : [];
		session.page = page;
		session.madePage = true;
		// Kept before pages were added to turn by turn: all of it was written on it.
		session.pageThrough = record.pageThrough === undefined ? session.items.at(-1)?.id ?? null : record.pageThrough;
		session.#said = saidKey(session);
		return session;
	}

	/** What the list says of a conversation of chats/ not read back. */
	static summaryOf(record) {
		return summaryOf(record);
	}

	summary() {
		return liveConversationSummary(this, {
			title: this.#title() || titleFrom(this.goal?.objective ?? ''),
			configOptions: this.#shownOptions(),
			service: this.models?.name ?? null,
			shellSandbox: this.shellSandbox,
			serviceId: this.models?.id ?? null,
			canSteer: this.#here !== null || this.#steering,
			seesPictures: this.#seesPictures,
		});
	}

	/** An agent update may wait. Never implicitly answer an outstanding prompt
	 * by restarting the host, even if the conversation already looks idle. */
	canReplaceHost() {
		return (this.state === 'idle' || ASLEEP.has(this.state)) && !this.#asked.size
			&& !this.pendingModel && !this.#delivering && !this.#queuedPrompts.length;
	}

	/**
	 * Gone on with by another agent (asleep: AgentSessions.wake starts it): a session of its own, told where what was
	 * said before is.
	 */
	handTo(agent) {
		this.forgetNativeSession();
		this.agent = { id: agent.id, name: agent.name };
		this.configOptions = [];
	}

	/** Continue the RetainNote conversation in a fresh native session on the next wake. */
	forgetNativeSession() {
		if (!ASLEEP.has(this.state)) throw Object.assign(new Error(t('它还在做事：等它做完再换')), { statusCode: 409 });
		this.#acpId = null;
	}

	/** A fresh native session still needs the previous conversation handed over. */
	get handoffPending() {
		return this.#forgot;
	}

	/** The items since the last put on its page. */
	unwritten() {
		const from = this.pageThrough ? this.items.findIndex((item) => item.id === this.pageThrough) + 1 : 0;
		return this.items.slice(from);
	}

	/** Its page has what was said up to the item `id`: its followers told (a page open in the editor reads it again). */
	pageWrote(id) {
		this.pageThrough = id;
		this.#events.session(this.summary());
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
		this.#events.session(this.summary(), true);
	}

	/** The title its agent gave it, or (Codex gives none) the start of what the author said first. */
	#title() {
		if (this.title) return this.title;
		return titleFrom(this.items.find((item) => item.kind === 'user')?.text ?? '');
	}

	/** It as kept in chats/ (chat-store.mjs): leave still asked, refused, as it will be once it is read back. */
	/** @returns {import('@blog/agent-protocol/conversation.ts').ConversationRecord} */
	record() {
		// Only when something new was said: opening it, waking it, choosing its model must not move it in the list.
		const said = saidKey(this);
		if (said !== this.#said) {
			this.#said = said;
			this.updated = new Date().toISOString();
		}
		const items = this.items.map((item) => (item.kind === 'permission' && !item.chosen ? { ...item, chosen: 'cancelled' } : item));
		return persistentConversationRecord({
			id: this.id,
			agent: this.agent,
			acpSessionId: this.#acpId,
			handoffPending: this.#forgot ? true : undefined,
			cwd: this.cwd,
			slug: this.slug,
			title: this.#title(),
			created: this.created,
			updated: this.updated,
			service: this.models?.name ?? null,
			...(this.models?.id ? { serviceId: this.models.id } : {}),
			...(this.models?.id && this.#serviceModel() ? { serviceModel: this.#serviceModel() } : {}),
			shellSandbox: this.shellSandbox,
			configOptions: this.configOptions,
			items,
			pageThrough: this.pageThrough,
			named: this.named,
			aiTitled: this.aiTitled,
			asides: this.asides,
			goal: this.goal,
			forkOrigin: this.forkOrigin,
			delegatedFrom: this.delegatedFrom,
			groupChat: this.groupChat,
			restarts: this.restarts,
			imported: this.imported,
			queuedPrompts: this.#queuedPrompts,
			...(this.contextOverflow ? { contextOverflow: this.contextOverflow } : {}),
			...(this.#queuePaused && this.#queuedPrompts.length ? { queuePaused: true } : {}),
			// A restart loses the live ACP switch. Require an explicit send instead of draining on the old model.
			...(this.#queuedPrompts.length && (this.pendingModel || this.modelSwitchFailed) ? { modelSwitchFailed: true } : {}),
		});
	}

	/** Prompts waiting to be sent after the active turn. */
	get queuedPrompts() {
		return this.#queuedPrompts.map(({ id, text, createdAt, delivery }) => ({ id, text, createdAt, delivery }));
	}

	/**
	 * Accepts a prompt for delivery after the active turn, returning its stable queue ID.
	 * @param {string} text
	 * @param {import('./telling.mjs').PromptContext} context
	 * @param {{ pictures?: string[], files?: string[], quotes?: string[], pastes?: string[] }} with_
	 * @param {{ desktop?: boolean }} source
	 */
	queuePrompt(text, context = {}, with_ = {}, { desktop = false } = {}) {
		if (this.state !== 'running' && this.state !== 'starting') throw Object.assign(new Error(t('对话现在没有正在进行的一轮，直接发送即可')), { statusCode: 409 });
		const pastes = Array.isArray(with_?.pastes) ? with_.pastes : [];
		if (!context || typeof context !== 'object' || Array.isArray(context)) throw Object.assign(new Error(t('排队消息的上下文格式无效')), { statusCode: 400 });
		const hasAttachment = picturePathsOf(this.page, with_?.pictures).length || filesOf(this.page, with_?.files).length;
		if (typeof text !== 'string' || (!text.trim() && !hasAttachment && !pastes.some((paste) => typeof paste === 'string' && paste.trim()))) {
			throw Object.assign(new Error(t('要说点什么')), { statusCode: 400 });
		}
		if (this.#queuedPrompts.length >= PROMPT_QUEUE_LIMIT) throw Object.assign(new Error(t('排队消息已满，请等当前消息发出后再添加')), { statusCode: 429 });
		let payload;
		try {
			payload = JSON.parse(JSON.stringify({
				text,
				context,
				with: {
					pictures: Array.isArray(with_?.pictures) ? with_.pictures.filter((value) => typeof value === 'string') : [],
					files: Array.isArray(with_?.files) ? with_.files.filter((value) => typeof value === 'string') : [],
					quotes: Array.isArray(with_?.quotes) ? with_.quotes.filter((value) => typeof value === 'string') : [],
					pastes: Array.isArray(with_?.pastes) ? with_.pastes.filter((value) => typeof value === 'string') : [],
				},
			}));
		} catch {
			throw Object.assign(new Error(t('排队消息必须是可保存的文本和上下文')), { statusCode: 400 });
		}
		const size = Buffer.byteLength(JSON.stringify(payload));
		if (size > PROMPT_QUEUE_BYTES || Buffer.byteLength(JSON.stringify(this.#queuedPrompts)) + size > PROMPT_QUEUE_TOTAL_BYTES) {
			throw Object.assign(new Error(t('排队消息太大，请减少附件或粘贴内容')), { statusCode: 413 });
		}
		const entry = { id: randomUUID(), createdAt: Date.now(), delivery: 'pending', desktop, ...payload };
		this.#queuedPrompts.push(entry);
		this.#events.session(this.summary());
		return { id: entry.id, pendingCount: this.#queuedPrompts.length };
	}

	/** Removes a prompt that has not started yet. */
	cancelQueuedPrompt(id) {
		const index = this.#queuedPrompts.findIndex((entry) => entry.id === id);
		if (index < 0) return false;
		this.#queuedPrompts.splice(index, 1);
		if (!this.#queuedPrompts.length) this.#queuePaused = false;
		this.#events.session(this.summary());
		return true;
	}

	/** Starts the oldest queued prompt after a restart or when explicitly resumed. */
	async resumeQueuedPrompts() {
		if (this.state !== 'idle') throw Object.assign(new Error(t('等当前这一轮结束后再继续排队消息')), { statusCode: 409 });
		return this.#drainQueuedPrompt({ explicit: true });
	}

	async #drainQueuedPrompt({ explicit = false } = {}) {
		if (this.#delivering || this.pendingModel || ((this.#queuePaused || this.contextOverflow || this.modelSwitchFailed) && !explicit)) return false;
		if (this.state !== 'idle' || !this.#queuedPrompts.length) return false;
		const entry = this.#queuedPrompts[0];
		if (entry.delivery === 'outcome-unknown' && !explicit) return false;
		this.#delivering = true;
		entry.delivery = 'outcome-unknown';
		this.#events.session(this.summary());
		try {
			await this.prepareQueuedPrompt?.();
		} catch (error) {
			this.#add({ kind: 'error', id: randomUUID(), message: t('排队消息状态没能写入磁盘，因此没有发送：{error}', { error: error instanceof Error ? error.message : String(error) }) });
			return false;
		} finally {
			this.#delivering = false;
		}
		if (this.#queuedPrompts[0] !== entry || this.state !== 'idle' || this.pendingModel) return false;
		try {
			this.prompt(entry.text, entry.context, entry.with);
			this.#queuePaused = false;
		} catch (error) {
			this.#add({ kind: 'error', id: randomUUID(), message: t('排队消息没能发送：{error}', { error: error instanceof Error ? error.message : String(error) }) });
			this.#setState('idle');
			return false;
		}
		this.#queuedPrompts.shift();
		this.#events.session(this.summary());
		this.queuedPromptStarted?.(entry.desktop);
		void Promise.resolve(this.prepareQueuedPrompt?.()).catch(() => {});
		return true;
	}

	#clearQueuedPrompts() {
		if (!this.#queuedPrompts.length) return 0;
		const count = this.#queuedPrompts.length;
		this.#queuedPrompts = [];
		this.#queuePaused = false;
		this.#events.session(this.summary());
		this.#add({ kind: 'notice', id: randomUUID(), severity: 'warning', title: t('排队消息已清除'), description: t('停止当前一轮时，已清除 {count} 条尚未发送的排队消息。', { count }) });
		return count;
	}

	/**
	 * Its goal set, paused, gone on with or cleared (/goal: goal.mjs goalAfter); told its agent from the next thing said.
	 * @param {import('./goal.mjs').GoalCommand} command
	 */
	setGoal(command) {
		this.goal = goalAfter(this.goal, command);
		this.#events.session(this.summary());
		return this.summary();
	}

	/**
	 * Its options as the page shows them: on another service, the models are that service's (Claude Code's tiers are
	 * all it was told of: the main model for the default, opus and sonnet, the fast one for haiku; `choices`: the models
	 * a service offers, as Codex's are given), not the AI's own.
	 */
	#shownOptions() {
		if (!this.models || (!this.models.main && !this.models.provider && !this.models.choices)) return this.configOptions;
		const { main, fast, provider, providers = [provider], choices } = this.models;
		return this.configOptions.map((option) => {
			if (option.category !== 'model' || option.type !== 'select') return option;
			// The service's own models (a service of 设置 › AI › 服务): those it offers, in place of the AI's; the one it was
			// started with while the AI's option names another (Claude Code's `default`).
			if (Array.isArray(choices)) return { ...option, options: choices, currentValue: this.#serviceModel() ?? option.currentValue };
			if (provider) return { ...option, options: modelChoices(option).filter((choice) => providers.some((id) => ofProvider(choice.value, id))) };
			const options = [{ value: 'default', name: main }, ...(fast && fast !== main ? [{ value: 'haiku', name: t('{fast}（快）', { fast }) }] : [])];
			return { ...option, options, currentValue: option.currentValue === 'haiku' && options.length > 1 ? 'haiku' : 'default' };
		});
	}

	/**
	 * The model of the service it runs on, as its AI's model option names it: the option's when it is one of the
	 * service's (an AI that changes it itself), else the one it was started with.
	 */
	#serviceModel() {
		const value = this.configOptions.find((option) => option.category === 'model' && option.type === 'select')?.currentValue;
		const choices = this.models?.choices;
		if (typeof value === 'string' && Array.isArray(choices) && choices.some((choice) => choice.value === value)) return value;
		return typeof this.models?.current === 'string' ? this.models.current : null;
	}

	/**
	 * Follows the conversation: told it whole at once, then each change, each with its cursor. Returns how to stop.
	 * `since`: the cursor of the last event a follower had before it lost its connection; told only what it missed then,
	 * and `resumed`, when those are all still kept (conversation-events.ts), else whole again.
	 * @param {import('./conversation-events.ts').ConversationListener} listener
	 * `features`: what the follower takes beyond that (conversation-events.ts's Features).
	 * @param {{ since?: string | null, features?: import('./conversation-events.ts').Features }} [options]
	 */
	subscribe(listener, { since = null, features = {} } = {}) {
		return this.#events.subscribe(listener, this.summary(), this.items, this.asides, { since, features });
	}

	/**
	 * The page of its items before the one with the id `before` (the latest without it), long tool outputs as digests if
	 * `digests` (conversation-pages.ts); null if there is no such item.
	 * @param {string | null} before
	 * @param {{ digests?: boolean }} [options]
	 */
	pageBefore(before, { digests = false } = {}) {
		return pageBefore(this.items, before, { digests });
	}

	/**
	 * Starts its adapter and a session of the agent's; `again`: the session it had loaded instead (a new one if that
	 * cannot be, the agent then told where what was said is); `inProcess`: how pi is served in this process, if it is.
	 * @param {string[]} argv
	 * @param {Record<string, string>} env
	 * @param {{ again?: boolean, inProcess?: InProcess | null, signal?: AbortSignal, runtimeRequirements?: { nodeRequired?: string, uvRequired?: string }, startupTiming?: ((event: { traceId: string, agentId: string, stage: string, durationMs: number, outcome: string }) => void) | null }} [options]
	 */
	async open(argv, env, { again = false, inProcess = null, signal, runtimeRequirements = this.#runtimeRequirements, startupTiming = null } = {}) {
		signal?.throwIfAborted();
		if (!argv.length) throw Object.assign(new Error(t('{name} 没有 ACP 命令', { name: this.agent.name })), { statusCode: 400 });
		const startupBegan = performance.now();
		let currentStartupStage = 'transport_setup';
		let currentStageBegan = startupBegan;
		const beginStartupStage = (stage) => {
			currentStartupStage = stage;
			return currentStageBegan = performance.now();
		};
		this.#startupTiming = typeof startupTiming === 'function' ? startupTiming : null;
		this.#startupTraceId = this.#startupTiming ? randomUUID() : null;
		this.#measureFirstPrompt = Boolean(this.#startupTiming);
		if (again) {
			this.error = '';
			this.#stderr = '';
			this.#setState('starting');
		}
		// A new adapter says what the conversation cost from nothing.
		this.#meter.restart();
		const sessionUpdates = { ready: false, sessionId: null, pending: [] };
		const app = client({ name: 'retainnote' })
			.onNotification('session/update', ({ params }) => {
				const event = { sessionId: params.sessionId, update: params.update, replaying: this.#replaying };
				if (!sessionUpdates.ready) {
					sessionUpdates.pending.push(event);
					return;
				}
				if (event.sessionId === sessionUpdates.sessionId) this.#update(event.update, event.replaying);
			})
			.onRequest('session/request_permission', ({ params, signal }) => this.#askLeave(params, signal))
			.onRequest('elicitation/create', ({ params, signal }) => this.#askForm(params, signal));
		/** Resolves when its adapter ends (with why, if it failed); pi in this process never does. */
		let exited;
		if (inProcess && servedHere(argv)) {
			// The project's pi-acp: pi in this process instead, no process started.
			const began = beginStartupStage('in_process_connect');
			const pi = await inProcess(env, { shellSandbox: this.shellSandbox });
			if (signal?.aborted) {
				pi.stop();
				signal.throwIfAborted();
			}
			this.#child = null;
			this.#here = pi.stop;
			exited = new Promise(() => {});
			this.#connection = app.connect(pi.stream);
			this.#reportStartupTiming('in_process_connect', began, 'ok');
		} else {
			const preflightBegan = beginStartupStage('runtime_preflight');
			const issues = await preflightAgent(argv, env, runtimeRequirements, { cwd: this.cwd });
			signal?.throwIfAborted();
			for (const issue of issues) {
				const description = issue.kind === 'agent-missing'
					? t('当前 PATH 中找不到 {command}；RetainNote 仍会尝试启动，请检查 Agent 是否已安装。', { command: issue.command })
					: issue.kind === 'runtime-missing'
						? t('这个 Agent 要求 {runtime} {required}，但当前 PATH 中找不到 {runtime}。', { runtime: issue.runtime, required: issue.required })
						: t('当前 {runtime} 版本是 {actual}，这个 Agent 要求 {required} 或更新版本。', { runtime: issue.runtime, actual: issue.actual, required: issue.required });
				this.#add({ kind: 'notice', id: randomUUID(), severity: 'warning', title: t('Agent 运行环境检查'), description });
			}
			this.#reportStartupTiming('runtime_preflight', preflightBegan, 'ok');
			const spawnBegan = beginStartupStage('spawn_and_connect');
			const spawnOptions = { cwd: this.cwd, env, stdio: ['pipe', 'pipe', 'pipe'], detached: true, windowsHide: true };
			const program = await resolveExecutable(argv[0], env, { cwd: this.cwd }) ?? argv[0];
			const child = spawnProgram(program, argv.slice(1), spawnOptions);
			this.#child = child;
			if (child.pid) this.#forget = endWithServer(child.pid);
			child.stderr.setEncoding('utf8');
			child.stderr.on('data', (text) => {
				this.#stderr = (this.#stderr + text).slice(-STDERR_KEPT);
			});
			for (const stream of [child.stdin, child.stdout, child.stderr]) stream.on('error', () => {});
			exited = new Promise((resolve) => {
				child.on('error', (error) => resolve(error));
				const done = (code, signal) => resolve(code === 0 || signal === 'SIGTERM' ? null : new Error(t('退出码 {code}', { code: code ?? signal })));
				child.on('close', done);
				// Windows: a killed tree can leave stdio pipes held, so `close` may never fire; `exit` settles it there.
				if (process.platform === 'win32') child.on('exit', done);
			});
			// An adapter of before (gone on with in another) ends unheeded.
			void exited.then((error) => this.#child === child && this.#ended(error));
			this.#connection = app.connect(ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout)));
			this.#reportStartupTiming('spawn_and_connect', spawnBegan, 'started');
		}
		// What was chosen of its options (model, effort, mode…) before it was stopped: chosen again once it is started.
		const chosen = again ? this.configOptions : [];
		try {
			const agent = this.#connection.agent;
			const opening = (async () => {
				// Questions it asks (Claude Code's AskUserQuestion) as forms in the conversation; notices, and its context
				// compacted, as lines of their own.
				const initializeBegan = beginStartupStage('initialize');
				const begun = await agent.request('initialize', { protocolVersion: PROTOCOL_VERSION, clientCapabilities: clientCapabilities(this.agent.id) });
				this.#reportStartupTiming('initialize', initializeBegan, 'ok');
				this.#steering = begun._meta?.steering?.supported === true;
				this.#seesPictures = begun.agentCapabilities?.promptCapabilities?.image === true;
				if (again) {
					const recoveryBegan = beginStartupStage('session_recovery');
					const before = await this.#loadAgain(agent, begun.agentCapabilities ?? {});
					this.#reportStartupTiming('session_recovery', recoveryBegan, before ? 'restored' : 'new_session_fallback');
					if (before) return before;
				}
				if (again && this.items.length) this.#forgot = true;
				this.#memoryTold = null;
				this.#citeTold = false;
				this.#openTold = null;
				const sessionBegan = beginStartupStage('session_new');
				const made = await agent.request('session/new', { cwd: this.cwd, mcpServers: this.mcpServers });
				this.#reportStartupTiming('session_new', sessionBegan, 'ok');
				return made;
			})();
			// An adapter that exits before it answers (not installed, not logged in) says so on stderr.
			const made = await Promise.race([opening, exited.then((error) => Promise.reject(error ?? new Error(t('提前退出了'))))]);
			this.#acpId = made.sessionId ?? this.#acpId;
			// What pi-acp says of pi when a session begins (its version, skills, extensions): not an answer.
			this.#prelude = made._meta?.piAcp?.startupInfo ?? null;
			this.configOptions = made.configOptions ?? [];
			this.modes = made.modes ?? null;
			sessionUpdates.sessionId = this.#acpId;
			sessionUpdates.ready = true;
			for (const event of sessionUpdates.pending) {
				if (event.sessionId === sessionUpdates.sessionId) this.#update(event.update, event.replaying);
			}
			sessionUpdates.pending = [];
			const configureBegan = beginStartupStage('session_configure');
			await this.#chooseAgain(agent, chosen);
			signal?.throwIfAborted();
			this.#reportStartupTiming('session_configure', configureBegan, 'ok');
			this.#setState('idle');
			this.#reportStartupTiming('startup_total', startupBegan, 'ready');
			if (this.#queuedPrompts.length) void this.#drainQueuedPrompt();
		} catch (error) {
			this.#reportStartupTiming(currentStartupStage, currentStageBegan, 'failed');
			this.#reportStartupTiming('startup_total', startupBegan, 'failed');
			signal?.throwIfAborted();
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
		const asked = { sessionId: this.#acpId, cwd: this.cwd, mcpServers: this.mcpServers };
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
		if (!option || ofProvider(option.currentValue, provider)) return;
		const first = modelChoices(option).find((choice) => ofProvider(choice.value, provider));
		if (first) await this.configure(option.id, first.value).catch(() => {});
	}

	/**
	 * Tells the agent `text`, with what the host adds of where the author is (`context`: the article open, the lines
	 * selected in it, the articles named with @, each by its file; said as its `tell` says); resolves when it has begun,
	 * the turn going on by itself. The conversation shows what the author said, and the context as what it names.
	 * @param {string} text
	 * @param {import('./telling.mjs').PromptContext} [context]
	 * @param {{ pictures?: string[], files?: string[], quotes?: string[], pastes?: string[], via?: string | null, rewind?: { item: string, version: string, tail: string } }} [with_] pictures sent with it
	 *   (keepPicture's paths), files given with it (keepFile's), what was quoted of the conversation (Markdown), put
	 *   before it, and what was pasted at length, after it; `via`: where the author said it, when not in the RetainNote
	 *   (`qq`: from the phone, notify/assistant.mjs), kept with what was said
	 */
	prompt(text, context = {}, { pictures = [], files = [], quotes = [], pastes = [], via = null, rewind } = {}) {
		if (this.pendingModel && this.state === 'idle') throw Object.assign(new Error(t('正在切换下轮模型，请稍候')), { statusCode: 409 });
		if (this.state !== 'idle') throw Object.assign(new Error(this.state === 'running' ? t('它还在做上一件事：等它做完，或者先停下') : t('这个对话已经结束了')), { statusCode: 409 });
		if (typeof text !== 'string') throw Object.assign(new Error(t('要说点什么')), { statusCode: 400 });
		const named = {
			article: context.article?.title ?? null,
			selection: context.selection ? lineRange(context.selection) : null,
			...(context.selection ? {
				selectionText: context.selection.text.slice(0, SELECTION_PREVIEW_MAX),
				...(context.selection.text.length > SELECTION_PREVIEW_MAX ? { selectionTextCut: true } : {}),
			} : {}),
			mentions: (context.mentions ?? []).map((mention) => mention.title),
			// Which articles they are, for the panel to open them.
			articleSlug: context.article?.slug ?? null,
			mentionSlugs: (context.mentions ?? []).map((mention) => mention.slug ?? ''),
			...(context.widgets?.length ? { widgets: context.widgets.map((widget) => widget.title) } : {}),
		};
		let shown = picturesOf(this.page, pictures);
		// The agent runs on this machine and reads files: what it is given is a file it is told of, a picture too when it
		// takes none (it can still work on it, with a program).
		const attached = filesOf(this.page, files);
		if (!text.trim() && !shown.length && !attached.length && !pastes.some((paste) => typeof paste === 'string' && paste.trim())) {
			throw Object.assign(new Error(t('要说点什么')), { statusCode: 400 });
		}
		if (shown.length && this.#seesPictures === false) {
			attached.push(...shown.map((picture) => picture.path));
			shown = [];
		}
		const quoted = quotes.filter((quote) => typeof quote === 'string' && quote.trim()).map((quote) => quote.trim());
		const pasted = pastes.filter((paste) => typeof paste === 'string' && paste.trim());
		const said = saidWhole({ text, quotes: quoted, pastes: pasted });
		// All input and attachment validation has succeeded. No await between the final compare, truncation and prompt.
		if (rewind) {
			this.#drop(this.items.slice(this.#rewindIndex(rewind)));
			this.#forgot = this.items.length > 0;
		}
		// A slash command (/compact) as it is: what the RetainNote adds after it would be taken for its arguments.
		const command = /^\/\S/u.test(text) && !quoted.length && !pasted.length && !shown.length && !attached.length;
		if (!command || !/^\/compact(?:\s|$)/iu.test(text)) this.contextOverflow = null;
		// What other AIs said of its answers since it was last told (让另一个 AI 看看), told with this, once.
		const opinions = command ? [] : this.#opinions();
		if (opinions.length) named.opinions = opinions.map((opinion) => opinion.by);
		// Running before what was said is added: a turn is put on the page once it is over, not as it begins.
		this.modelSwitchFailed = false;
		this.#setState('running');
		// Gone on with by an agent that does not remember it (another AI, or its own session not loaded again): its gist,
		// from what was said before this (handoff.mjs).
		const handoff = this.#forgot && !command ? handoffOf(this.items, this.page ? relative(this.cwd, this.page) : '') : '';
		const asked = { kind: 'user', id: randomUUID(), text, context: command ? { article: null, selection: null, mentions: [] } : named, ...(quoted.length ? { quotes: quoted } : {}), ...(pasted.length ? { pastes: pasted } : {}), ...(shown.length ? { pictures: shown.map((picture) => picture.path) } : {}), ...(attached.length ? { files: attached } : {}), ...(typeof via === 'string' && via ? { via } : {}), turn: this.#turnBegins() };
		this.#add(asked);
		const where = command ? {} : { ...context, ...(attached.length ? { files: attached } : {}), ...(opinions.length ? { opinions } : {}), ...(handoff ? { handoff } : this.#forgot && this.page ? { history: relative(this.cwd, this.page) } : {}), ...(this.goal ? { goal: this.goal } : {}) };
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
					// The page open, likewise: told once, again when another is (or the same after none was).
					if (!this.#here) {
						const open = told.open?.path ?? null;
						if (open && open === this.#openTold) delete told.open;
						this.#openTold = open;
					}
					const text = withContext(said, told, this.#here ? 'message' : 'all', this.tell);
					const prompt = text ? [{ type: /** @type {const} */ ('text'), text }, ...images] : images;
					return this.#requestPrompt({ sessionId: this.#acpId, prompt, ...(this.#here ? { _meta: { retainnoteContext: this.tell.context(told, 'standing') } } : {}) });
				},
				before,
			),
			context.open?.slug,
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
			const workspace = this.#workspace();
			[this.#turnFrom, this.#workspaceFrom] = await Promise.all([
				this.checkpoints ? this.checkpoints.take().catch(() => null) : null,
				workspace ? workspace.take().catch(() => null) : null,
			]);
			if (this.#turnFrom && asked && this.#transcript.has(asked.id)) this.#put({ ...this.#transcript.get(asked.id), checkpoint: this.#turnFrom, ...(this.#workspaceFrom ? { workspaceCheckpoint: this.#workspaceFrom } : {}) }, true);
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
	#changed(openSlug = undefined) {
		const from = this.#turnFrom;
		const workspaceFrom = this.#workspaceFrom;
		this.#turnFrom = null;
		this.#workspaceFrom = null;
		const after = this.items.at(-1)?.id ?? null;
		// A missing snapshot must not inherit the previous turn's evidence.
		if (!from || !this.checkpoints) {
			this.#listing = Promise.resolve(null);
			return;
		}
		const workspace = workspaceFrom ? this.#workspace() : null;
		this.#listing = (async () => {
			try {
				// Its own folder's too, if kept: not listed if that fails, the notes' all the same.
				const [to, kept] = await Promise.all([
					this.checkpoints.take(),
					workspace
						? workspace.take().then(async (wTo) => ({ from: workspaceFrom, to: wTo, files: await workspace.changes(workspaceFrom, wTo), undone: [] }), () => null)
						: null,
				]);
				const files = await this.checkpoints.changes(from, to);
				if (files.length || kept?.files.length) this.#addAfter(after, { kind: 'changes', id: randomUUID(), from, to, files, undone: [], ...(kept?.files.length ? { workspace: kept } : {}) });
				// Keep the unpinned open page local to this check. It isn't an attachment in the saved transcript.
				return { from, to, files, ...(openSlug ? { openSlug } : {}) };
			} catch {
				return null;
			}
		})();
	}

	/** Its working folder's snapshots (turn-checkpoints.mjs), when it is one kept (a conversation's own folder). */
	#workspace() {
		return this.workspaceCheckpointsOf?.(this.cwd) ?? null;
	}

	/** Capture this promise at turn end. A successful empty diff is distinct from unavailable snapshots. */
	changesListed() {
		return this.#listing;
	}

	/**
	 * The last turn, gone wrong or stopped, gone on with where it was (重试, 继续): what said so taken away (the error, the
	 * notices of tries, the stop), the agent asked to finish it, nothing said again. pi in this process leaves its broken
	 * answer out and is told so in a message of its own (`_retainnote/again`); another agent is told so in words.
	 */
	again({ why = null } = {}) {
		if (this.pendingModel && this.state === 'idle') throw Object.assign(new Error(t('正在切换下轮模型，请稍候')), { statusCode: 409 });
		if (this.state !== 'idle') throw Object.assign(new Error(this.state === 'running' ? t('它还在做：等它做完，或者先停下') : t('这个对话已经结束了')), { statusCode: 409 });
		const asked = this.items.findLastIndex((item) => item.kind === 'user' && !item.steer);
		if (asked < 0) throw Object.assign(new Error(t('还没有说过什么')), { statusCode: 400 });
		// How long it had worked so far (up to its end, or, cut off by RetainNote going away, its last step).
		const worked = workedBefore(this.items[asked].turn, this.items.slice(asked + 1));
		// What said it went wrong after it (what it changed meanwhile stays listed).
		this.#drop(goneWrongAfter(this.items, asked));
		// Begun again (from now), what it used before kept to be added to, how long it had worked kept to be added to
		// (the capsule's time is the whole turn's, not only since: 2026-12-03, 「34 步 · 35 秒」 after a restart).
		const { endedAt: _endedAt, ended: _ended, ...before } = this.items[asked].turn ?? {};
		this.#put({ ...this.items[asked], turn: { ...before, ...this.#turnBegins(), ...(worked > 0 ? { worked } : {}) } }, true);
		// Gone on with on its own (RetainNote restarted, its usage limit reset): said so in the conversation.
		const notice = goOnNotice(why);
		if (notice) this.#add({ kind: 'notice', id: randomUUID(), ...notice });
		const { told, plain } = goOnWords(why);
		this.#setState('running');
		// Gone on with by an agent that does not remember it (another AI chosen to try it again): what was asked told it
		// again, with the gist of what came before (handoff.mjs), as a first thing said to it is.
		if (this.#forgot) {
			const last = this.items[asked];
			const handoff = handoffOf(this.items.slice(0, asked), this.page ? relative(this.cwd, this.page) : '');
			const said = saidWhole({ text: last.text, quotes: last.quotes ?? [], pastes: last.pastes ?? [] });
			this.#forgot = false;
			return this.#follow(this.#kept(null, () => {
				const pictures = picturesOf(this.page, [...(last.pictures ?? []), ...(last.files ?? [])]);
				const files = filesOf(this.page, last.files);
				if (this.#seesPictures === false) files.push(...pictures.map(({ path }) => path));
				const images = this.#seesPictures === false ? [] : pictures.map(({ data, mimeType }) => ({ type: /** @type {const} */ ('image'), data, mimeType }));
				const text = withContext(why === 'restart' ? afterRestartSaid(said) : said, { handoff, files, ...(this.goal ? { goal: this.goal } : {}) }, 'all', this.tell);
				const prompt = text ? [{ type: /** @type {const} */ ('text'), text }, ...images] : images;
				return this.#requestPrompt({ sessionId: this.#acpId, prompt });
			}));
		}
		this.#follow(
			this.#kept(null, () =>
				this.#here
					? this.#connection.agent.request('_retainnote/again', { sessionId: this.#acpId, ...(plain ? {} : { text: told }) })
					: this.#connection.agent.request('session/prompt', { sessionId: this.#acpId, prompt: [{ type: 'text', text: told }] }),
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
		/** @type {{ restored: string[] } | null} */
		let workspacePut = null;
		if (files && this.checkpoints) {
			const changes = since.filter((entry) => entry.kind === 'changes');
			const paths = [...new Set(changes.flatMap((entry) => entry.files.map((file) => file.path)))];
			const from = said.checkpoint ?? changes[0]?.from;
			if (paths.length && from) put = await this.checkpoints.restore(from, paths);
			// Its own folder's too, as it was then.
			const workspace = this.#workspace();
			const inWorkspace = changes.filter((entry) => entry.workspace?.files.length);
			const workspacePaths = [...new Set(inWorkspace.flatMap((entry) => entry.workspace.files.map((file) => file.path)))];
			const workspaceFrom = said.workspaceCheckpoint ?? inWorkspace[0]?.workspace.from;
			if (workspace && workspacePaths.length && workspaceFrom) {
				const done = await workspace.restore(workspaceFrom, workspacePaths);
				workspacePut = { restored: done.restored };
				put = { ...put, failed: [...put.failed, ...done.failed.map((entry) => ({ ...entry, where: 'workspace' }))] };
			}
		}
		const keep = this.items.slice(0, at).filter((entry) => entry.kind === 'user').length;
		this.#drop(since);
		let wentBack = false;
		if (this.state === 'idle' && this.#here) {
			const done = await this.#connection.agent.request('_retainnote/rewind', { sessionId: this.#acpId, keep, text: said.text }).catch(() => null);
			wentBack = done?.done === true;
		}
		if (!wentBack) {
			this.sleep();
			this.#acpId = null;
			this.#forgot = false;
		}
		this.#events.session(this.summary());
		return { text: said.text, quotes: said.quotes ?? [], restored: put.restored, failed: put.failed, ...(workspacePut ? { workspace: workspacePut } : {}) };
	}

	/**
	 * What a turn changed put back (`paths`, or all of it), as it was before it (its `changes` item): those changed
	 * again since are named first, not put back, unless `force`. `workspace`: those of its own folder's (the item's
	 * `workspace`) to put back; with `paths` null and none given, all of both.
	 * @param {string} item
	 * @param {string[] | null} [paths]
	 * @param {{ force?: boolean, workspace?: string[] | null }} [options]
	 */
	async undo(item, paths = null, { force = false, workspace: workspacePaths = null } = {}) {
		const changes = this.#transcript.get(item);
		if (changes?.kind !== 'changes' || !this.checkpoints) throw Object.assign(new Error(t('没有这些改动')), { statusCode: 404 });
		if (this.state === 'running' || this.state === 'starting') throw Object.assign(new Error(t('它还在做事：等它做完，或者先停下')), { statusCode: 409 });
		const all = paths === null && workspacePaths === null;
		const undone = new Set(changes.undone ?? []);
		const listed = new Set(changes.files.map((file) => file.path));
		const wanted = (all ? [...listed] : (paths ?? [])).filter((path) => listed.has(path) && !undone.has(path));
		// Its own folder's: only when it listed some (and that folder is still kept).
		const kept = changes.workspace?.files.length ? changes.workspace : null;
		const workspace = kept ? this.#workspace() : null;
		if (kept && !workspace && workspacePaths?.length) throw Object.assign(new Error(t('对话文件夹的改动没有留底')), { statusCode: 404 });
		const workspaceUndone = new Set(kept?.undone ?? []);
		const workspaceListed = new Set(kept?.files.map((file) => file.path) ?? []);
		const workspaceWanted = workspace ? (all ? [...workspaceListed] : (workspacePaths ?? [])).filter((path) => workspaceListed.has(path) && !workspaceUndone.has(path)) : [];
		if (!force) {
			const [since, workspaceSince] = await Promise.all([
				wanted.length ? this.checkpoints.changedSince(changes.to, wanted) : [],
				workspaceWanted.length ? workspace.changedSince(kept.to, workspaceWanted) : [],
			]);
			if (since.length || workspaceSince.length) return { changedSince: since, restored: [], failed: [], ...(kept ? { workspace: { changedSince: workspaceSince, restored: [] } } : {}) };
		}
		const put = wanted.length || !kept ? await this.checkpoints.restore(changes.from, wanted) : { restored: [], failed: [] };
		const workspacePut = workspaceWanted.length ? await workspace.restore(kept.from, workspaceWanted) : { restored: [], failed: [] };
		const now = this.#transcript.get(item);
		this.#put({ ...now, undone: [...undone, ...put.restored], ...(kept ? { workspace: { ...now.workspace, undone: [...workspaceUndone, ...workspacePut.restored] } } : {}) }, true);
		return {
			changedSince: [],
			restored: put.restored,
			failed: [...put.failed, ...workspacePut.failed.map((entry) => ({ ...entry, where: 'workspace' }))],
			...(kept ? { workspace: { changedSince: [], restored: workspacePut.restored } } : {}),
		};
	}

	/**
	 * A file a turn changed, before and after it (text; null where it was not, or is not text); `where` 'workspace': one
	 * of its own folder's.
	 */
	async changeOf(item, path, { where = 'notes' } = {}) {
		const changes = this.#transcript.get(item);
		if (where === 'workspace') {
			const workspace = changes?.kind === 'changes' && changes.workspace?.files.some((file) => file.path === path) ? this.#workspace() : null;
			if (!workspace) throw Object.assign(new Error(t('没有这些改动')), { statusCode: 404 });
			return workspace.texts(changes.workspace.from, changes.workspace.to, path);
		}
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
		if (!this.#transcript.has(item.id)) throw Object.assign(new Error(t('没有这一条')), { statusCode: 404 });
		this.#put(item, true);
	}

	/** Room scheduler state, published to conversation followers and saved with the room. */
	setGroupChat(groupChat) {
		this.groupChat = groupChat ? structuredClone(groupChat) : null;
		this.#events.session(this.summary());
	}

	/** Sets the visible state while an external group scheduler owns this conversation's turns. */
	setExternalState(state) {
		if (!['idle', 'running'].includes(state)) throw new TypeError('External conversation state must be idle or running');
		if (this.state === 'running' && state === 'running') return;
		this.state = state;
		this.#events.session(this.summary());
	}

	removeItem(id) {
		const item = this.#transcript.get(id);
		if (item) this.#drop([item]);
	}

	/** The item with this id (none: undefined). */
	item(id) {
		return this.#transcript.get(id);
	}

	/**
	 * What other AIs said of its answers (asides of `kind` opinion) not yet told it: each who looked, the start of the
	 * answer looked at, and the questions and answers since; marked told.
	 * @returns {Array<{ by: string, answer: string, turns: Array<{ question: string, answer: string }> }>}
	 */
	#opinions() {
		const found = [];
		for (const aside of this.asides) {
			if (aside.kind !== 'opinion') continue;
			const turns = aside.turns.slice(aside.told ?? 0).filter((turn) => turn.answer.trim());
			if (!turns.length) continue;
			const answer = this.items.find((item) => item.id === aside.item)?.text?.trim() ?? '';
			const by = [aside.by?.agent, aside.by?.model].filter(Boolean).join(' · ') || t('另一个 AI');
			found.push({ by, answer: answer.length > 120 ? `${answer.slice(0, 120)}…` : answer, turns: turns.map(({ question, answer: said }) => ({ question, answer: said })) });
			this.keepAside({ ...aside, told: aside.turns.length });
		}
		return found;
	}

	/** A 问问 asked beside it, kept with it as it now is (asked again: in its place); followers told. */
	keepAside(aside) {
		const at = this.asides.findIndex((entry) => entry.id === aside.id);
		this.asides = at >= 0 ? this.asides.map((entry, index) => (index === at ? aside : entry)) : [...this.asides, aside];
		this.#events.aside(aside);
	}

	/** Items taken out of the conversation (what said a turn went wrong, gone on with now); its page still had them up to before. */
	#drop(gone) {
		if (!gone.length) return;
		this.historyVersion = randomUUID();
		const ids = new Set(gone.map((item) => item.id));
		if (ids.has(this.contextOverflow)) this.contextOverflow = null;
		if (this.pageThrough && ids.has(this.pageThrough)) {
			const at = this.items.findIndex((item) => item.id === this.pageThrough);
			const kept = this.items.slice(0, at).findLast((item) => !ids.has(item.id));
			this.pageThrough = kept?.id ?? null;
		}
		this.#transcript.remove(ids);
		// What was asked beside the answers taken out goes with them.
		this.asides = this.asides.filter((aside) => !ids.has(aside.item));
		this.#events.gone([...ids]);
	}

	/**
	 * A turn begun: when, by which AI, with which model as chosen in the conversation (kept with what the author said, its
	 * `turn`); what it costs meanwhile counted from nothing.
	 * @returns {import('@blog/agent-protocol/conversation.ts').TurnRecord}
	 */
	#turnBegins() {
		this.#turnSpent = { cost: 0, currency: '' };
		const option = this.#shownOptions().find((entry) => entry.category === 'model' && entry.type === 'select');
		const value = option ? String(option.currentValue ?? '') : '';
		return { startedAt: Date.now(), agent: { id: this.agent.id, name: this.agent.name }, ...(value ? { model: { value, name: this.#modelName() || value } } : {}) };
	}

	/**
	 * The turn going on over (`ended`: done, stopped, failed): when, and what it used (`used`: what its agent said with
	 * its answer, UsageMeter.turnUsed; and what it cost meanwhile), kept with what the author said to begin it. Once.
	 */
	#turnEnds(ended, used = null) {
		const spent = this.#turnSpent;
		this.#turnSpent = null;
		const at = this.items.findLastIndex((item) => item.kind === 'user' && !item.steer);
		const asked = at < 0 ? null : this.items[at];
		if (!asked?.turn || asked.turn.endedAt) return;
		const usage = addTurnUsage(asked.turn.usage, used, spent);
		this.#put({ ...asked, turn: { ...asked.turn, endedAt: Date.now(), ended, ...(usage ? { usage } : {}) } }, true);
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
	#follow(turn, openSlug = undefined) {
		const turnNumber = ++this.#turns;
		// A delegated summary was authorized for a single model turn. Resuming it needs another explicit action.
		const resumeOnLimit = this.items.findLast((item) => item.kind === 'user' && !item.steer)?.via !== 'delegation-summary';
		void turn.then(
			(done) => {
				// Stopped by force meanwhile (#forceStop): over already.
				if (this.#turns !== turnNumber) return;
				this.#finishFirstResponseTiming(done.stopReason === 'cancelled' ? 'cancelled' : 'turn_complete');
				this.#settle();
				const used = this.#meter.turnUsed(done);
				const turn = this.items.slice(this.items.findLastIndex((item) => item.kind === 'user') + 1);
				// All it said was that its usage limit is reached (Claude Code says so as an answer): stopped by it.
				const answered = turn.filter((item) => item.kind === 'message').map((item) => item.text).join('\n').trim();
				const limit = done.stopReason === 'end_turn' && answered.length < 400 ? usageLimitOf(answered) : null;
				// Over: done, stopped (cancelled), or gone wrong (cut off by its tokens, refused, nothing said).
				this.#turnEnds(done.stopReason === 'cancelled' ? 'stopped' : done.stopReason !== 'end_turn' || !turn.length || limit ? 'failed' : 'done', used);
				if (done.stopReason === 'cancelled') this.#clearQueuedPrompts();
				if (limit) this.#add({ kind: 'error', id: randomUUID(), message: t('{name} 的额度用完了', { name: this.agent.name }), limit: { ...limit, auto: resumeOnLimit } });
				else if (done.stopReason !== 'end_turn') this.#add({ kind: 'stop', id: randomUUID(), reason: done.stopReason });
				// A turn over with nothing said or done: its service refused it (pi-acp says no more than that).
				else if (!turn.length) this.#add({ kind: 'error', id: randomUUID(), message: t('{name} 没有回答：可能是 API key 不对、模型用不了，或者连不上网络', { name: this.agent.name }) });
				// Over after thinking or running tools, nothing said: some models end so (all their output thinking).
				else if (!turn.some((item) => item.kind === 'message' && item.text.trim())) {
					this.#add({ kind: 'notice', id: randomUUID(), severity: 'warning', title: t('{name} 停下了，但没有说结论', { name: this.agent.name }), description: t('模型有时想完或做完就结束了这一轮。'), resume: true });
				}
				this.#changed(openSlug);
				this.#over();
				if (this.state === 'running') this.#setState('idle');
				// Told once it is over: what it does after (a suggestion put after the turn) comes after it.
				if (done.stopReason === 'end_turn' && turn.length && !limit) {
					try {
						this.afterTurn?.(this.items.slice(this.items.findLastIndex((item) => item.kind === 'user' && !item.steer)));
					} catch {
						// The host's: the conversation goes on.
					}
				}
				void this.#afterModel(done.stopReason !== 'cancelled' && !limit);
			},
			(error) => {
				if (this.#turns !== turnNumber || this.state === 'closed' || this.state === 'failed') return;
				this.#finishFirstResponseTiming('failed');
				this.#settle();
				const message = this.#why(error);
				this.#turnEnds('failed');
				// Refused by its service for what is in the conversation: said so, and gone back from (Items.tsx). Stopped by
				// its usage limit: when that resets, if it says, to be gone on with then (AgentSessions).
				const overflow = this.#pauseOnOverflow(message, error);
				const limit = overflow ? null : usageLimitOf(message);
				this.#add({ kind: 'error', id: randomUUID(), message, ...(refusedByService(message) ? { refused: true } : {}), ...(limit ? { limit: { ...limit, auto: resumeOnLimit } } : {}) });
				this.#changed();
				this.#over();
				this.#setState('idle');
				void this.#afterModel(!this.#stoppedEarly);
			},
		);
	}

	/**
	 * A file the author gives with what they say (a PDF, a table, an output), kept in its folder (ai/files/<id>/, its own
	 * name kept, for the agent to know it by): its path, to send it by.
	 */
	keepFile(name, bytes) {
		return keepFile(this.page, name, bytes);
	}

	/** A picture the author gives with what they say, kept in its folder (ai/pictures/): its path, to send it by. */
	keepPicture(bytes, mimeType) {
		return keepPicture(this.page, bytes, mimeType);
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
			if (this.#here) return void this.#connection.agent.request('_retainnote/steer', { sessionId: this.#acpId, text }).catch(missed);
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
		if (!answer || this.#transcript.get(question)?.kind !== 'question') throw Object.assign(new Error(t('这个问题已经回答过了')), { statusCode: 409 });
		answer(response && typeof response === 'object' ? response : null);
	}

	/**
	 * Stops what it is doing: what it asked leave for is refused. One that does not stop (an adapter stuck, a service
	 * not answering) is stopped by force a while later (#forceStop).
	 */
	cancel() {
		if (this.state !== 'running') return;
		this.#stoppedEarly = true;
		this.#clearQueuedPrompts();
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
		this.#forgetReservation();
		this.#finishFirstResponseTiming('cancelled');
		this.#settle();
		this.#turnEnds('stopped');
		this.#add({ kind: 'notice', id: randomUUID(), severity: 'warning', title: t('{name} 停不下来，已经强制停下', { name: this.agent.name }), description: t('再说话时会重新接上这个对话。') });
		this.#setState('idle');
		this.sleep('SIGKILL');
		this.#changed();
		this.#over();
	}

	/** What was going when its turn ended: cut off (status `interrupted`), not left turning. */
	#settle() {
		this.#transcript.thoughtEnds();
		for (const item of [...this.items]) {
			const cut = cutOff(item);
			if (cut) this.#put(cut, true);
		}
	}

	/** The author's answer to leave asked (`optionId`), or no (`null`). */
	answer(permission, optionId, { remote = false } = {}) {
		const answer = this.#asked.get(permission);
		if (!answer) throw Object.assign(new Error(t('这个请求已经回答过了')), { statusCode: 409 });
		answer(optionId, remote);
	}

	/**
	 * Asks the author, as an agent's own leave is asked (the panel's 允许/拒绝 card), whether the host may do something
	 * for its AI (a RetainNote MCP tool that changes the RetainNote itself: 改装); answered here only, not from another
	 * device. Whether they allowed it: once, or `'always'`, by the choice of that name when one is given (`always`), what
	 * that covers being the host's to keep.
	 */
	async askAuthor({ title, kind = 'edit', always = '' }, signal) {
		const answer = await this.#askLeave(
			{
				toolCall: { title, kind, status: 'pending', _meta: { retainnoteDesktopApproval: true } },
				options: [
					{ optionId: 'allow', name: t('允许这一次'), kind: 'allow_once' },
					...(always ? [{ optionId: 'always', name: always, kind: 'allow_always' }] : []),
					{ optionId: 'reject', name: t('不要'), kind: 'reject_once' },
				],
			},
			signal,
		);
		const chosen = answer?.outcome?.outcome === 'selected' ? answer.outcome.optionId : null;
		return chosen === 'always' ? 'always' : chosen === 'allow';
	}

	/** Kettu src/agent-host/sessions.ts, adapted to the two queues and service-specific restarts.
	 * A running turn keeps its model. Only the most recent pick on this service survives. */
	reserveModel(configId, value, apply) {
		if (this.state !== 'running' || this.groupChat || this.pendingModel?.applying) throw Object.assign(new Error(t('现在不能预约换模型')), { statusCode: 409 });
		const option = this.#shownOptions().find((item) => item.id === configId && item.category === 'model' && item.type === 'select');
		const choice = option && typeof value === 'string' && modelChoices(option).find((entry) => entry.value === value);
		if (!choice) throw Object.assign(new Error(t('请从当前服务中选择模型')), { statusCode: 400 });
		if (value === option.currentValue) this.#forgetReservation();
		else {
			this.pendingModel = { value, name: choice.name || value };
			this.#applyModel = apply;
		}
		this.#events.session(this.summary());
		return this.summary();
	}

	#forgetReservation() {
		this.pendingModel = null;
		this.#applyModel = null;
	}

	async #afterModel(drain) {
		if (this.pendingModel && this.#applyModel && this.state === 'idle') {
			const { value } = this.pendingModel;
			this.pendingModel = { ...this.pendingModel, applying: true };
			this.#events.session(this.summary());
			try {
				await this.#applyModel();
				const option = this.#shownOptions().find((item) => item.category === 'model');
				if (option?.currentValue !== value || this.state !== 'idle') throw new Error(t('模型没有切换成功'));
				this.modelSwitchFailed = false;
			} catch (error) {
				this.modelSwitchFailed = true;
				this.#add({ kind: 'error', id: randomUUID(), message: t('下轮模型切换失败，排队消息已暂停：{error}', { error: this.#why(error) }) });
			} finally {
				this.#forgetReservation();
				this.#events.session(this.summary());
			}
		}
		if (drain) await this.#drainQueuedPrompt();
	}

	/** One of its options (model, mode, effort…) set to `value`. */
	async configure(configId, value) {
		if (this.state !== 'idle' && this.state !== 'running') throw Object.assign(new Error(t('这个对话已经结束了')), { statusCode: 409 });
		const done = await this.#connection.agent.request('session/set_config_option', { sessionId: this.#acpId, configId, value });
		this.configOptions = done.configOptions ?? this.configOptions;
		const mode = this.configOptions.find((option) => option.category === 'mode');
		if (mode && this.modes) this.modes = { ...this.modes, currentModeId: mode.currentValue };
		this.#events.session(this.summary());
		return this.summary();
	}

	#stopChild(child, signal) {
		if (!child?.pid) {
			this.#forget();
			return;
		}
		const pid = child.pid;
		const forget = this.#forget;
		this.#forget = () => {};
		// No process groups on Windows: taskkill /T takes the child's tree with it, and only /F reaches a windowless process.
		const treeKill = (name) => {
			try {
				if (process.platform === 'win32') spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).unref?.();
				else process.kill(-pid, name);
			} catch {
				// Over already.
			}
		};
		treeKill(signal);
		if (signal === 'SIGKILL') {
			forget();
			return;
		}
		const timer = setTimeout(() => {
			treeKill('SIGKILL');
			forget();
		}, this.stopWait);
		timer.unref?.();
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

	/** Its adapter's process (the leader of its group), while it runs; null for pi in this process or none. */
	get pid() {
		return this.#child?.pid && this.#child.exitCode === null ? this.#child.pid : null;
	}

	/**
	 * Its turn stopped by its usage limit (the error item `id`, with `limit`): gone on with when that resets (`auto`) or
	 * not; or said to be gone on with already (`resumed`), so it is not twice. Followers told.
	 * @param {string} id
	 * @param {{ auto?: boolean, resumed?: boolean }} change
	 */
	setLimit(id, change) {
		const item = this.#transcript.get(id);
		if (item?.kind !== 'error' || !item.limit) throw Object.assign(new Error(t('没有这条额度用完的消息')), { statusCode: 404 });
		const limit = { ...item.limit, ...(typeof change.auto === 'boolean' ? { auto: change.auto } : {}), ...(change.resumed ? { resumed: true } : {}) };
		this.#put({ ...item, limit }, true);
		return limit;
	}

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
		this.#stopChild(child, signal);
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
		if (this.pendingModel && !this.pendingModel.applying) {
			this.modelSwitchFailed = true;
			this.#forgetReservation();
		}
		this.#finishFirstResponseTiming('closed');
		this.onClose();
		for (const answer of this.#asked.values()) answer(null);
		this.#connection?.close();
		this.#letHereGo();
		this.#stopChild(this.#child, 'SIGTERM');
		this.#child = null;
		if (this.state !== 'failed') this.#setState('closed');
	}

	#ended(error) {
		if (this.pendingModel && !this.pendingModel.applying) {
			this.modelSwitchFailed = true;
			this.#forgetReservation();
		}
		this.#forget();
		for (const answer of this.#asked.values()) answer(null);
		if (this.state === 'closed' || this.state === 'failed') return;
		this.#finishFirstResponseTiming('failed');
		this.#settle();
		if (this.state === 'running') this.#turnEnds('failed');
		this.error = this.#why(error ?? new Error(t('它结束了')));
		if (this.state === 'running') this.#pauseOnOverflow(this.error, error);
		this.#add({ kind: 'error', id: randomUUID(), message: t('{name} 停了：{error}', { name: this.agent.name, error: this.error }) });
		this.#setState('failed');
	}

	// Kettu src/agent-host/sessions.ts failTurn. Keep the original turn across failed /compact commands.
	// Never retry the task automatically, including after partial output or a tool call.
	#pauseOnOverflow(message, error) {
		if (this.agent.id === 'pi' || this.#here || !contextOverflowError(message, error)) return false;
		const asked = this.items.findLast((item) => item.kind === 'user' && !item.steer);
		if (!asked) return false;
		if (this.#queuedPrompts.length) this.#queuePaused = true;
		this.contextOverflow ??= asked.id;
		return true;
	}

	/** Why it failed: the error, with the last line the adapter wrote that says something. */
	#why(error) {
		const said = this.#stderr.split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('[session/')).at(-1);
		const message = error instanceof Error ? error.message : String(error);
		// Shown in the panel, and maybe sent off this machine in a notice (QQ): no keys, no home folder (redact.mjs).
		return redacted(said && !message.includes(said) ? `${message}（${said.slice(0, 300)}）` : message);
	}

	#update(update, replaying = this.#replaying) {
		if (!replaying && this.#firstUpdateStartedAt !== null) {
			this.#reportStartupTiming('first_update', this.#firstUpdateStartedAt, 'received');
			this.#firstUpdateStartedAt = null;
		}
		// What was said before, as a session is loaded: kept already.
		if (replaying && !['config_option_update', 'current_mode_update', 'available_commands_update'].includes(update.sessionUpdate)) return;
		if (update.sessionUpdate === 'agent_message_chunk') {
			// A picture it sends (some agents attach one): kept, and in its words as Markdown, shown there.
			if (update.content?.type === 'image') return this.#picture(update);
			// The words it sends unasked as a session begins: not said.
			if (this.#prelude && update.content?.type === 'text' && update.content.text && update.content.text === this.#prelude) {
				this.#prelude = null;
				return;
			}
		}
		if (!replaying && this.#firstTextStartedAt !== null && update.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text' && update.content.text) {
			this.#reportStartupTiming('first_text', this.#firstTextStartedAt, 'received');
			this.#firstTextStartedAt = null;
		}
		// Its words, thinking, tools, plan, notices, compaction: items (transcript.mjs).
		if (this.#transcript.update(update)) return;
		switch (update.sessionUpdate) {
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
				this.#meter.costGrew(update);
				break;
			default:
				return;
		}
		this.#events.session(this.summary());
	}

	#requestPrompt(params) {
		if (this.#measureFirstPrompt) {
			this.#measureFirstPrompt = false;
			this.#firstUpdateStartedAt = performance.now();
			this.#firstTextStartedAt = this.#firstUpdateStartedAt;
		}
		return this.#connection.agent.request('session/prompt', params);
	}

	#finishFirstResponseTiming(outcome) {
		if (this.#firstUpdateStartedAt !== null) this.#reportStartupTiming('first_update', this.#firstUpdateStartedAt, outcome);
		if (this.#firstTextStartedAt !== null) this.#reportStartupTiming('first_text', this.#firstTextStartedAt, outcome);
		this.#firstUpdateStartedAt = null;
		this.#firstTextStartedAt = null;
	}

	#reportStartupTiming(stage, startedAt, outcome) {
		if (!this.#startupTiming || !this.#startupTraceId) return;
		try {
			this.#startupTiming({
				traceId: this.#startupTraceId,
				agentId: this.agent.id,
				stage,
				durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
				outcome,
			});
		} catch {
			// Diagnostics must never change whether an Agent session starts or finishes.
		}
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
		if (path) this.#transcript.words('message', { ...update, content: { type: 'text', text: `\n\n![](${path})\n\n` } });
	}

	/** Leave asked: an item the author answers in the page; refused if the turn is stopped or the page asks too late. */
	#askLeave(params, signal) {
		const id = randomUUID();
		const call = params.toolCall ?? {};
		if (call.toolCallId) this.#transcript.tool({ ...call, status: call.status ?? 'pending' });
		// Given without asking, as the host says (`leaveGiven`: a tool of the RetainNote's own that asks the author itself).
		const given = this.leaveGiven?.(call, params.options ?? [], call.toolCallId ? this.#transcript.get(call.toolCallId) : null);
		if (given && params.options?.some((option) => option.optionId === given)) return Promise.resolve({ outcome: { outcome: 'selected', optionId: given } });
		const item = { kind: 'permission', id, toolCallId: call.toolCallId ?? null, title: call.title ?? '', options: params.options ?? [], chosen: null };
		const answered = new Promise((resolve) => {
			const answer = (optionId, remote) => {
				if (remote && call._meta?.retainnoteDesktopApproval === true) {
					throw Object.assign(new Error(t('只能在这台 Mac 上批准能力调用')), { statusCode: 403 });
				}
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
		this.#transcript.add(item);
	}

	/** `item` put just after the one with the id `after` (followers told where), or at the end. */
	#addAfter(after, item) {
		this.#transcript.addAfter(after, item);
	}

	/** `item` in place of the one with its id (`known`), or added. */
	#put(item, known) {
		this.#transcript.put(item, known);
	}

	#rewindIndex({ item, version, tail }) {
		const at = this.items.findIndex((entry) => entry.id === item && entry.kind === 'user' && !entry.steer);
		if (at < 0 || this.historyVersion !== version || this.items.at(-1)?.id !== tail || this.pendingModel || this.#queuedPrompts.length || this.state === 'running' || this.state === 'starting') {
			throw Object.assign(new Error(t('对话已有变化，请撤销回退，检查最新内容后再改问')), { statusCode: 409 });
		}
		return at;
	}

	/** Wake on a fresh native thread before replacing history. A failed startup leaves the transcript untouched. */
	prepareReplacement(rewind) {
		this.#rewindIndex(rewind);
		this.sleep();
		this.forgetNativeSession();
	}

	#setState(state) {
		if (state === 'running') this.historyVersion = randomUUID();
		this.state = state;
		this.#events.session(this.summary());
	}
}

/**
 * Whether an adapter is served in this process rather than started, when AgentSessions is given how (`inProcess`): the
 * project's pi-acp, named as the presets name it. One named by its path (another's, a test's stand-in) is started as it is.
 */
const servedHere = (argv) => argv.length === 1 && argv[0] === 'pi-acp';

/**
 * pi served in this process (the RetainNote's pi-agent.mjs `piInProcess`): given the environment it would have had as a
 * process, the ACP stream to speak to it over, and how to stop it.
 * @typedef {{ stream: ReturnType<typeof ndJsonStream>, stop: () => void }} PiServed
 * @typedef {(env: Record<string, string>, options: { shellSandbox: boolean }) => PiServed | Promise<PiServed>} InProcess
 */

/**
 * Where what the agents say their turns used is noted (the RetainNote's ai-usage.mjs): a turn's tokens (`turn`), or what a
 * conversation's cost grew by; what an agent did not say is left out.
 * @typedef {{ record(entry: { conversation: string, agent: string, agentName?: string, model?: string, input?: number, output?: number, cacheRead?: number, cacheWrite?: number, cost?: number, currency?: string, turn?: boolean }): void }} UsageLog
 */

/** A select option's choices, its groups flattened. */
function modelChoices(option) {
	return (option.options ?? []).flatMap((entry) => (Array.isArray(entry.options) ? entry.options : [entry]));
}

/**
 * Whether a model option's value is one of the service `provider`'s: `provider/model` (pi), or DeepSeek Harness's
 * `["provider","model"]`.
 */
export function ofProvider(value, provider) {
	const text = String(value ?? '');
	if (text.startsWith(`${provider}/`)) return true;
	if (!text.startsWith('[')) return false;
	try {
		const parsed = JSON.parse(text);
		return Array.isArray(parsed) && parsed[0] === provider;
	} catch {
		return false;
	}
}

/** The lines selected, as the conversation shows them (what the author said is about). */
const SELECTION_PREVIEW_MAX = 1200;
const lineRange = ({ start, end }) => (start === end ? t('第 {start} 行', { start }) : t('第 {start}–{end} 行', { start, end }));

/**
 * A title some agents make of the first thing told (cut short, perhaps): what the author said of it, not what the
 * host added after it (its tell's `context`, telling.mjs).
 */
function withoutContext(title, said, tell = plainTell) {
	const at = said ? title.indexOf(said.trim()) : -1;
	if (at >= 0 && /^\s*</u.test(title.slice(at + said.trim().length))) return title.slice(0, at + said.trim().length).trim();
	return tell.untold(title).trim();
}

export { spokenTo };

/** Codex ACP exposes its release's recommended model through this AIR metadata capability. */
export function clientCapabilities(agentId) {
	const capabilities = { fs: { readTextFile: false, writeTextFile: false }, terminal: false, elicitation: { form: {} }, session: { notices: {}, compaction: {} } };
	if (agentId !== CODEX_AGENT) return capabilities;
	return {
		...capabilities,
		_meta: { jetbrains: { air: { version: 1, capabilities: [AIR_RECOMMENDED_CONFIG_VALUE] } } },
	};
}
