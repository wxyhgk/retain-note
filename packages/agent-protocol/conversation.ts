/**
 * What a conversation of the AI panel is made of, as the server keeps it and sends it (@blog/agents/agent-sessions.mjs)
 * and the page shows it (src/retainnote/ai/panel/): the conversation, its items, the events it is followed by, the 问问
 * kept beside it. These types are shared by the server's event producer and the panel.
 */
/** One of a conversation's options (model, mode, effort…), as its agent offers them (ACP's session config options). */
export type ConversationOption = {
	id: string;
	name: string;
	description?: string | null;
	category?: string | null;
	type: 'select' | 'boolean';
	currentValue: string | boolean;
	options?: Array<{ value: string; name: string; description?: string | null } | { group: string; name: string; options: Array<{ value: string; name: string; description?: string | null }> }>;
	_meta?: Record<string, unknown>;
};

/** A conversation of the AI panel (@blog/agents/agent-sessions.mjs). */
export type Conversation = {
	id: string;
	agent: { id: string; name: string };
	slug: string | null;
	cwd: string;
	title: string;
	/** Who titled it: the author (renamed), the AI that tidies conversations; none: its agent, or what was said first. */
	titledBy?: 'you' | 'ai';
	/** `saved`: kept in chats/, its agent not running; spoken to, it goes on (its agent's session loaded again). */
	state: 'starting' | 'idle' | 'running' | 'closed' | 'failed' | 'saved';
	error: string;
	created: string;
	updated: string;
	configOptions: ConversationOption[];
	/** One live reservation, held until the current turn ends and the new model is ready. */
	pendingModel?: { value: string; name: string; applying?: boolean };
	modelSwitchFailed?: boolean;
	/** Original turn retained through manual compaction attempts. */
	contextOverflow?: string;
	/** Changes at each turn and truncation. A preview from a previous server instance is stale. */
	historyVersion?: string;
	/** The agent's currently available permission modes, when its ACP adapter reports them. */
	modes?: { currentModeId: string; availableModes: Array<{ id: string; name: string; description?: string | null }> } | null;
	/** Its slash commands (/compact…), as its agent offers them; `hint`: what to write after one. */
	commands: Array<{ name: string; description: string; hint?: string }>;
	usage: { used: number; size: number; cost: { amount: number; currency: string } | null } | null;
	/** The service Claude Code or pi talks to (its name, its id), when not the Claude account or pi's own setting. */
	service: string | null;
	/** Whether Pi's OS shell sandbox was enabled when this conversation started. */
	shellSandbox?: boolean;
	serviceId?: string | null;
	/** The last item written on its page (chats/<id>/index.md); what comes after is the turn going on. */
	pageThrough: string | null;
	/** Whether it has a page (opened in the editor as one): spoken to, or begun as one. */
	onPage: boolean;
	/** Whether it can be spoken to while it works (pi in the RetainNote's process, Claude Code, Codex). */
	canSteer?: boolean;
	/** Whether its agent takes pictures with what it is told. */
	/** Whether its agent takes pictures; null till it has said (as it starts). */
	seesPictures?: boolean | null;
	/** Its goal (/goal), told its agent with each thing said; paused, told not to go on with it; null for none. */
	goal?: ConversationGoal | null;
	/** What it waits for the author to answer while it works (@blog/agents/progress.mjs); none kept before 2026-11-25. */
	waiting?: 'permission' | 'question' | null;
	/**
	 * How its last turn ended and when (ms), as its turn record says (none for turns kept before 2026-11-25);
	 * `automated`: begun by a scheduled task or an AI's own timer, told of by the task; `quiet`: its answer one of
	 * nothing worth telling ([quiet]). Each only when so (@blog/agents/progress.mjs).
	 */
	lastTurn?: { ended: 'done' | 'stopped' | 'failed' | null; endedAt: number | null; automated?: true; quiet?: true } | null;
	/** User prompts accepted for delivery after the active turn; content excludes attached files and context. */
	queuedPrompts?: Array<{ id: string; text: string; createdAt: number }>;
	forkOrigin?: ForkOrigin;
	/** A conversation a delegated task runs in (a 子 AI's): the conversation it was delegated from, the task. */
	delegatedFrom?: DelegatedFrom;
	/** Members and turn state of a shared multi-Agent room. */
	groupChat?: { members: Array<{ id: string; name: string }>; maxRounds: number; round: number; currentAgentId: string | null; roomState: 'waiting' | 'running' | 'stopped' };
};

export type ForkOrigin = { conversationId: string; itemId: string };
/** Where a 子 AI's conversation came from: the parent conversation (its title then), the delegated task's id. */
export type DelegatedFrom = { conversationId: string; delegationId: string; title?: string };

/**
 * A task delegated to another AI (@blog/agents/delegation-manager.mjs), as the panel shows it: by an AI (`agent`, pi's
 * delegate_to_agent) or by the author (`author`, 同时问几个 AI); the parent's turn it was given in (`parentItemId`: what
 * the author said to begin it); its child conversation once it has one; how it is going; what it used and said.
 * `approval` `waiting`: a paid AI delegated by an AI, waiting for the author's yes. `readOnly`: it only reads.
 * `phase` `starting`: queued, its child's agent being started (minutes, the first time some are). `errorKind`: why it
 * failed (`start`: its child never started; `model`: its model's service went wrong; `cancelled`; `limit`: past its
 * tokens; `other`), `error` its words. `retryOf` / `retriedBy`: the task it tries again, the one that tried it again.
 * `parentAgentId`: the AI that delegated it.
 */
export type Delegation = {
	id: string;
	parentConversationId: string;
	childConversationId: string | null;
	agentId: string;
	agentName?: string;
	model?: string;
	modelName?: string;
	role?: string;
	task: string;
	origin?: 'agent' | 'author';
	/** The completed child tasks whose conclusions the author asked another model to review. */
	reviewOf?: string[];
	/** An explicit question to the same child session. */
	followUpOf?: string;
	/** One durable marker per parent turn, shared across all task views. */
	handoff?: 'waiting' | 'sending' | 'sent' | 'cancelled' | 'paused' | 'uncertain';
	parentItemId?: string | null;
	readOnly?: boolean;
	approval?: 'waiting' | 'approved';
	status: 'queued' | 'running' | 'blocked' | 'completed' | 'failed' | 'cancelled' | 'interrupted';
	phase?: 'starting' | null;
	errorKind?: DelegationErrorKind | null;
	retryOf?: string;
	retriedBy?: string;
	parentAgentId?: string;
	/** Exact owning task when several questions share one child conversation. */
	parentDelegationId?: string;
	createdAt: string;
	updatedAt: string;
	startedAt: string | null;
	endedAt: string | null;
	result: string | null;
	error: string | null;
	/** What was sent to it (its task and the context given). */
	sent?: string;
	usage?: DelegationUsage | null;
	revision: number;
};
/** Why a delegated task failed (see Delegation). */
export type DelegationErrorKind = 'start' | 'model' | 'cancelled' | 'limit' | 'other';
/** What a delegated task used: its tokens, what it cost (as its agent said it). */
export type DelegationUsage = { input: number; output: number; cacheRead: number; cacheWrite: number; cost: { amount: number; currency: string } | null };
/**
 * A parent conversation's delegated tasks, followed with it (in its own stream: a browser has few connections to a
 * server): all of them first, then each as it changes.
 */
export type DelegationEvent = { type: 'delegations'; delegations: Delegation[] } | { type: 'delegation'; delegation: Delegation };

/**
 * What a 子 AI is doing, from its own conversation (src/retainnote/server/ai/delegation-steps.mjs): its latest step (the
 * item, trimmed: no output, no long arguments), how many steps it has taken, what its turns changed, how many of the
 * tasks it gave in turn wait for the author (`waiting`). `id`: the task's.
 */
export type DelegationStepEvent = { type: 'delegation-step'; id: string; step: ConversationItem | null; steps: number; changes: Array<Extract<ConversationItem, { kind: 'changes' }>>; waiting?: number; check?: Array<{ where: 'notes' | 'workspace'; path: string }> };

export type ConversationGoal = { objective: string; status: 'active' | 'paused'; updated: string };

/** The current shape written to chats/<id>/ai/conversation.json. */
export type ConversationRecord = {
	id: string;
	agent: { id: string; name: string };
	acpSessionId: string | null;
	handoffPending?: true;
	cwd: string;
	slug: string | null;
	title: string;
	named?: true;
	aiTitled?: true;
	created: string;
	updated: string;
	service: string | null;
	/** The service's id (its name is `service`), for the AIs whose service is each conversation's (设置 › AI › 服务). */
	serviceId?: string;
	/** The model of that service it runs on, as its AI's model option names it. */
	serviceModel?: string;
	shellSandbox?: boolean;
	configOptions: ConversationOption[];
	items: ConversationItem[];
	pageThrough: string | null;
	asides?: AsideRecord[];
	goal?: ConversationGoal;
	forkOrigin?: ForkOrigin;
	delegatedFrom?: DelegatedFrom;
	groupChat?: { members: Array<{ id: string; name: string }>; maxRounds: number; round: number; currentAgentId: string | null; roomState: 'waiting' | 'running' | 'stopped' };
	restarts?: number[];
	imported?: { from: ImportableSession['source']; session: string; model: string | null };
	queuedPrompts?: QueuedPrompt[];
	/** Never drain the queue on restore if its reserved model could not be confirmed. */
	modelSwitchFailed?: boolean;
	contextOverflow?: string;
	queuePaused?: boolean;
};

/** A prompt accepted while the Agent was busy, persisted until delivered or cancelled. */
export type QueuedPrompt = {
	id: string;
	createdAt: number;
	delivery: 'pending' | 'outcome-unknown';
	text: string;
	context: Record<string, unknown>;
	with: { pictures: string[]; files: string[]; quotes: string[]; pastes: string[] };
	desktop: boolean;
};

/** Older stored conversations predate some of the optional metadata and page-through tracking. */
export type ConversationRecordRead = Pick<ConversationRecord, 'id' | 'agent' | 'cwd' | 'title' | 'created' | 'items'> &
	Partial<Omit<ConversationRecord, 'id' | 'agent' | 'cwd' | 'title' | 'created' | 'items'>>;

/**
 * What of a tool call was left out for a page that asked for digests (`digests`: conversation-pages.ts), each long
 * output and input: how long it was (UTF-8 bytes), its lines; a change, the lines it added and removed (null: too long to
 * count). The fields it stood in for are empty (`output` '', `rawInput` null, a content's text ''); the item whole is
 * read with GET /conversations/:id/items/:item.
 */
export type ToolDigest = {
	output?: { bytes: number; lines: number };
	content?: Array<{ at: number; of: 'text'; bytes: number; lines: number } | { at: number; of: 'diff'; path: string; bytes: number; added: number | null; removed: number | null }>;
	rawInput?: { bytes: number; lines: number };
	rawOutput?: { bytes: number };
};

/** A tool call's content: words, a change to a file, or a terminal. */
export type ToolContent = { type: 'content'; content: { type: string; text?: string } } | { type: 'diff'; path: string; oldText?: string | null; newText: string; line?: number } | { type: 'terminal'; terminalId: string };

/**
 * A subagent a tool call runs (pi's subagent extension), as it is now: what it was given, what it is doing, its steps
 * so far (the last few), how long (`startedAt`, `endedAt`: ms), how much (tokens, cost), what it said in the end.
 */
export type Subagent = { id: string; name: string; task: string; status: 'waiting' | 'running' | 'completed' | 'failed' | 'interrupted'; model: string; step: number | null; steps: Array<{ title: string; kind: string; failed: boolean }>; toolUses: number; turns: number; tokens: number; cost: number; doing: string; output: string; error: string; startedAt: number; endedAt: number | null };

/** What a conversation is made of, in order. */
export type ConversationItem =
	/**
	 * `checkpoint`: the notes as they were just before it was said (it can be gone back to, its files too);
	 * `workspaceCheckpoint`: the conversation's own working folder then, when it is kept. `turn`: the
	 * turn it began (not one said in between, `steer`): when, by whom, how it ended, what it used. None in conversations
	 * kept before 2026-11-25.
	 * `via`: where the author said it when not in the RetainNote (`qq`, `telegram`: from the phone; none: typed here);
 * `automation`: not the author, a scheduled task's run or an AI's own timer (automation-dispatch.mjs).
	 */
	| { kind: 'user'; id: string; text: string; context?: { article: string | null; selection: string | null; selectionText?: string; selectionTextCut?: boolean; mentions: string[]; articleSlug?: string | null; mentionSlugs?: string[]; widgets?: string[]; opinions?: string[] }; steer?: boolean; quotes?: string[]; pictures?: string[]; files?: string[]; pastes?: string[]; checkpoint?: string; workspaceCheckpoint?: string; turn?: TurnRecord; via?: string }
	/** `quiet`: a scheduled task's answer begun with [quiet] (nothing worth telling), when its turn ended (ms). */
	| { kind: 'message'; id: string; text: string; messageId?: string | null; quiet?: number; speaker?: { id: string; name: string } }
	/** A file the agent published for download, stored beside the conversation. */
	| { kind: 'attachment'; id: string; name: string; size: number }
	// When it began and was over (ms; said since 2026-11-30): how long it thought.
	| { kind: 'thought'; id: string; text: string; messageId?: string | null; startedAt?: number; endedAt?: number }
	| { kind: 'tool'; id: string; title: string; toolKind: string; status: 'pending' | 'in_progress' | 'completed' | 'failed' | 'interrupted'; content: ToolContent[]; locations: Array<{ path: string; line?: number | null }>; rawInput: unknown; rawOutput?: unknown; output: string; exitCode: number | null; subagents?: Subagent[]; startedAt?: number; endedAt?: number; digest?: ToolDigest }
	| { kind: 'plan'; id: string; entries: Array<{ content: string; priority: string; status: 'pending' | 'in_progress' | 'completed' }> }
	/** Its context compacted. ACP permits adapter-specific statuses alongside the standard ones. */
	| { kind: 'compaction'; id: string; status: string; error: string; summary: string }
	/** A question it asks (a form: its fields a JSON Schema's properties); `answer` once answered. */
	| { kind: 'question'; id: string; toolCallId: string | null; message: string; schema: FormSchema; answer: { action: 'accept'; content: Record<string, unknown> } | { action: 'decline' | 'cancel' } | null }
	| { kind: 'permission'; id: string; title: string; toolCallId: string | null; options: Array<{ optionId: string; name: string; kind: 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always' }>; chosen: string | null }
	/** `resume`: a turn over with nothing said; it can be asked to go on (接着说). */
	/** `delegations`: the 子 AI it says are done (the turn they were given in, `turn`): a link to their card. */
	| { kind: 'notice'; id: string; severity: string; title: string; description: string; resume?: boolean; passing?: boolean; retry?: NoticeRetry; delegations?: { turn: string; ids: string[] } }
	| { kind: 'stop'; id: string; reason: string }
	// `refused`: its service would not take what was sent, for what is in it (its content moderation: @blog/agents/refused.mjs).
	/**
	 * Something gone wrong; `refused`: its service refused it for what is in the conversation; `limit`: its usage limit
	 * was reached (UsageLimit).
	 */
	| { kind: 'error'; id: string; message: string; refused?: true; limit?: UsageLimit }
	/**
	 * The files a turn changed, at its end (`undone`: those put back since): of the notes (`files`, from blog/), and of
	 * the conversation's own working folder (`workspace`, its paths from that folder; a 子 AI's: its parent's), when it
	 * changed any there.
	 */
	| { kind: 'changes'; id: string; from: string; to: string; files: ChangedFile[]; undone?: string[]; workspace?: WorkspaceChanges }
	/**
	 * A preference the author said in the turn before, offered to be remembered (the host's, never told the AI): `text`
	 * the entry, `quote` the author's own words it is from; `kept` once remembered (不用: taken out).
	 */
	| { kind: 'memory'; id: string; text: string; quote: string; kept?: true }
	/**
	 * What the turn before wrote into the AIs' memory (the host's, src/retainnote/server/ai/agent-memory.mjs): each file of
	 * it added to, changed or taken out (its path in the memory folder, its text before and after: null for none, the
	 * lines added and taken out, `more` those not listed; `large`: too large to keep, not undone); `undone` once put back (撤销), `kept` those changed since, left.
	 */
	| { kind: 'remembered'; id: string; changes: RememberedFile[]; undone?: true; kept?: string[] }
	/**
	 * A notice the RetainNote told the author (its 消息), put in the 助手's conversation as it came
	 * (src/retainnote/server/notify/assistant.mjs; the host's, not the author's words): `notice` its kind (job,
	 * ai-done…), what it is about (another conversation, a page); `inbox` its item in 消息 (read or not there),
	 * `outcome` what became of it (`sent` to the phone, `held` for 免打扰, `here` said at the Mac, `nowhere`; none: one
	 * of before 2026-12-04, all sent to QQ), `channels` where it went (`qq`, `telegram`; none: of before 2026-12-05,
	 * QQ); `told` once its AI has been told of it (with what was said next).
	 */
	| { kind: 'notified'; id: string; notice: string; title: string; body: string; at: number; conversation?: string | null; page?: string | null; inbox?: string; outcome?: string; channels?: string[]; told?: boolean }
	/**
	 * A 改装 (mod: a change to the RetainNote itself, src/retainnote/server/mods/) the AI made or undid (the host's, after
	 * its tool): which mod, its version now and the one before (null: none, it was made), the files changed; `undone`
	 * once put back (撤销).
	 */
	| { kind: 'mod-change'; id: string; mod: string; action: 'write' | 'undo'; version: number; before: number | null; files: Array<{ path: string; status: 'added' | 'changed' | 'deleted' }>; note?: string; undone?: true };

/**
 * A turn, kept with what the author said to begin it (AgentSession, @blog/agents/agent-session.mjs): when it began and
 * ended (ms), how (`done`; `stopped`, by the author or cut off; `failed`), the AI and the model it was had with (the
 * model as chosen in the conversation: its value and name), what it used as its agent said it. Gone on with (重试,
 * 继续, after RetainNote restarted, after a usage limit): begun again (`startedAt` when it was gone on with), what it
 * used added to; `worked`, how long it had worked before (ms; the time it lay stopped not counted), so that how long the
 * turn took is all of it, not only since it was last gone on with.
 */
export type TurnRecord = { startedAt: number; endedAt?: number; ended?: 'done' | 'stopped' | 'failed'; worked?: number; agent?: { id: string; name: string }; model?: { value: string; name: string }; usage?: TurnUsage };
/**
 * What a turn used, as its agent said it (@blog/agents/usage-meter.mjs addTurnUsage): its tokens (`input` those not
 * read from the cache; `tokens` whether they were said at all: Claude Code may say only what it cost), the model the
 * agent said it used, what it cost.
 */
export type TurnUsage = { input: number; output: number; cacheRead: number; cacheWrite: number; tokens?: true; cacheReported?: boolean; model?: string; cost?: { amount: number; currency: string } };

/** A file of the memory a turn wrote (the `remembered` item). */
export type RememberedFile = { path: string; before: string | null; after: string | null; added: string[]; removed: string[]; more?: number; large?: true };

/** A file a turn changed: its lines added and taken away (text), whether how it was before is kept (`copied`). */
export type ChangedFile = { path: string; status: 'added' | 'changed' | 'deleted'; added?: number; removed?: number; copied: boolean };

/** What a turn changed in the conversation's own working folder: its snapshots before and after, its files, those put back. */
export type WorkspaceChanges = { from: string; to: string; files: ChangedFile[]; undone?: string[] };

/** A conversation found by its words: where they are (the author's, or the AI's). */
export type FoundConversation = { id: string; title: string; agent: { id: string; name: string }; updated: string; hits: Array<{ kind: 'user' | 'message'; text: string }> };

/**
 * 问问 asked beside a conversation (@blog/agents/ai-aside.mjs), kept with it: of which answer, the words, what was asked
 * and answered. `kind` opinion: another AI's look at the whole answer (让另一个 AI 看看), `by` who looked, `told` how many
 * of its turns the conversation's AI has been told (with what the author said next).
 */
export type AsideRecord = { id: string; item: string; selected: string; created: string; turns: Array<{ question: string; answer: string; failed?: string }>; kind?: 'opinion'; by?: OpinionBy; told?: number };
/** Who looked at an answer (让另一个 AI 看看): the AI (its id, its name), the model (its value, its name as its adapter gives it). */
export type OpinionBy = { agentId: string; agent: string; value: string; model: string };

export type ServerConversationEvent =
	/**
	 * `older`: to a page that asked for pages (`pages`), only the latest page of the items: the id of the first, earlier
	 * ones there are (read with GET /conversations/:id/items?before=<it>); null, or none, when these are all of them.
	 */
	| { type: 'all'; session: Conversation; items: ConversationItem[]; asides?: AsideRecord[]; older?: string | null }
	/** A 问问 asked beside it, kept (asked again: in its place). */
	| { type: 'aside'; aside: AsideRecord }
	/** `after`: a new one put after that one, not at the end (what a turn changed, listed once something was said after it). */
	| { type: 'item'; item: ConversationItem; after?: string }
	| { type: 'append'; id: string; text: string }
	/**
	 * What a command printed, added to its tool call's `output` (nothing else of it changed), to a page that asked for it
	 * (`output`); another is told the tool call whole (`item`). One not held (on a page not read) is let be.
	 */
	| { type: 'output'; id: string; text: string }
	/** Items taken out: what said a turn went wrong, the turn gone on with (againConversation). */
	| { type: 'gone'; ids: string[] }
	/** A title-only update has already been saved by the rename operation. */
	| { type: 'session'; session: Conversation; titled?: true }
	/**
	 * Followed again from where it was (the stream's last event id, conversation-events.ts): what was missed came
	 * before this, as it was sent; this says it is caught up, with the conversation as it now is.
	 */
	| { type: 'resumed'; session: Conversation }
	/** Its 子 AI (tasks delegated from it): all of them, then each as it changes. */
	| DelegationEvent
	| DelegationStepEvent;

export type ConversationEvent =
	| ServerConversationEvent
	/** Its connection to the server gone; followed again (it comes back as `all`, or what was missed then `resumed`). */
	| { type: 'lost' };

/** The fields of a question an AI asks: a JSON Schema's, each a choice of one (`oneOf`), of several (`items.anyOf`) or words. */
export type FormField = { type: string; title?: string; description?: string; oneOf?: Array<{ const: string; title?: string; description?: string }>; items?: { anyOf?: Array<{ const: string; title?: string; description?: string }> } };

export type FormSchema = { type: 'object'; properties: Record<string, FormField>; required?: string[] };

/**
 * A session another coding agent kept on this machine, to import (@blog/agents/session-import.mjs): where it came from,
 * its title, the folder it was had in, its model, how many entries (null: too large to count), when; `imported`, the
 * conversation it was imported as.
 */
export type ImportableSession = { source: 'claude-code' | 'codex' | 'pi' | 'opencode'; externalId: string; title: string; projectPath: string | null; model: string | null; messageCount: number | null; createdAt: string; updatedAt: string; imported: string | null };

/** A model tried again (pi's): which try of how many, after how long (ms), told when (ms since 1970): counted down. */
export type NoticeRetry = { attempt: number; max: number; delayMs: number; at: number };

/**
 * A turn stopped by its AI's usage limit (Claude's 5-hour window, Codex's plan, a service's quota): when that resets
 * (ms; null: it did not say), whether it is gone on with then on its own (`auto`, 到点自动接着做; on unless turned off),
 * and whether it has been (`resumed`). After t3code's usage-limit recovery (MIT; THIRD_PARTY_NOTICES.md).
 */
export type UsageLimit = { resetAt: number | null; auto: boolean; resumed?: boolean };
