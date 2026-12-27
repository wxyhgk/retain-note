import { t } from '@blog/i18n/index.mjs';
import { readableSlug } from '@blog/document/page-names.ts';
import { parseGoalCommand, type GoalCommand } from '@blog/agents/goal.mjs';
import { AUTOMATION_VIA, splitQuiet } from '@blog/agents/quiet.mjs';
import type { ConversationApi } from './conversation-api.ts';
import { followedAfter } from './panel-events.ts';
import type { AsideRecord, ChangedFile, Conversation, ConversationEvent, ConversationItem, Delegation } from '@blog/agent-protocol/conversation.ts';
import type { ChangesPicked, ChangeWhere } from '../../api/conversations.ts';
import { aiAway } from '../../api/http.ts';
import { failedPath, inWorkspace } from './changes-where.ts';
import type { AsideAsk } from './Aside.tsx';
import type { MenuItem } from '../../common/context-menu.ts';
import { keepText, keptText, forget } from '../../common/kept.ts';
import { createStore, type Store } from '../../common/create-store.ts';
import type { ModelsHost } from '../../shell/dialogs/ModelsSettings.tsx';
import { mentionsIn, organizeAsk, pageAbout, transcriptOf, turnAnswer } from './conversation-words.ts';
import type { AiPanelHost, AlsoPick, ArticleRef, ChatRef, ChoiceStorage, ModelChoice, NoteSelection, PanelServices, PanelState, Said } from './panel-types.ts';
import { snapshotLabel } from './context-snapshot.ts';
import { keepDrafts } from './panel-drafts.ts';
import { panelOutbox } from './panel-outbox.ts';
import { writeAnswer } from './clipboard-write.ts';
import { annotate, sentAnnotations, type FileAnchor, type NoteAnchor } from './annotations.ts';
import { formAnswer, ownWordsField } from './asked-list.ts';
import { AGENT_KEY, createModelChoice, FAVORITES_KEY, OPTIONS_KEY, readFavorites } from './model-choice.ts';
import { settingsCardOf } from './troubles.ts';
import { latestTries } from './team.ts';
import { createQueueUndo, putBack as putBackQueued, takeOut, type TakenOut } from './queue-undo.ts';
import { conversationDigest, makeConversationDigest } from '../../api/digest.ts';
import type { Layout } from '../../common/layout-menu.ts';

export { mentionsIn, ORGANIZE_STYLES, organizeAsk, pageAbout, transcriptOf, turnAnswer, type OrganizeStyle } from './conversation-words.ts';
export { levelName, sameChoice } from './model-choice.ts';
export type { AiPanelHost, AlsoPick, ArticleRef, Attachment, ChoiceStorage, MenuService, ModelChoice, PageInfo, PanelServices, PanelState, Picture, Said } from './panel-types.ts';

// This module loads in node (tests/ai-panel-state.test.ts): what it takes of the browser and of the RetainNote's shell
// (dialogs, menus, storage, frames, timers) comes in through PanelServices; nothing of React or the page at its top.

/** This browser's (common/kept.ts): reading gives null and writing does nothing where storage is refused. */
export const keptChoices: ChoiceStorage = {
	get: keptText,
	set: (key, value) => (value === null ? forget(key) : keepText(key, value)),
};

/** Pasted text this long (lines, or characters) is a chip, not words in the input. */
export const PASTE_LINES = 10;
export const PASTE_CHARACTERS = 1500;

/** The local command must match the same spelling as the case-insensitive command picker. */
const GOAL_COMMAND = /^\/goal(?:\s+([\s\S]*))?$/iu;

/** Long goal text belongs to the command. Turning it into an attachment would send it as an ordinary prompt. */
export function pasteAsChip(draft: string, text: string): boolean {
	if (text.length < PASTE_CHARACTERS && text.split('\n').length < PASTE_LINES) return false;
	return !GOAL_COMMAND.test(draft.trim() || text.trim());
}

/** How big a picture given is sent at most, on its longer side (larger, it is made smaller first). */
const PICTURE_SIDE = 2000;

/** A picture as it is sent: as it is, or made smaller (a screen's screenshot is larger than an AI reads). */
async function fitted(file: Blob): Promise<Blob> {
	if (file.type === 'image/gif') return file;
	try {
		const bitmap = await createImageBitmap(file);
		const scale = Math.min(1, PICTURE_SIDE / Math.max(bitmap.width, bitmap.height));
		if (scale === 1 && file.size < 4 * 1024 * 1024) return file;
		const canvas = document.createElement('canvas');
		canvas.width = Math.round(bitmap.width * scale);
		canvas.height = Math.round(bitmap.height * scale);
		canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
		const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
		return await new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob ?? file), type, 0.9));
	} catch {
		return file;
	}
}

/** A conversation as it was last seen in the panel: what it was, what was said in it, its 问问 and 子 AI. */
type Seen = { conversation: Conversation; items: ConversationItem[]; asides: AsideRecord[]; delegations: Delegation[] };
/** How many conversations seen lately are kept, to be drawn at once when opened again (a long one is a few MB). */
const RECENT = 8;

const CONVERSATION_KEY = 'retainnote.ai.conversation';
const SHELL_SANDBOX_KEY = 'retainnote.ai.pi-shell-sandbox';
/** The AIs asked too last time (同时问's 上次), on this computer. */
const ALSO_LAST_KEY = 'retainnote.ai.also-last';

/** 同时问's 上次, as kept (what does not read as picks, none). */
export function readAlsoLast(storage: ChoiceStorage): AlsoPick[] {
	try {
		const kept = JSON.parse(storage.get(ALSO_LAST_KEY) ?? '[]') as unknown;
		return Array.isArray(kept) ? kept.filter((pick): pick is AlsoPick => typeof pick?.agent === 'string' && typeof pick?.name === 'string' && (pick.role === undefined || typeof pick.role === 'string')).slice(0, 3) : [];
	} catch {
		return [];
	}
}

/** The models each AI has, as its latest conversation's model option lists them (none known: not listed). */
export function modelsByAgent(conversations: Conversation[]): Record<string, Array<{ value: string; name: string }>> {
	const found: Record<string, Array<{ value: string; name: string }>> = {};
	const latest = [...conversations].sort((one, other) => String(other.updated).localeCompare(String(one.updated)));
	for (const conversation of latest) {
		if (found[conversation.agent.id]) continue;
		const model = conversation.configOptions?.find((option) => option.category === 'model' && option.type === 'select');
		const choices = (model?.options ?? []).flatMap((entry) => ('options' in entry ? entry.options : [entry])).map((choice) => ({ value: choice.value, name: choice.name }));
		if (choices.length) found[conversation.agent.id] = choices;
	}
	return found;
}
/** The options the author chooses (the model menu, the bars): who decides, which model, how hard it thinks. */
const SHOWN_OPTIONS = ['mode', 'model', 'thought_level'];
/** Whether what was queued can be said in between (插话): words only, nothing that goes with them (nor a selection in the article). */
export function steerable(said: Pick<Said, 'pictures' | 'files' | 'quotes' | 'pastes' | 'mentions' | 'note' | 'chats'>): boolean {
	return !said.pictures.length && !said.files.length && !said.quotes.length && !said.pastes.length && !said.mentions.length && !said.note && !said.chats?.length;
}

/** What the AI asks and waits for the author to answer (leave, a question). */
export type Asking = Extract<ConversationItem, { kind: 'permission' | 'question' }>;

/**
 * What the AI waits for the author to answer above the input (Docks.tsx), the first: leave asked, a question. Only
 * while it works: stopped, nothing waits any more.
 */
export function waitingAsk(conversation: Conversation | null, items: ConversationItem[]): Asking | null {
	if (conversation?.state !== 'running') return null;
	return items.find((item): item is Asking => (item.kind === 'permission' && !item.chosen) || (item.kind === 'question' && !item.answer)) ?? null;
}

/** When a conversation was last spoken in: the time today, else the day (and the year, another year's). */
function when(iso: string | undefined): string {
	const date = new Date(iso ?? '');
	if (Number.isNaN(date.getTime())) return '';
	const now = new Date();
	const pad = (value: number) => String(value).padStart(2, '0');
	if (date.toDateString() === now.toDateString()) return t('今天 {time}', { time: `${pad(date.getHours())}:${pad(date.getMinutes())}` });
	return `${date.getFullYear() === now.getFullYear() ? '' : `${date.getFullYear()}-`}${date.getMonth() + 1}-${date.getDate()}`;
}

export type PanelActions = ReturnType<typeof createPanelState>['actions'];

/**
 * The AI panel's conversation and what goes with it: which AI, the conversation followed (@blog/agents/agent-sessions.mjs,
 * over the Agent Client Protocol), what is typed and told with it. The panel (AiPanel.tsx) draws `store`; its buttons
 * call `actions`. `api`: what it asks the server, `services`: what it uses of the shell and the browser (stand-ins in
 * a test: tests/ai-panel-state.test.ts). `models`, returned: what 设置 › AI asks of it (given to the
 * dialogs where it is made: wiring/ai-chat.ts, windows/window-main.ts).
 */
export function createPanelState(pane: HTMLElement, host: AiPanelHost, api: ConversationApi, services: PanelServices) {
	// The choices kept; where storage is refused (a private window), the panel starts afresh each visit.
	const remembered = (key: string): string | null => services.storage.get(key);
	const remember = (key: string, value: string | null): void => services.storage.set(key, value);
	const referenceKey = (id: string) => 'retainnote.ai.references.v1.' + encodeURIComponent(id);
	function references(id?: string) {
		try {
			const values = id && JSON.parse(remembered(referenceKey(id)) ?? '[]');
			return Array.isArray(values) ? [...new Set<string>(values.filter(v => typeof v === 'string' && v.trim()))].slice(0, 5) : [];
		} catch {
			return [];
		}
	}
	const store: Store<PanelState> = createStore<PanelState>({
		agents: [],
		agent: '',
		shellSandbox: remembered(SHELL_SANDBOX_KEY) === 'true',
		conversation: null,
		items: [],
		opening: null,
		jumpToItem: null,
		currentContext: { article: null, selection: '', selectionLines: null },
		starting: false,
		status: { text: '', error: false },
		full: false,
		floating: false,
		note: null,
		referenceSlugs: [],
		draft: '',
		focusAsked: 0,
		favorites: readFavorites(services.storage),
		switching: false,
		pictures: [],
		files: [],
		quotes: [],
		pastes: [],
		chats: [],
		queued: [],
		queueHeld: false,
		nudged: 0,
		picking: { purpose: 'switch', at: 0 },
		asides: [],
		aside: null,
		delegations: [],
		comparing: null,
		alsoAsk: [],
		alsoLast: readAlsoLast(services.storage),
		agentModels: {},
		delegationSteps: {},
		retrying: [],
	});
	const get = store.get;
	const set = store.set;
	// Each conversation its own draft (kept as another is opened, back when it is opened again).
	const drafts = keepDrafts(store);
	// Only an unchanged, restored draft retries a send. Keep the original wire
	// request (including uploaded paths and widget snapshots) for this visit.
	type Retry = { said: Said; post: () => Promise<void>; steer: boolean };
	const failedSends = new Map<string, Retry>();
	function draftKey(said: Said) {
		return JSON.stringify([said.text, said.pictures.map(p => p.id), said.files.map(f => f.id),
			said.quotes, said.pastes, said.chats?.map(c => c.id), said.note, said.open, said.mentions, said.rewind, said.also]);
	}
	async function postMessage(id: string, attempt: Retry): Promise<void> {
		const received = sentAnnotations(id, attempt.said.text);
		try {
			await attempt.post();
		} catch (error) {
			if (attempt.said.order !== undefined) throw error;
			if (failedSends.size >= 20) failedSends.delete(failedSends.keys().next().value!);
			failedSends.set(id, attempt);
			throw error;
		}
		received();
	}
	// The models starred, changed on another device of the author's (where storage follows them: ai-panel.ts).
	services.storage.watch?.(FAVORITES_KEY, () => set({ favorites: readFavorites(services.storage) }));

	let unfollow: (() => void) | null = null;
	let starting: Promise<Conversation | null> | null = null;
	const queues = new Map<string, Pick<PanelState, 'queued' | 'queueHeld'>>();
	const outbox = panelOutbox(services.storage, () => host.toast(t('排队消息没能保存到本机，请先备份原文')));
	let unwatchQueue: (() => void) | undefined;
	const delivering = new Set<string>();
	type Queue = Pick<PanelState, 'queued' | 'queueHeld'>;
	/** Keep visit-only attachments in place, and pause anything recovered or claimed by another window. */
	function readQueue(chat: string, memory?: Queue): Queue {
		const rows = outbox.load(chat).filter((row) => !delivering.has(row.id));
		const stored = new Map(rows.map((row) => [row.id, row]));
		const queued: Said[] = [];
		for (const item of memory?.queued ?? []) {
			if (item.order === undefined) queued.push(item);
			else if (stored.has(item.id)) {
				queued.push(stored.get(item.id)!);
				stored.delete(item.id);
			}
		}
		queued.push(...stored.values());
		if (queued.every((row) => row.order !== undefined)) queued.sort((a, b) => a.order! - b.order! || a.id.localeCompare(b.id));
		return { queued, queueHeld: !!queued.length && (!!memory?.queueHeld || stored.size > 0 || queued.some((item) => item.claim)) };
	}
	function syncQueue(chat: string): void {
		if (get().conversation?.id === chat) set(readQueue(chat, get()));
		else queues.set(chat, readQueue(chat, queues.get(chat)));
	}
	/** The AIs and conversations read (once; again after a failure): what is said waits for it. */
	let loading: Promise<void> | null = null;
	/** The conversation chosen being found, to be followed (open): what is said waits for it. */
	let showing: Promise<void> = Promise.resolve();
	/** A conversation was asked for (open, newChat): none is begun or taken up by itself once the list is read. */
	let asked = false;

	/**
	 * The conversations lately shown, or looked at ahead (`prefetch`: the pointer on one in the list), as they were last
	 * seen, the latest last; RECENT of them at most. One of them opened again is drawn at once from here, its stream
	 * (its `all`, a moment later) putting right what changed since.
	 */
	const recent = new Map<string, Seen>();
	function keepSeen(id: string, seen: Seen): void {
		recent.delete(id);
		recent.set(id, seen);
		for (const old of recent.keys()) {
			if (recent.size <= RECENT) break;
			recent.delete(old);
		}
	}
	/** The conversation shown, as it is now, kept with those seen lately (once what was said in it is here). */
	function keepShown(): void {
		const { conversation, items, opening, asides, delegations } = get();
		if (conversation && opening === null && items.length) keepSeen(conversation.id, { conversation, items, asides, delegations });
	}
	/** The one looked at ahead now (its stream, closed once all of it is here). */
	let ahead: { id: string; stop: () => void } | null = null;
	/**
	 * The conversation `id`, as the list has it, as it was seen lately, or as the server says it (null: there is none,
	 * deleted): not the whole list read to find one.
	 */
	async function findConversation(id: string): Promise<Conversation | null> {
		const known = host.listed?.(id) ?? recent.get(id)?.conversation;
		if (known) return known;
		try {
			return await api.conversationSummary(id);
		} catch (error) {
			if ((error as { status?: number }).status === 404) return null;
			throw error;
		}
	}

	/** `agent` among the panel's now (the server turned it on): the list read again, and that AI gone on with, `said`. */
	function takeUp(agent: string, said: string): void {
		loading = null;
		void load().then(() => {
			if (!get().agents.some((entry) => entry.id === agent)) return;
			remember(AGENT_KEY, agent);
			set({ agent });
			void beginAfresh();
			host.toast(said);
		});
	}

	/** What 设置 › AI tells: the service `agent` begins on chosen, for conversations begun with it from now on. */
	const modelsHost: ModelsHost = {
		runInTerminal: (command) => host.runInTerminal(command),
		saved(agent, name) {
			// What was saved is for conversations begun from now on: one begun with that AI, with it.
			if (get().agent === agent) beginAfresh();
			host.toast(name ? t('AI 面板的 {agent} 新对话改用「{name}」', { agent: agent === 'pi' ? 'pi' : agent === 'codex' ? 'Codex' : agent === 'opencode' ? 'OpenCode' : 'Claude Code', name }) : t('已保存'));
		},
		connected(agent, name, said) {
			takeUp(agent, said ?? t('已登录{name}：AI 面板现在用它', { name }));
		},
	};

	function say(text: string, error = false, retry?: PanelState['status']['retry'], plain = false): void {
		set({ status: { text, error, ...(retry ? { retry } : {}), ...(plain ? { plain } : {}) } });
	}
	// Which model, which service, how hard it thinks, the models starred (model-choice.ts).
	const models = createModelChoice({ get, set, say, host, api, remember, remembered, sessionSaid: () => sessionSaid() });
	const { currentService, switchTo, setOption } = models;

	/** Its connection to the server gone (followConversation follows it again): said until it is back. */
	let lost = false;
	/** How long before the AIs and conversations are read again, the AI's part of the server away (started, replaced). */
	let readAgain = 2000;


	function load(): Promise<void> {
		loading ??= read();
		return loading;
	}

	function preferredAgent(known: Awaited<ReturnType<ConversationApi['listConversations']>>): string {
		const chosen = remembered(AGENT_KEY);
		return known.agents.find(({ id }) => id === chosen)?.id ?? known.agents.find(({ id }) => id === known.default)?.id ?? known.agents[0]?.id ?? '';
	}

	async function read(): Promise<void> {
		try {
			const known = await api.listConversations();
			const agents = known.agents;
			set({ agentModels: modelsByAgent(known.conversations) });
			set({ agents, agent: preferredAgent(known) });
			if (!agents.length) {
				say(t('没有能在面板里用的 AI'));
				return;
			}
			// The one left open, kept in chats/ across restarts.
			const kept = known.conversations.find((entry) => entry.id === remembered(CONVERSATION_KEY));
			// Spoken to while the list was read, or one asked for (open, newChat): that one is the one.
			if (get().conversation || starting || asked) return;
			readAgain = 2000;
			if (kept) follow(kept);
			else void begin();
		} catch (error) {
			loading = null;
			say(error instanceof Error ? error.message : t('读不到 AI 列表'));
			// The AI's part away a moment (being started, being replaced): read again by itself till it answers.
			if (aiAway(error)) {
				const stop = services.every(() => {
					stop();
					if (!loading) void load();
				}, readAgain);
				readAgain = Math.min(readAgain * 2, 15_000);
			}
		}
	}

	/** A new conversation with the AI chosen, in the article open; the one before goes on in the list. */
	function begin(): Promise<Conversation | null> {
		const agent = get().agent;
		follow(null);
		set({ starting: true });
		say(t('正在启动 {name}…', { name: get().agents.find((entry) => entry.id === agent)?.name ?? 'AI' }));
		// Listed (AI 问答) once something is said in it, not before.
		const started = api.startConversation(agent, { shellSandbox: get().shellSandbox }).then(chosenAgain).then(
			(made) => {
				if (starting === started) {
					starting = null;
					set({ starting: false });
					follow(made, undefined, true);
				}
				return made;
			},
			(error: unknown) => {
				if (starting !== started) return null;
				starting = null;
				set({ starting: false });
				// The AI's part away a moment: said gently (nothing wrong with the AI), 重试 offered all the same.
				say(error instanceof Error ? error.message : t('没能启动'), !aiAway(error), 'start', aiAway(error));
				return null;
			},
		);
		starting = started;
		return started;
	}

	/** A goal counts as content even before the first prompt. A conversation being opened may have content on its way. */
	function spokenIn(): boolean {
		const { conversation, items, opening } = get();
		return items.length > 0 || Boolean(conversation?.goal) || (conversation !== null && opening === conversation.id);
	}

	/** Another conversation begun; the one shown, never spoken to, let go (no empty 新对话 left behind). */
	function beginAfresh(): Promise<Conversation | null> {
		const { conversation } = get();
		const unused = conversation && !spokenIn() ? conversation : null;
		const made = begin();
		if (unused) void api.closeConversation(unused.id).catch(() => {});
		return made;
	}

	/** A conversation just begun, given the options the author chose last time for its AI (those it still has). */
	async function chosenAgain(made: Conversation): Promise<Conversation> {
		let chosen: Record<string, string> = {};
		try {
			chosen = JSON.parse(remembered(OPTIONS_KEY(made.agent.id)) ?? '{}') as Record<string, string>;
		} catch {
			// Kept wrong: as the AI offers them.
		}
		let now = made;
		for (const option of made.configOptions) {
			const air = (option._meta?.jetbrains as { air?: { recommendedValue?: unknown } } | undefined)?.air;
			const recommended = typeof air?.recommendedValue === 'string' ? air.recommendedValue : undefined;
			const value = chosen[option.id] ?? recommended;
			if (typeof value !== 'string' || value === option.currentValue || !SHOWN_OPTIONS.includes(option.category ?? option.id)) continue;
			const choices = (option.options ?? []).flatMap((entry) => ('options' in entry ? entry.options : [entry]));
			if (!choices.some((choice) => choice.value === value)) continue;
			now = await api.setConversationOption(made.id, option.id, value).catch(() => now);
		}
		return now;
	}

	/**
	 * Shows `next` (or nothing yet), following it. Until what was said in it is here (its first `all`), it is being
	 * opened (`opening`): not shown as one nothing was said in (the welcome); `fresh`: one just begun, nothing said in it.
	 * One seen lately is drawn at once as it was (`recent`), its `all` putting it right; the one left, kept so.
	 */
	function follow(next: Conversation | null, itemToShow?: string, fresh = false): void {
		if (get().rewinding) finishPreview();
		// A late start may still finish, but no longer owns the panel or its composer.
		starting = null;
		unfollow?.();
		unfollow = null;
		keepShown();
		const { conversation, queued, queueHeld } = get();
		if (conversation && queued.length) queues.set(conversation.id, { queued, queueHeld });
		unwatchQueue?.();
		const queue = next && readQueue(next.id, queues.get(next.id));
		if (next) unwatchQueue = outbox.watch(next.id, () => syncQueue(next.id));
		if (next) queues.delete(next.id);
		if (next && ahead?.id === next.id) ahead.stop();
		const seen = next && !fresh ? recent.get(next.id) : undefined;
		set({ conversation: next, referenceSlugs: references(next?.id), starting: false, queued: queue?.queued ?? [], queueHeld: queue?.queueHeld ?? false, items: seen?.items ?? [], opening: next && !fresh ? next.id : null, asides: seen?.asides ?? [], aside: null, jumpToItem: null, delegations: seen?.delegations ?? [], comparing: null, delegationSteps: {}, retrying: [] });
		if (!host.split) remember(CONVERSATION_KEY, next?.id ?? null);
		if (next) host.followed?.(next.id);
		sessionSaid();
		if (next) unfollow = api.followConversation(next.id, (event) => {
			if (get().conversation?.id !== next.id) return;
			receive(event);
			if (event.type !== 'all' || !itemToShow) return;
			const item = itemToShow;
			itemToShow = undefined;
			if (event.items.some((entry) => entry.id === item)) set({ jumpToItem: item });
			else host.toast(t('原消息已不在这段对话里'));
		});
	}

	/** Words streaming in, by item: drawn once a frame, not once a piece. */
	const pieces = new Map<string, string>();
	let framed = false;
	function flushPieces(): void {
		framed = false;
		if (!pieces.size) return;
		set({ items: get().items.map((item) => (pieces.has(item.id) && 'text' in item ? { ...item, text: item.text + pieces.get(item.id)! } : item)) });
		pieces.clear();
	}

	function receive(event: ConversationEvent): void {
		// Its 子 AI (their card): kept apart from what was said.
		if (event.type === 'delegations' || event.type === 'delegation') {
			set({ delegations: event.type === 'delegations' ? event.delegations : withDelegation(get().delegations, event.delegation) });
			return;
		}
		// What one of them is doing (its latest step, the files it changed).
		if (event.type === 'delegation-step') {
			const { type: _type, id, ...step } = event;
			set({ delegationSteps: { ...get().delegationSteps, [id]: step } });
			return;
		}
		if (event.type !== 'append') flushPieces();
		// What it shows of the conversation (its items, the 问问 kept with it), as the event changes it.
		const was = get();
		const change = followedAfter(was, event);
		// What was said in the one being opened is here: opened.
		if (change) set(event.type === 'all' ? { ...change, opening: null } : change);
		switch (event.type) {
			case 'all':
			case 'resumed':
				lost = false;
				// A queued turn may have finished while another chat was on screen.
				if (event.session.state !== 'running' && (was.opening === event.session.id || was.conversation?.state === 'running' || was.conversation?.pendingModel)) advanceQueue(event.session);
				break;
			case 'lost':
				lost = true;
				break;
			case 'item': {
				const { conversation } = get();
				// Something said: the conversation is listed now.
				if (event.item.kind === 'user' && conversation) host.changed?.(conversation.id);
				break;
			}
			case 'append':
				pieces.set(event.id, (pieces.get(event.id) ?? '') + event.text);
				if (!framed) {
					framed = true;
					services.nextFrame(flushPieces);
				}
				return;
			case 'session': {
				const before = was.conversation;
				if (before?.id === event.session.id && (before.title !== event.session.title || before.updated !== event.session.updated)) host.changed?.(event.session.id);
				if (before?.state === 'running' && event.session.state === 'running') runningSince ??= Date.now();
				if (before?.state !== 'running' && event.session.state === 'running') {
					runningSince = Date.now();
					// A stop asked of a turn before this one (that never came to it) does not hold this one's queue.
					stopAsked.delete(event.session.id);
				}
				if (before?.state === 'running' && event.session.state !== 'running') {
					runningSince = null;
					host.turnOver?.();
					// A scheduled task's run that found nothing ([quiet]): not called for; one that found something, told of by the
					// task (消息: server/notify/automation-notices.mjs), not twice.
					const answer = get().items.findLast((item) => item.kind === 'message');
					const quiet = answer?.kind === 'message' && splitQuiet(answer.text).quiet;
					const asked = get().items.findLast((item) => item.kind === 'user' && !item.steer);
					const automated = asked?.kind === 'user' && asked.via === AUTOMATION_VIA;
					if ((event.session.state === 'idle' || event.session.state === 'saved') && !quiet && !automated) host.attention?.({ kind: 'done', title: event.session.title || t('AI 做完了') });
					// Its turn over: what was said meanwhile, said now; stopped by the author (■, Esc), it waits for them
					// (they stopped it to have it stop, not to go on with the next thing), until 发出 or taken back.
					advanceQueue(event.session);
				} else if (before?.pendingModel && !event.session.pendingModel) {
					advanceQueue(event.session);
				}
				break;
			}
		}
		sessionSaid();
	}

	/**
	 * The author stopped it (■, Esc; not 立刻发, which stops it to say its words): what is queued is not said by itself
	 * once it has stopped (`queueHeld`).
	 */
	const stopAsked = new Set<string>();
	const stopToSend = new Set<string>();
	function advanceQueue(session: Conversation): void {
		const [next, ...rest] = get().queued;
		const forced = session.pendingModel ? stopToSend.has(session.id) : stopToSend.delete(session.id);
		const lastTurn = next && get().items.findLast((item) => item.kind === 'user' && !item.steer);
		// A stop from another window also holds the queue. Only 立刻发 deliberately stops to send.
		const held = stopAsked.delete(session.id) || (!forced && lastTurn?.kind === 'user' && lastTurn.turn?.ended === 'stopped');
		if (next && (held || session.modelSwitchFailed || session.contextOverflow || next.claim || get().rewinding)) set({ queueHeld: true });
		else if (next && session.state === 'idle' && !session.pendingModel && !session.queuedPrompts?.length && !get().queueHeld) {
			set({ queued: rest });
			void dispatchQueued(session, next);
		}
	}

	/** Mark delivery as uncertain before the HTTP call. A failure stays in the queue with the same request ID. */
	async function dispatchQueued(owner: Conversation, said: Said, steer = false): Promise<void> {
		if (delivering.has(said.id)) return;
		delivering.add(said.id);
		const failures = models.failures(owner.id);
		try {
			await outbox.deliver(owner.id, said, steer, () => steer
				? postMessage(owner.id, { said, steer, post: () => api.tellConversation(owner.id, said.text, {}, { steer: true, requestId: said.id }) })
				: send(said, owner), async () => {
				// A change of model or options under way waited for before it is claimed: not sent as that failed, it is still
				// queued, not of unknown outcome. One that failed while another window was sending counts too.
				if (steer) return true;
				await models.settled(owner.id);
				if (models.failures(owner.id) === failures) return true;
				restoreQueued(owner.id, { said, before: [] });
				if (get().conversation?.id === owner.id) set({ queueHeld: true });
				else queues.set(owner.id, { queued: queues.get(owner.id)?.queued ?? [], queueHeld: true });
				return false;
			});
		} catch (error) {
			host.toast(error instanceof Error ? error.message : t('未收到发送回执，请先核对对话'));
		} finally {
			delivering.delete(said.id);
			if (said.order !== undefined) syncQueue(owner.id);
		}
	}
	/**
	 * The card the author was sent back to (Enter in the input while it waited, the words kept): said in the status line
	 * until it is answered.
	 */
	let nudgedAt: string | null = null;

	/** The status line, as the conversation is. */
	/** Since when its turn has gone on (said in the status, and ticked); null when it is not at work. */
	let runningSince: number | null = null;
	let ticking: (() => void) | null = null;

	function sessionSaid(): void {
		const { conversation, items } = get();
		const running = conversation?.state === 'running';
		// What waits for the author, said to them if the panel is not in sight.
		const waiting = items.find(
			(item): item is Extract<ConversationItem, { kind: 'permission' | 'question' }> => (item.kind === 'permission' && !item.chosen) || (item.kind === 'question' && !item.answer),
		);
		if (waiting) host.attention?.({ kind: 'asking', title: waiting.kind === 'permission' ? waiting.title : waiting.message });
		// How long it has been at work: said each second, after the first few.
		if (running) {
			runningSince ??= Date.now();
			ticking ??= services.every(sessionSaid, 1000);
		} else if (ticking) {
			ticking();
			ticking = null;
		}
		// Gone on with by itself once it is back (the AI's part being replaced, say): said gently, nothing taken away.
		if (lost) return say(t('和 RetainNote 服务器断开了，正在重新连上…'), false, undefined, true);
		if (conversation?.state === 'starting' && items.length) say(t('正在接上之前的对话（启动 {name}）…', { name: conversation.agent.name }));
		else if (conversation?.state === 'starting' || (!conversation && starting)) {
			// Said by begin().
		} else if (conversation?.state === 'failed') say(conversation.error || t('它停了'), true, items.some((item) => item.kind === 'user') ? 'last' : 'start');
		else if (conversation?.state === 'closed') say(t('这个对话停下了；再说话会接着聊'));
		else if (running) {
			// How long it has been at it is the clock at the end of the conversation (TurnChrome.tsx RunningClock); here
			// only the subagents at work, counted: what is waited for.
			const agents = items.flatMap((item) => (item.kind === 'tool' && item.subagents ? item.subagents : [])).filter((agent) => agent.status === 'running' || agent.status === 'waiting').length;
			const nudged = nudgedAt ? items.find((item) => item.id === nudgedAt && ((item.kind === 'permission' && !item.chosen) || (item.kind === 'question' && !item.answer))) : undefined;
			if (!nudged) nudgedAt = null;
			const said = nudged
				? nudged.kind === 'permission'
					? t('AI 在等你点上面的「允许」或「拒绝」；你打的字留着，回答完再发')
					: t('AI 在等你回答上面的问题；你打的字留着，回答完再发')
				: agents
					? t('{count} 个子代理在跑', { count: agents })
					: '';
			if (get().status.text !== said) say(said);
		}
		else say('');
	}

	/** `queue`: while it works, said once it is done (⌘Enter), not as words in between. */
	async function submit(queue = false): Promise<void> {
		const { draft, pictures, files, quotes, pastes: attached, chats, note } = get();
		const preview = get().rewinding;
		if (preview?.sending) return;
		const text = draft.trim();
		// Never append note data to a slash command. Keep these excerpts in the
		// current draft, including when the command itself is queued.
		const preserved = text.startsWith('/') ? attached.filter(paste => snapshotLabel(paste)) : [];
		const pastes = preserved.length ? attached.filter(paste => !snapshotLabel(paste)) : attached;
		if (!text && !pastes.length && !pictures.length && !files.length) return;
		// /goal: the RetainNote's, not the AI's (its goal set, shown, paused…), whether or not it is at work.
		const goalAsked = GOAL_COMMAND.exec(text);
		if (goalAsked && !preview) return goal(parseGoalCommand(goalAsked[1] ?? ''), draft);
		const also = get().alsoAsk;
		if (also.length) {
			remember(ALSO_LAST_KEY, JSON.stringify(also));
			set({ alsoLast: also });
		}
		// The page open as it is said (said later, waiting for the AI to finish: the page it was said of).
		const open = get().currentContext.article?.slug;
		const said: Said = { id: crypto.randomUUID(), text, mentions: mentionsIn(text, host.articles()), pictures, files, quotes, pastes, ...(chats.length ? { chats } : {}), ...(note ? { note } : {}), ...(open ? { open } : {}), ...(also.length ? { also } : {}) };
		const shown = get().conversation;
		if (shown?.groupChat && pastes.some(snapshotLabel)) return host.toast(t('群聊不支持笔记摘录，请先移除引用'));
		// It waits for the author to answer a card above the input: what is typed goes to that card, not past it (said
		// in between, it would never be read: the AI is stuck on the card).
		if (preview) {
			if (!shown || shown.state === 'running' || shown.state === 'starting' || shown.pendingModel || get().switching) return host.toast(t('请等当前操作结束后再改问'));
			said.rewind = preview.target;
			const retry = failedSends.get(shown.id);
			failedSends.delete(shown.id);
			const same = retry && draftKey(retry.said) === draftKey(said);
			set({ rewinding: { ...preview, sending: true }, draft: '', pictures: [], files: [], quotes: [], pastes: preserved, chats: [], note: null, alsoAsk: [] });
			return send(same ? retry.said : said, shown, same ? retry.post : undefined);
		}
		const asking = waitingAsk(shown, get().items);
		if (asking) return answerTyped(asking, said, draft);
		// Resolve pins at submission. A queued question keeps this exact set even if pins change later.
		if (shown && !shown.groupChat && !text.startsWith('/') && get().referenceSlugs.length) {
			const pages = host.articles();
			for (const slug of get().referenceSlugs) {
				if (slug === note?.article.slug || said.mentions.some(page => page.slug === slug)) continue;
				const page = pages.find(entry => entry.slug === slug);
				if (!page) return host.toast(t('固定的参考页已失效，请先移除或重新选择'));
				said.mentions.push({ slug, title: page.title });
			}
		}
		if (shown) {
			const retry = failedSends.get(shown.id);
			failedSends.delete(shown.id);
			if (retry && !queue && draftKey(retry.said) === draftKey(said)) {
				set({ draft: '', pictures: [], files: [], quotes: [], pastes: preserved, chats: [], note: null, alsoAsk: [] });
				if (retry.steer) return steer(shown.id, retry.said);
				return send(retry.said, shown, retry.post);
			}
		}
		if (shown?.pendingModel && shown.state !== 'running') return host.toast(t('正在切换下轮模型，请稍候'));
		if (shown?.state === 'running') {
			// While it works: to one that can take it, words it reads as soon as it can (插话); else said once it is done (with
			// what it takes: the pictures, the files, the articles named, whose files words in between do not tell).
			// Words in between go to it alone (the others asked too: with what is said once it is done).
			if (!queue && !also.length && shown.canSteer && steerable(said)) await steer(shown.id, said);
			else set({ queued: [...get().queued, outbox.enqueue(shown.id, said)], draft: '', pictures: [], files: [], quotes: [], pastes: preserved, chats: [], note: null, alsoAsk: [] });
			return;
		}
		set({ draft: '', pictures: [], files: [], quotes: [], pastes: preserved, chats: [], note: null, alsoAsk: [] });
		await send(said);
	}

	/**
	 * Typed in the input and sent while a card waits: a question that takes words of one's own (ownWordsField) answered
	 * with them; else (leave asked, a question of choices only, or pictures and files with the words) not sent: the
	 * words kept in the input, the card shown (flashed) and the status line saying what it waits for.
	 */
	async function answerTyped(asking: Asking, said: Said, typed: string): Promise<void> {
		const field = asking.kind === 'question' ? ownWordsField(asking.schema) : null;
		const wordsOnly = !said.pictures.length && !said.files.length && !said.quotes.length && said.pastes.every(paste => snapshotLabel(paste)) && !said.chats?.length;
		if (field && wordsOnly && said.text) {
			const answered = await answerQuestion(asking.id, { action: 'accept', content: { [field]: said.text } });
			// Gone: out of the input (unless typed on meanwhile); else left there to be sent again.
			if (answered && get().draft === typed) set({ draft: '' });
			return;
		}
		nudgedAt = asking.id;
		set({ nudged: get().nudged + 1 });
		sessionSaid();
	}

	/** A question it asked, answered; whether the answer went. An answer with nothing chosen or written is not sent. */
	function answerQuestion(item: string, answer: Parameters<ConversationApi['answerQuestion']>[2]): Promise<boolean> {
		const shown = get().conversation;
		if (!shown) return Promise.resolve(false);
		if (answer.action === 'accept') {
			const asked = get().items.find((entry) => entry.id === item);
			if (asked?.kind === 'question' && !formAnswer(asked.schema, answer.content)) {
				host.toast(t('先选一个，或者自己写一句'));
				return Promise.resolve(false);
			}
		}
		return api.answerQuestion(shown.id, item, answer).then(
			() => true,
			(error: unknown) => {
				host.toast(error instanceof Error ? error.message : t('没能回答'));
				return false;
			},
		);
	}

	/** Back where it was typed, not said (failed, or taken back from the queue). */
	function unsay(said: Said): void {
		set({ draft: said.text, pictures: said.pictures, files: said.files, quotes: said.quotes, pastes: said.pastes, chats: said.chats ?? [], note: said.note ?? null });
	}

	/**
	 * The conversation what is said goes to: the one shown, once it is followed (the AIs read first, the tab just opened);
	 * one over goes on (its agent started again), unless nothing was said in it: then, and with none, one begun.
	 */
	async function addressee(): Promise<Conversation | null> {
		const { conversation: shown, opening } = get();
		if (starting) return starting;
		const opened = showing;
		await load();
		await opened;
		const changing = get().conversation;
		if (changing) await models.settled(changing.id);
		const target = get().conversation;
		if (shown && shown.id !== target?.id) return shown;
		if (!shown && opening && opening !== target?.id) return null;
		if (!target || ((target.state === 'closed' || target.state === 'failed') && !spokenIn())) return starting ?? begin();
		return starting ?? target;
	}

	async function send(said: Said, owner?: Conversation, retry?: Retry['post']): Promise<void> {
		const { text, mentions: named, quotes, pastes, note } = said;
		const opening = get().opening;
		// Another model, how hard it thinks… chosen just before: said once that is done. Waited for from here on, so that
		// one that fails is known of whatever `addressee` waits for.
		const to = owner ?? get().conversation;
		const waits = to !== null && models.isChanging(to.id);
		const settled = waits ? models.settled(to.id) : null;
		if (waits && !get().switching) say(t('正在改设置，改好就发出…'));
		const target = owner ?? await addressee();
		const notChanged = settled && await settled;
		if (waits && !notChanged && get().conversation?.id === to.id) sessionSaid();
		// Its AI not started (said in the status line, 重试 there): what was written kept for when it is.
		if (!target) return drafts.restore(opening, said);
		const widgets = said.alone || retry ? [] : toldSince(target.id);
		// The page open, given or not (the chip only shown): the AI told which it is, not its words (retainnote-agents.mjs).
		const open = said.alone ? undefined : (said.open ?? (said.order === undefined ? get().currentContext.article?.slug : undefined));
		try {
			// Not said to the model (or with the permissions) the author has just chosen to leave: back in the input, to be sent again.
			if (notChanged) throw new Error(t('没有发出：{error}', { error: notChanged }));
			// The agent reads from disk. An explicit attachment or @ reference may still be in the autosave window.
			const editing = host.article()?.slug;
			if (editing && (note?.article.slug === editing || named.some((page) => page.slug === editing))
				&& host.flushArticle && !(await host.flushArticle())) {
				throw new Error(t('文章还有修改未能保存，请先保存再发送'));
			}
			if (target.groupChat) {
				if (said.pictures.length || said.files.length || said.chats?.length || said.kept?.length || said.keptFiles?.length) {
					throw new Error(t('群聊目前只支持文字消息，请先移除附件'));
				}
				const page = note ? `当前文章：《${note.article.title}》（slug: ${note.article.slug}）` : ''; // i18n-ignore: for the AI
				const selection = note?.selection?.text ? `选中的内容：\n${note.selection.text}` : ''; // i18n-ignore: for the AI
				const words = [...quotes, page, selection, text, ...pastes].filter((part) => part.trim()).join('\n\n');
				await postMessage(target.id, { said, steer: false, post: retry ?? (() => api.tellGroupChat(target.id, words, said.id)) });
				return;
			}
			const pictures = retry ? [] : [...(said.kept ?? []), ...(await Promise.all(said.pictures.map((picture) => api.keepConversationPicture(target.id, picture.blob))))];
			const files = retry ? [] : [...(said.keptFiles ?? []), ...(await Promise.all(said.files.map((attachment) => api.keepConversationFile(target.id, attachment.file))))];
			const post = retry ?? (() => api.tellConversation(
				target.id,
				text,
				{
					...(note ? { article: note.article.slug } : {}),
					...(open ? { open } : {}),
					...(note?.selection ? { selection: note.selection } : {}),
					...(named.length ? { mentions: named.map((entry) => entry.slug) } : {}),
					...(widgets.length ? { widgets } : {}),
				},
				{ requestId: said.id, pictures, files, quotes, pastes, ...(said.rewind ? { rewind: said.rewind } : {}), ...(said.chats?.length ? { chats: said.chats.map((chat) => chat.id) } : {}) },
			));
			await postMessage(target.id, { said, steer: false, post });
			if (said.rewind && get().rewinding?.target === said.rewind) finishPreview(true);
			for (const picture of said.pictures) URL.revokeObjectURL(picture.url);
			// 同时问几个 AI: the same words to them too, as the author's (only reading; their card at the end of this turn).
			if (said.also?.length) {
				const task = [...quotes, text, ...pastes].filter((part) => part.trim()).join('\n\n');
				try {
					const { delegations } = await api.delegateTo(target.id, said.also.map((pick) => ({ id: pick.agent, ...(pick.role?.trim() ? { role: pick.role.trim() } : {}), ...(pick.model ? { model: pick.model, modelName: pick.modelName ?? pick.model } : {}) })), task, { readOnly: true, requestId: said.id });
					if (get().conversation?.id === target.id) {
						let now = get().delegations;
						for (const delegation of delegations) now = withDelegation(now, delegation);
						set({ delegations: now });
					}
				} catch (error) {
					host.toast(error instanceof Error ? error.message : t('没能让别的 AI 一起回答'));
				}
			}
		} catch (error) {
			if (said.order !== undefined) throw error;
			if (said.rewind) {
				const preview = get().rewinding;
				if (preview?.target === said.rewind) {
					set({ rewinding: { ...preview, sending: false }, alsoAsk: said.also ?? [], draft: [said.text, get().draft].filter(Boolean).join('\n\n'),
						pictures: [...said.pictures, ...get().pictures], files: [...said.files, ...get().files], quotes: [...said.quotes, ...get().quotes], pastes: [...said.pastes, ...get().pastes], chats: [...(said.chats ?? []), ...get().chats], note: said.note ?? get().note });
				}
				return host.toast(error instanceof Error ? error.message : t('没能改问，原对话仍保留'));
			}
			drafts.restore(target.id, said);
			if (get().conversation?.id !== target.id) return host.toast(error instanceof Error ? error.message : t('没发出去'));
			if (said.also?.length && !get().alsoAsk.length) set({ alsoAsk: said.also });
			say(error instanceof Error ? error.message : t('没发出去'), !aiAway(error), 'send', aiAway(error));
		}
	}

	/** The last turn, gone wrong or stopped, gone on with where it was (重试, 继续): nothing said again. */
	async function again(): Promise<void> {
		const shown = get().conversation;
		if (!shown || shown.state === 'running') return;
		if (models.isChanging(shown.id) && await models.settled(shown.id)) return;
		try {
			await api.againConversation(shown.id);
		} catch (error) {
			say(error instanceof Error ? error.message : t('没能重试'), !aiAway(error), undefined, aiAway(error));
		}
	}

	// Kettu src/renderer/src/app/actions.ts putBackRewound. A preview never replaces the synced draft.
	function finishPreview(sent = false): void {
		const now = get();
		if (!now.rewinding) return;
		const before = drafts.current();
		if (!sent) for (const picture of now.pictures) URL.revokeObjectURL(picture.url);
		set({ ...before, rewinding: null, focusAsked: now.focusAsked + 1,
			...(sent ? { draft: [before.draft, now.draft].filter(Boolean).join('\n\n'), pictures: [...before.pictures, ...now.pictures], files: [...before.files, ...now.files],
				quotes: [...before.quotes, ...now.quotes], pastes: [...before.pastes, ...now.pastes], chats: [...before.chats, ...now.chats], note: now.note ?? before.note } : {}) });
	}

	/**
	 * 回到这里，改一改再问: the conversation gone back to before `item` (what the author said), what was said there put
	 * back in the input; asked first, with the files the AI changed since, whether they go back too.
	 */
	async function rewind(item: string): Promise<void> {
		const { conversation: shown, items } = get();
		if (!shown) return;
		if (get().rewinding) return host.toast(t('请先完成或撤销当前改问'));
		if (shown.state === 'running' || shown.state === 'starting') return host.toast(t('它还在做事：等它做完，或者先停下'));
		const at = items.findIndex((entry) => entry.id === item);
		if (at < 0) return;
		const since = items.slice(at);
		const left = (files: ChangedFile[], undone: string[] | undefined) => files.filter((file) => !(undone ?? []).includes(file.path)).map((file) => file.path);
		// The notes' by their paths, the conversation's own folder's said to be there.
		const files = [...new Set(since.flatMap((entry) => (entry.kind === 'changes' ? [...left(entry.files, entry.undone), ...(entry.workspace ? left(entry.workspace.files, entry.workspace.undone).map(inWorkspace) : [])] : [])))];
		const turns = since.filter((entry) => entry.kind === 'user' && !entry.steer).length;
		const choice = await services.askRewind(turns, files);
		if (!choice || get().conversation?.id !== shown.id) return;
		if (choice === 'talk') {
			const asked = since[0];
			if (asked.kind !== 'user' || asked.steer || shown.groupChat) return host.toast(t('这句话不能改问'));
			if (shown.historyVersion !== get().conversation?.historyVersion || get().items.at(-1)?.id !== items.at(-1)?.id) return host.toast(t('对话已有变化，请检查后再试'));
			const target = { item, tail: items.at(-1)!.id, version: shown.historyVersion ?? '' };
			set({ rewinding: { target, original: asked.text, turns }, draft: asked.text, quotes: asked.quotes ?? [], pastes: asked.pastes ?? [],
				pictures: [], files: [], chats: [], note: null, focusAsked: get().focusAsked + 1, queueHeld: get().queued.length > 0 });
			if (asked.pictures?.length || asked.files?.length || asked.context?.selection) host.toast(t('请重新附上需要的文件、图片或选区'));
			return;
		}
		try {
			const back = await api.rewindConversation(shown.id, item, choice === 'files');
			set({ draft: back.text, quotes: back.quotes, focusAsked: get().focusAsked + 1 });
			const restored = back.restored.length + (back.workspace?.restored.length ?? 0);
			if (back.failed.length) host.toast(t('有 {count} 个文件放不回去：{paths}', { count: back.failed.length, paths: back.failed.map(failedPath).join('、') }));
			else if (restored) host.toast(t('已退回 {count} 个文件', { count: restored }));
		} catch (error) {
			host.toast(error instanceof Error ? error.message : t('没能回退'));
		}
	}

	/** 另开对话: a conversation of its own through the turn of `item`, shown; this one left as it is. */
	async function fork(item: string): Promise<void> {
		const shown = get().conversation;
		if (!shown) return;
		try {
			const made = await api.forkConversation(shown.id, item);
			follow(made);
			host.changed?.(made.id);
			host.toast(t('已另开一个对话，原来的那个照旧'));
		} catch (error) {
			host.toast(error instanceof Error ? error.message : t('没能另开对话'));
		}
	}

	async function openForkOrigin(): Promise<void> {
		const shown = get().conversation;
		const origin = shown?.forkOrigin;
		if (!origin) return;
		try {
			const source = await findConversation(origin.conversationId);
			if (get().conversation?.id !== shown.id) return;
			if (source) follow(source, origin.itemId);
			else host.toast(t('找不到原对话（可能已经删了）'));
		} catch (error) {
			host.toast(error instanceof Error ? error.message : t('读不到原对话'));
		}
	}

	/**
	 * What a turn changed put back (`picked`: the notes' and its own folder's, or all of it); those changed again since,
	 * asked about first.
	 */
	async function undoChanges(item: string, picked: ChangesPicked, of?: string): Promise<void> {
		const shown = of ? { id: of } : get().conversation;
		if (!shown) return;
		try {
			let done = await api.undoConversationChanges(shown.id, item, picked);
			const since = [...done.changedSince, ...(done.workspace?.changedSince ?? []).map(inWorkspace)];
			if (since.length) {
				if (!services.confirm(t('这些文件在这一轮之后又改过：\n{paths}\n撤销会把之后的改动也一起去掉。还是撤销？', { paths: since.join('\n') }))) return;
				done = await api.undoConversationChanges(shown.id, item, picked, true);
			}
			const restored = done.restored.length + (done.workspace?.restored.length ?? 0);
			if (done.failed.length) host.toast(t('有 {count} 个文件放不回去：{paths}', { count: done.failed.length, paths: done.failed.map(failedPath).join('、') }));
			else if (restored) host.toast(t('已撤销 {count} 个文件的改动', { count: restored }));
		} catch (error) {
			host.toast(error instanceof Error ? error.message : t('没能撤销'));
		}
	}

	/** The conversation `id` shown (found by 搜索对话, a task's run, imported); not there now: said, unless `quiet`. */
	function showFound(id: string, { quiet = false }: { quiet?: boolean } = {}): void {
		if (get().conversation?.id === id) return;
		void findConversation(id).then(
			(found) => {
				if (found) follow(found);
				else if (!quiet) host.toast(t('没有这个对话了'));
			},
			(error: unknown) => host.toast(error instanceof Error ? error.message : t('读不到对话')),
		);
	}

	/** 搜索对话: the one chosen shown. */
	function search(): void {
		services.searchChats(showFound);
	}

	/**
	 * 定时任务: a new task's AI and model those of the panel now (the conversation shown's model, if it is with that AI); a
	 * run's conversation shown here.
	 */
	function scheduledTasks(open: (id: string) => void = showFound, { agent, agents, conversation }: Pick<PanelState, 'agent' | 'agents' | 'conversation'> = get()): void {
		const chosen = chosenAI(services.storage);
		const model = conversation?.agent.id === agent ? conversation.configOptions.find((option) => option.category === 'model' && option.type === 'select') : undefined;
		const models = (model?.options ?? []).flatMap((entry) => ('options' in entry ? entry.options : [entry])).map((choice) => ({ value: choice.value, name: choice.name }));
		services.scheduledTasks({
			open,
			chosen: { agent, options: { ...(chosen.agent === agent ? chosen.options : {}), ...(model ? { model: String(model.currentValue) } : {}) } },
			agents: agents.map(({ id, name }) => ({ id, name })),
			models,
		});
	}

	/** 导入其他 AI 的对话: the first of those imported shown (listed on the left too, as one followed is). */
	function importOthers(): void {
		services.importChats((ids, failed) => {
			const said = failed.length ? t('，{count} 个没能导入：{why}', { count: failed.length, why: failed[0] }) : '';
			if (ids[0]) showFound(ids[0], { quiet: true });
			host.toast(t('导入了 {count} 个对话', { count: ids.length }) + said);
		});
	}

	async function steer(id: string, said: Said): Promise<void> {
		set({ draft: '' });
		try {
			await postMessage(id, { said, steer: true, post: () => api.tellConversation(id, said.text, {}, { steer: true, requestId: said.id }) });
		} catch (error) {
			drafts.restore(id, said);
			if (get().conversation?.id !== id) return host.toast(error instanceof Error ? error.message : t('没发出去'));
			say(error instanceof Error ? error.message : t('没发出去'), true);
		}
	}

	/**
	 * /goal (@blog/agents/goal.mjs): the conversation's goal shown, or set, paused, gone on with, cleared (the conversation
	 * begun first, when there is none); told its AI with each thing said from then on.
	 */
	async function goal(command: GoalCommand, typed?: string): Promise<void> {
		if (command.action === 'show') {
			const now = get().conversation?.goal;
			if (typed !== undefined) set({ draft: '' });
			return host.toast(now ? (now.status === 'paused' ? t('目标（已暂停）：{objective}', { objective: now.objective }) : t('目标：{objective}', { objective: now.objective })) : t('这段对话还没有目标：/goal 后面写上要达成的事'));
		}
		const { conversation, opening } = get();
		if ((command.action === 'pause' || command.action === 'resume') && !conversation?.goal && !opening) return host.toast(t('这段对话还没有目标'));
		try {
			const target = conversation ?? await addressee();
			if (!target) return;
			const changed = await api.setConversationGoal(target.id, command);
			// Keep the command on failure, and never clear a different draft or rewind an in-flight turn.
			const now = get();
			if (now.conversation?.id !== changed.id) return;
			set({ conversation: { ...now.conversation, goal: changed.goal }, ...(now.draft === typed && !now.rewinding ? { draft: '' } : {}) });
			const said = { set: t('目标已设定：之后每一轮都会提醒 AI'), pause: t('目标已暂停'), resume: t('目标继续'), clear: t('目标已清除') } as const;
			host.toast(said[command.action]);
		} catch (error) {
			host.toast(error instanceof Error ? error.message : t('没能设定目标'));
		}
	}

	/**
	 * 整理要点 (···): the 要点 made now by the cheap model, shown at the top of the conversation (DigestCard.tsx hears of
	 * it). No cheap model chosen: said so, with the way to it (设置 › 自动帮你做 › 便宜的模型), not a line over the talk.
	 */
	async function digestNow(): Promise<void> {
		const shown = get().conversation;
		if (!shown || !get().items.some((item) => item.kind === 'user')) return host.toast(t('这段对话还没有内容可以整理'));
		try {
			const now = await conversationDigest(shown.id);
			if (!now.canMake && now.why === 'off') return host.toast(t('整理要点已关掉'));
			if (!now.canMake) return host.toast(t('还没有便宜的模型，整理不了要点：在「设置 › 自动帮你做 › 便宜的模型」里选一个'), services.openCheapModel ? { label: t('去选'), run: () => services.openCheapModel?.() } : undefined);
			// Being made, then made: the card at the top says so (the server tells it).
			await makeConversationDigest(shown.id);
		} catch (error) {
			host.toast(error instanceof Error ? error.message : t('没能整理要点'));
		}
	}

	/**
	 * 整理成笔记: asked how and where (the page the conversation is about first), a new conversation of the AI chosen is
	 * asked to make a note of this one, by create_page, as the notes are written; it is shown (the author sees it work,
	 * answers what it asks). Once its turn is over, the page it made is offered to be opened.
	 */
	async function organize(): Promise<void> {
		const { conversation: source, items } = get();
		if (!source || !items.some((item) => item.kind === 'user')) return host.toast(t('这段对话还没有内容可以整理'));
		const pages = host.articles();
		const title = source.title || t('新对话');
		const asked = await services.askOrganize({ title, pages, parent: pageAbout(items, pages) });
		if (!asked) return;
		const parent = pages.find((page) => page.slug === asked.parent) ?? null;
		const request = crypto.randomUUID();
		const slug = `chat-${readableSlug(title).slice(0, 28).replace(/-+$/u, '') || 'note'}-${request.slice(0, 12)}`;
		const said: Said = { id: request, text: organizeAsk(asked.style, title, parent, slug), mentions: [], pictures: [], files: [], quotes: [], pastes: [transcriptOf(items)], alone: true };
		// A directory diff is useful for manual recovery only. Several agents can create siblings concurrently.
		const before = new Set((await api.listArticles().catch(() => pages)).map((page) => page.slug));
		const made = await beginAfresh();
		if (!made) return;
		madeNote(made.id, before, parent?.slug ?? '', slug);
		host.toast(t('正在整理成笔记：在新对话里'));
		await send(said, made);
	}

	/**
	 * Follow the organizing conversation until it finishes. Never attribute a concurrent write to it by title or order.
	 */
	function madeNote(id: string, before: ReadonlySet<string>, parent: string, slug: string): void {
		let began = false;
		let over = false;
		let stop: (() => void) | null = null;
		stop = api.followConversation(id, (event) => {
			if (over || (event.type !== 'all' && event.type !== 'session')) return;
			const state = event.session.state;
			// Over before it was followed: what was said there already.
			if (state === 'running' || (event.type === 'all' && event.items.some((item) => item.kind === 'user'))) began = true;
			if (!began || state === 'running' || state === 'starting') return;
			over = true;
			stop?.();
			void api.listArticles().then(
				(pages) => {
					const fresh = pages.filter((page) => !before.has(page.slug));
					const page = fresh.find((entry) => entry.slug === slug && (entry.parent ?? '') === parent);
					if (page) host.toast(t('整理好了：《{title}》', { title: page.title || page.slug }), { label: t('打开'), run: () => host.openArticle(page.slug) });
					else if (fresh.length) host.toast(t('未能确认本次整理生成的笔记'), {
						label: t('查看候选页面'),
						run: () => services.showMenu(fresh.map((entry) => ({
							label: entry.title || entry.slug, hint: entry.slug, action: () => host.openArticle(entry.slug),
						})), pane),
					});
					else if (state === 'idle') host.toast(t('整理完了，但没有找到它新建的页面'));
				},
				() => host.toast(t('未能读取页面列表，请在页面树里核对整理结果')),
			);
		});
		if (over) stop();
	}

	/**
	 * What the widgets in the answers told of themselves (note.tell), as ChatGPT's and Claude's apps do: kept by widget
	 * (`<conversation>/<answer>/<n>`), given back when one is drawn again (note.state); what changed since the AI was
	 * last spoken to, told it with what is said next.
	 */
	const widgetStates = new Map<string, unknown>();
	const toldWidgets = new Map<string, { conversation: string; title: string; state: unknown }>();
	function toldSince(conversation: string): Array<{ title: string; state: unknown }> {
		const told = [...toldWidgets.entries()].filter(([, entry]) => entry.conversation === conversation);
		for (const [key] of told) toldWidgets.delete(key);
		return told.map(([, { title, state }]) => ({ title, state }));
	}

	// Both undo and a failed steer can arrive after the queue's owner has changed.
	function restoreQueued(id: string, taken: TakenOut<Said>): void {
		if (taken.said.order !== undefined) outbox.enqueue(id, taken.said);
		if (get().conversation?.id === id) {
			set({ queued: putBackQueued(get().queued, taken), ...(get().conversation?.state === 'running' ? {} : { queueHeld: true }) });
		} else {
			const previous = queues.get(id);
			queues.set(id, { queued: putBackQueued(previous?.queued ?? [], taken), queueHeld: previous?.queueHeld ?? false });
		}
	}

	/** A word taken out of the queue (×), held a few seconds to be put back where it was (queue-undo.ts). */
	let undoOwner = '';
	const queueUndo = createQueueUndo<Said>({
		// Back after it stopped (nothing to send it by itself then): held, 发出 there to say it.
		restore: (taken) => {
			restoreQueued(undoOwner, taken);
			// Put back by ⌘Z: its 撤销 gone too (by 撤销, closed already).
			host.untoast?.();
		},
		// Gone for good: its pictures' previews let go.
		settle: (said) => {
			for (const picture of said.pictures) URL.revokeObjectURL(picture.url);
		},
		keys: typeof window === 'undefined' ? null : window,
	});

	const reviewing = new Set<string>();
	/** Reopen the question for inspection. Only an explicit send may repeat a possibly side-effecting turn. */
	async function recoverOverflow(mode: 'new' | 'draft' | 'compact'): Promise<void> {
		const shown = get().conversation;
		if (!shown?.contextOverflow || shown.state === 'running' || shown.state === 'starting') return;
		if (mode === 'compact') {
			if (!shown.commands.some((entry) => entry.name === 'compact')) return;
			return send({ id: crypto.randomUUID(), text: '/compact', alone: true, mentions: [], quotes: [], pictures: [], files: [], pastes: [] }, shown);
		}
		try {
			const original = get().items.find((item) => item.id === shown.contextOverflow) ?? (await api.conversationItem(shown.id, shown.contextOverflow)).item;
			if (original.kind !== 'user' || get().conversation?.contextOverflow !== original.id) return;
			if (mode === 'new') {
				const made = await beginAfresh();
				if (!made || made.id !== get().conversation?.id) return;
			} else if (get().draft || get().quotes.length || get().pastes.length) {
				return host.toast(t('请先保存或清空当前草稿，再取回原问题'));
			}
			set({ draft: original.text, quotes: original.quotes ?? [], pastes: original.pastes ?? [], focusAsked: get().focusAsked + 1 });
			host.toast(original.files?.length || original.pictures?.length || original.context?.selection
				? t('原问题已放回输入框。请重新附上需要的文件、图片或选区，检查已完成的操作后再发')
				: t('原问题已放回输入框。请先检查已完成的操作，再决定是否发送'));
		} catch (error) {
			host.toast(error instanceof Error ? error.message : t('没能取回原问题'));
		}
	}
	const actions = {
		split: host.split,
		recoverOverflow,
		say,
		/** ⚙: 设置 › AI. */
		// From the panel with no AI named: the one the panel is on, chosen in the list.
		openModels: (card?: string, begin?: boolean) => {
			const place = card ?? settingsCardOf(get().conversation?.agent.id ?? get().agent);
			// `begin`: at the kinds to add (the model menu's ＋).
			if (begin) services.openModels(place, true);
			else services.openModels(place);
		},
		openMemory: (path?: string, line?: string) => services.openMemory(path, line),
		/** `queue`: while it works, said once it is done (⌘Enter), not as words in between. */
		submit: (queue = false) => void submit(queue),
		/** The model picker opened (⌘/), or opened to try the last turn again by the model chosen (换个模型重试). */
		pick: (purpose: 'switch' | 'retry' | 'opinion' = 'switch', item?: string) => set({ picking: { purpose, at: get().picking.at + 1, ...(item ? { item } : {}) } }),
		/** Stopped while it works, else what is typed said. */
		sendOrStop(): void {
			const shown = get().conversation;
			if (shown?.state !== 'running') return void submit();
			actions.stop();
		},
		/** ■: what it does stopped (and nothing else: words typed stay in the input). */
		stop(): void {
			const shown = get().conversation;
			if (shown?.state !== 'running') return;
			stopAsked.add(shown.id);
			stopToSend.delete(shown.id);
			void api.stopConversation(shown.id).catch((error: unknown) => {
				stopAsked.delete(shown.id);
				host.toast(error instanceof Error ? error.message : t('没能停下'));
				// Perhaps not going on any more (its server restarted): shown as it is now.
				if (get().conversation?.id === shown.id) follow(get().conversation);
			});
		},
		type: (draft: string) => set({ draft }),
		/** `text` in the input, for the author to finish and send. */
		ask: (text: string) => set({ draft: text, focusAsked: get().focusAsked + 1 }),
		/** Another AI: the conversation gone on with by it (what was said kept); one not yet spoken to, begun afresh. */
		/** An AI just made ready (免费用 OpenCode on the welcome): the list read again (it may have been off), gone on with. */
		takeUpAgent: (agent: string, said: string) => takeUp(agent, said),
		chooseAgent(agent: string): void {
			remember(AGENT_KEY, agent);
			// The AI the conversation is had with now is no longer one asked too (its other starred models may still be).
			set({ agent, alsoAsk: get().alsoAsk.filter((pick) => pick.agent !== agent || pick.starred) });
			if (get().conversation && spokenIn()) void switchTo({ agent, provider: null, value: '', name: '' });
			else void beginAfresh();
		},
		setShellSandbox(enabled: boolean): void {
			remember(SHELL_SANDBOX_KEY, enabled ? 'true' : 'false');
			set({ shellSandbox: enabled });
		},
		switchTo: (choice: ModelChoice) => void switchTo(choice),
		currentService,
		...models.actions,
		newConversation(): void {
			void beginAfresh().then(() => set({ focusAsked: get().focusAsked + 1 }));
		},
		/** Starts a shared room whose members answer in order and read the previous replies. */
		newGroupChat(agentIds: string[]): void {
			void (async () => {
				try {
					await load();
					if (agentIds.length < 2 || agentIds.length > 4) throw new Error(t('群聊需要 2 到 4 个 AI'));
					const made = await api.startGroupChat(agentIds, 3);
					follow(made, undefined, true);
				} catch (error) {
					host.toast(error instanceof Error ? error.message : t('没能创建群聊'));
				}
			})();
		},
		/** An option of the conversation (mode, model, effort) changed; given again to the next conversation with this AI. */
		setOption: (id: string, value: string) => void setOption(id, value),
		/** 重试 after what the status says went wrong. */
		retryStatus(): void {
			const { retry } = get().status;
			if (retry === 'send') void submit();
			else if (retry === 'last') actions.retry();
			else if (retry === 'start') void beginAfresh();
		},
		/** The last turn, gone wrong or stopped, gone on with where it was (重试, 继续): what was said not said again. */
		retry: () => void again(),
		/** 回到这里，改一改再问: gone back to before what was said in `item`, it put back in the input. */
		rewind: (item: string) => void rewind(item),
		cancelRewind: () => { if (!get().rewinding?.sending) finishPreview(); },
		/** 另开对话: a conversation of its own through the turn of `item`. */
		fork: (item: string) => void fork(item),
		openForkOrigin: () => void openForkOrigin(),
		/** A 子 AI's conversation opened (打开对话; 去批准: there, to answer it). */
		openConversation: (id: string) => void panel.open(id),
		/** A 子 AI's conversation: back to the one it was delegated from (回到原对话). */
		openDelegatedFrom(): void {
			const from = get().conversation?.delegatedFrom;
			if (from) void panel.open(from.conversationId);
		},
		/** 同时问几个 AI: `pick` asked too with what is said next, or not (no more than ALSO_MAX). */
		toggleAlso(pick: AlsoPick): void {
			// An AI's row: the AI, whatever model was chosen for it; a starred model: that model.
			const same = (each: AlsoPick) => each.agent === pick.agent && Boolean(each.starred) === Boolean(pick.starred) && (!pick.starred || each.model === pick.model);
			const now = get().alsoAsk;
			if (now.some(same)) set({ alsoAsk: now.filter((each) => !same(each)) });
			else if (now.length < 3) set({ alsoAsk: [...now, pick] });
		},
		clearAlso: () => set({ alsoAsk: [] }),
		alsoRole(at: number, role: string): void {
			set({ alsoAsk: get().alsoAsk.map((pick, index) => index === at ? { ...pick, role } : pick) });
		},
		/**
		 * The model `pick.agent` is asked with (none: its own): chosen in its row's menu, it asked too (if there is room);
		 * one of the AI's chosen already, the model changed.
		 */
		alsoModel(pick: AlsoPick): void {
			const now = get().alsoAsk;
			const at = now.findIndex((each) => each.agent === pick.agent && !each.starred);
			if (at >= 0) set({ alsoAsk: now.map((each, index) => (index === at ? { ...pick, ...(each.role ? { role: each.role } : {}) } : each)) });
			else if (now.length < 3) set({ alsoAsk: [...now, pick] });
		},
		/** 上次: the AIs asked too last time, asked again (those still there). */
		alsoAgain(): void {
			const { alsoLast, agents, conversation } = get();
			const own = conversation?.agent.id ?? get().agent;
			set({ alsoAsk: alsoLast.filter((pick) => agents.some((agent) => agent.id === pick.agent) && (pick.agent !== own || pick.model)).slice(0, 3) });
		},
		/** The models of each AI read again (同时问's menu opened). */
		alsoModels(): void {
			void api.listConversations().then((known) => set({ agentModels: modelsByAgent(known.conversations), agents: known.agents }), () => {});
		},
		/** 并排比较: what the AIs of the turn `turn` said, side by side; shut. */
		compareTeam: (turn: string) => set({ comparing: turn }),
		closeCompare: () => set({ comparing: null }),
		async reviewTeam(turn: string, choice: { agent: string; model?: string; modelName?: string }): Promise<void> {
			const parent = get().conversation;
			if (!parent || parent.state === 'running' || parent.state === 'starting') return;
			const key = JSON.stringify([parent.id, turn]);
			if (reviewing.has(key)) return;
			reviewing.add(key);
			try {
				const review = await api.reviewTeam(parent.id, turn, choice);
				if (get().conversation?.id === parent.id) set({ delegations: withDelegation(get().delegations, review) });
			} catch (error) {
				host.toast(error instanceof Error ? error.message : t('没能开始复核'));
			} finally {
				reviewing.delete(key);
			}
		},
		/**
		 * 让主 AI 汇总: the last words of each 子 AI of the turn `turn` that said something (only those: what they said in
		 * the end, not how they got there, as open-vetta's team members share only their final statements), told the
		 * conversation's own AI to sum up. Not on its own: only when the author asks (the author's: 2026-12-01).
		 */
		summarizeTeam(turn: string): void {
			const done = get().delegations.filter((record) => record.parentItemId === turn && record.status === 'completed' && record.result?.trim());
			if (!done.length) return host.toast(t('还没有子 AI 说出结论'));
			const shown = get().conversation;
			if (shown?.state === 'running' || shown?.state === 'starting') return host.toast(t('它还在做事：等它做完再汇总'));
			const quotes = done.map((record) => {
				const who = record.modelName ? `${record.agentName || record.agentId} · ${record.modelName}` : record.agentName || record.agentId;
				const task = record.task.split('\n').find((line) => line.trim())?.trim() ?? '';
				return `${t('**{who}** 的结论（任务：{task}）', { who, task: task.length > 80 ? `${task.slice(0, 80)}…` : task })}\n\n${record.result!.trim()}`;
			});
			set({ comparing: null });
			void send({ id: crypto.randomUUID(), text: t('汇总一下上面这几个 AI 的结论：哪里一致、哪里不同、哪个更可信，最后给出你的看法。'), mentions: [], pictures: [], files: [], quotes, pastes: [], alone: true });
		},
		/** To the 子 AI card of the turn `turn` (a line saying they are done: 看结果). */
		showTeam: (turn: string) => set({ jumpToItem: `team:${turn}@${Date.now()}` }),
		/** A 子 AI stopped (停止). */
		async stopDelegation(id: string): Promise<void> {
			const shown = get().conversation;
			if (!shown) return;
			try {
				// Its answer first, then the list as it is by then (several stopped at once, 全部停止: none undone by another).
				const stopped = await api.cancelDelegation(shown.id, id);
				set({ delegations: withDelegation(get().delegations, stopped) });
			} catch (error) {
				host.toast(error instanceof Error ? error.message : t('没能停下它'));
			}
		},
		/**
		 * 重试: a 子 AI that failed (or did not start, was stopped) given the same task again, with the same AI and model,
		 * in the same turn (the server's retry: its new task says `retryOf`, the card shows it in the old one's place).
		 */
		async retryDelegation(id: string): Promise<void> {
			const shown = get().conversation;
			if (!shown || get().retrying.includes(id)) return;
			set({ retrying: [...get().retrying, id] });
			try {
				const again = await api.retryDelegation(shown.id, id);
				set({ delegations: withDelegation(get().delegations, again) });
			} catch (error) {
				host.toast(error instanceof Error ? error.message : t('没能重试'));
			} finally {
				set({ retrying: get().retrying.filter((entry) => entry !== id) });
			}
		},
		/** 全部停止: every 子 AI of the turn `turn` still at work (or waiting) stopped. */
		stopTeam(turn: string): void {
			for (const record of get().delegations) if (record.parentItemId === turn && (record.status === 'queued' || record.status === 'running' || record.status === 'blocked')) void actions.stopDelegation(record.id);
		},
		/**
		 * 用这个接着聊 (并排比较): what one AI answered quoted in what is said next in this conversation, the comparison
		 * shut, the input given the keys: gone on with here, the others' answers left.
		 */
		goOnWith(who: string, text: string): void {
			if (!text.trim()) return;
			set({ comparing: null, quotes: [...get().quotes, `${t('{who} 的回答：', { who })}\n\n${text.trim()}`], focusAsked: get().focusAsked + 1 });
		},
		/**
		 * 再问一次 (并排比较): asked again of the same AIs. The author's 同时问: what was said then said again, to the main
		 * AI and to them (with the same models); an AI's tasks: each delegated again.
		 */
		askAgain(turn: string): void {
			const shown = get().conversation;
			if (!shown) return;
			if (shown.state === 'running' || shown.state === 'starting') return host.toast(t('它还在做事：等它做完再问'));
			const records = get().delegations.filter((record) => record.parentItemId === turn && !record.reviewOf);
			const latest = latestTries(records).map((entry) => entry.record);
			const asked = get().items.find((item) => item.id === turn);
			set({ comparing: null });
			if (asked?.kind === 'user' && latest.every((record) => record.origin === 'author')) {
				const also: AlsoPick[] = latest.map((record) => ({ agent: record.agentId, name: record.agentName || record.agentId, ...(record.role ? { role: record.role } : {}), ...(record.model ? { model: record.model, modelName: record.modelName ?? record.model } : {}) }));
				void send({ id: crypto.randomUUID(), text: asked.text, mentions: mentionsIn(asked.text, host.articles()), pictures: [], files: [], quotes: asked.quotes ?? [], pastes: asked.pastes ?? [], ...(also.length ? { also } : {}) });
				return;
			}
			for (const record of latest) {
				void api.delegateTo(shown.id, [{ id: record.agentId, ...(record.model ? { model: record.model, modelName: record.modelName ?? record.model } : {}) }], record.task, { readOnly: record.readOnly ?? true }).then(
					({ delegations }) => set({ delegations: delegations.reduce(withDelegation, get().delegations) }),
					(error: unknown) => host.toast(error instanceof Error ? error.message : t('没能再问一次')),
				);
			}
		},
		/** A paid AI an AI delegated to, let go ahead (同意). */
		async approveDelegation(id: string): Promise<void> {
			const shown = get().conversation;
			if (!shown) return;
			try {
				const approved = await api.approveDelegation(shown.id, id);
				set({ delegations: withDelegation(get().delegations, approved) });
			} catch (error) {
				host.toast(error instanceof Error ? error.message : t('没能同意'));
			}
		},
		/** What a turn changed put back: some files (the notes' and its own folder's), or all (null). */
		/** `of`: another conversation's (a 子 AI's, on its card), not the one shown. */
		undoChanges: (item: string, picked: ChangesPicked, of?: string) => void undoChanges(item, picked, of),
		/** A file a turn changed, before and after (`of`: another conversation's; `where`: the notes, or its own folder). */
		changeOf: (item: string, path: string, of?: string, where: ChangeWhere = 'notes') => {
			const shown = of ?? get().conversation?.id;
			return shown ? api.conversationChange(shown, item, path, where) : Promise.reject(new Error(t('没有对话')));
		},
		/** 搜索对话. */
		search,
		/** The goal's chip: paused, gone on with, cleared (as /goal pause, resume, clear). */
		goal: (action: 'pause' | 'resume' | 'clear') => void goal({ action }),
		/** 整理成笔记: this conversation made a note, by the AI in a new conversation. */
		organize: () => void organize(),
		/** 整理要点: the 要点 made now (digestNow). */
		digest: () => void digestNow(),
		/** 问问: its card opened (a new one, or one kept, again); closed. */
		openAside: (ask: AsideAsk) => set({ aside: ask }),
		closeAside: () => set({ aside: null }),
		/**
		 * 让另一个 AI 看看: the answer `item` looked at by the model `choice` (another AI's, with what it begins with when
		 * none is named), only reading, in a card by the answer; what it says kept under it and told the conversation's AI
		 * with what the author says next.
		 */
		secondOpinion(item: string, choice: ModelChoice): void {
			const shown = typeof document === 'undefined' ? null : document.querySelector(`.ai-answer[data-item="${CSS.escape(item)}"]`)?.getBoundingClientRect();
			const rect = shown ? { top: shown.top, bottom: Math.min(shown.bottom, innerHeight - 320), left: shown.left } : { top: 80, bottom: 80, left: 80 };
			// Named as it is kept (AI · model); another AI with what it begins with, by its name.
			const agent = get().agents.find((entry) => entry.id === choice.agent)?.name ?? choice.name;
			set({ aside: { item, selected: '', rect, opinion: { agent: choice.agent, model: choice.value, name: choice.value ? `${agent} · ${choice.name}` : agent } } });
		},
		/** The last turn tried again by another model (it failed with this one): switched to it, then gone on with. */
		retryWith(choice: ModelChoice): void {
			void switchTo(choice).then((switched) => (switched ? again() : undefined));
		},
		/**
		 * Files given with what is said next (pasted, dropped): pictures shown to it, when it takes pictures (or has not
		 * said yet); the rest, and pictures for one that takes none, files it is told of (it reads them on this machine).
		 */
		async addFiles(given: File[]): Promise<void> {
			const shown = get().conversation;
			const seen = shown?.seesPictures !== false;
			const pictures = seen ? given.filter((file) => /^image\/(png|jpeg|gif|webp)$/u.test(file.type)) : [];
			const others = given.filter((file) => !pictures.includes(file));
			if (others.length) set({ files: [...get().files, ...others.map((file) => ({ id: crypto.randomUUID(), file }))], focusAsked: get().focusAsked + 1 });
			if (!pictures.length) return;
			const added = await Promise.all(pictures.map(async (file) => {
				const blob = await fitted(file);
				return { id: crypto.randomUUID(), blob, url: URL.createObjectURL(blob) };
			}));
			set({ pictures: [...get().pictures, ...added], focusAsked: get().focusAsked + 1 });
		},
		removeFile(id: string): void {
			set({ files: get().files.filter((entry) => entry.id !== id) });
		},
		removePicture(id: string): void {
			const picture = get().pictures.find((entry) => entry.id === id);
			if (picture) URL.revokeObjectURL(picture.url);
			set({ pictures: get().pictures.filter((entry) => entry.id !== id) });
		},
		/** What was selected of the conversation (Markdown), quoted in what is said next. */
		quote(markdown: string): void {
			if (markdown.trim()) set({ quotes: [...get().quotes, markdown.trim()], focusAsked: get().focusAsked + 1 });
		},
		unquote: (at: number) => set({ quotes: get().quotes.filter((_, index) => index !== at) }),
		paste: (text: string) => set({ pastes: [...get().pastes, text] }),
		/**
		 * Typed or pasted with nothing to take it, the panel looked at last (type-to-input.ts): put at the end of what is
		 * written, the input given the keys. Pasted at length (a log, an output): a chip, as pasted in the input.
		 */
		typeAtEnd(text: string, pasted = false): void {
			if (pasted && pasteAsChip(get().draft, text)) set({ pastes: [...get().pastes, text], focusAsked: get().focusAsked + 1 });
			// After what is written (the input's Markdown ends its last paragraph with a line end: not one more line).
			else set({ draft: get().draft.replace(/\n+$/u, '') + text, focusAsked: get().focusAsked + 1 });
		},
		unpaste: (at: number) => set({ pastes: get().pastes.filter((_, index) => index !== at) }),
		/** What was pasted at length, changed (its chip opened): emptied, it is not given. */
		editPaste: (at: number, text: string) => set({ pastes: text.trim() ? get().pastes.map((paste, index) => (index === at ? text : paste)) : get().pastes.filter((_, index) => index !== at) }),
		/** What was pasted at length, put back in the input as words (after what is written), its chip gone. */
		inlinePaste: (at: number, text: string) => {
			const { draft, pastes } = get();
			set({ draft: draft.trim() ? `${draft.replace(/\s+$/u, '')}\n\n${text}` : text, pastes: pastes.filter((_, index) => index !== at), focusAsked: get().focusAsked + 1 });
		},
		/** Other conversations named (@, or dragged in from the list): given with what is said next, each a file of what was said in it. Not this one. */
		nameChats(chats: ChatRef[]): void {
			const shown = get().conversation?.id;
			const now = get().chats;
			const added = chats.filter((chat) => chat.id !== shown && !now.some((known) => known.id === chat.id));
			if (added.length) set({ chats: [...now, ...added].slice(0, 3), focusAsked: get().focusAsked + 1 });
		},
		unnameChat: (id: string) => set({ chats: get().chats.filter((chat) => chat.id !== id) }),
		/** Taken back from the queue, to be changed (or left unsaid). */
		unqueue(id: string): void {
			const said = get().queued.find((entry) => entry.id === id);
			if (!said) return;
			if (said.claim && !services.confirm(t('发送结果未知。请先核对对话，取回修改后会作为新消息发送。仍然取回？'))) return;
			outbox.remove(get().conversation!.id, said);
			const rest = get().queued.filter((entry) => entry.id !== id);
			set({ queued: rest, ...(rest.length ? {} : { queueHeld: false }) });
			if (!get().draft.trim()) unsay(said);
		},
		/**
		 * Taken out of the queue, not said (×): 已删掉, with 撤销 (or ⌘Z) a few seconds to put it back where it was
		 * (queue-undo.ts, after Kettu's). To be changed, it is clicked instead (editQueued).
		 */
		removeQueued(id: string): void {
			const out = takeOut(get().queued, id);
			const owner = get().conversation?.id;
			if (!out || !owner) return;
			outbox.remove(owner, out.taken.said);
			undoOwner = owner;
			set({ queued: out.rest, ...(out.rest.length ? {} : { queueHeld: false }) });
			queueUndo.hold(out.taken);
			host.toast(t('已删掉排队的这句'), { label: t('撤销'), run: () => queueUndo.undo() });
		},
		/** The word taken out last put back (撤销, ⌘Z): false, none held any more. */
		undoRemoveQueued: (): boolean => queueUndo.undo(),
		/** Taken back from the queue into the input to be changed (only into an empty one: what is typed there kept). */
		editQueued(id: string): void {
			if (get().draft.trim()) return host.toast(t('输入框里还有话：先发出去或清空，再拿回来改'));
			actions.unqueue(id);
		},
		/**
		 * Said now without stopping what it does (插话, to one that takes words while it works): out of the queue, told it
		 * at once; not taken, back in the queue where it was. Only words: what goes with them (pictures, files…) waits.
		 */
		async steerQueued(id: string): Promise<void> {
			const { queued, conversation } = get();
			const out = takeOut(queued, id);
			if (!out || !conversation?.canSteer || conversation.state !== 'running' || !steerable(out.taken.said) || out.taken.said.also?.length || out.taken.said.claim) return;
			const { rest, taken } = out;
			set({ queued: rest, ...(rest.length ? {} : { queueHeld: false }) });
			if (taken.said.order !== undefined) return dispatchQueued(conversation, taken.said, true);
			try {
			await api.tellConversation(conversation.id, taken.said.text, {}, { steer: true, requestId: taken.said.id });
			} catch (error) {
				restoreQueued(conversation.id, taken);
				if (get().conversation?.id !== conversation.id) return host.toast(error instanceof Error ? error.message : t('没发出去'));
				say(error instanceof Error ? error.message : t('没发出去'), true);
			}
		},
		/**
		 * Said now: what it is doing stopped, this first of the queue, said once it has stopped (and the rest after it, turn
		 * by turn: the queue no longer held). Stopped already: said at once.
		 */
		sayNow(id: string): void {
			const { queued, conversation } = get();
			const said = queued.find((entry) => entry.id === id);
			if (!said || !conversation) return;
			if (get().rewinding) return host.toast(t('请先完成或撤销当前改问'));
			if (said.claim && !services.confirm(t('上次发送的结果未知，请先核对对话。确认要用原请求编号再次提交？'))) return;
			if (conversation.pendingModel && conversation.state !== 'running') return host.toast(t('正在切换下轮模型，请稍候'));
			const rest = queued.filter((entry) => entry !== said);
			if (conversation.state !== 'running' || said.claim?.action === 'steer') {
				set({ queued: rest, queueHeld: rest.some((entry) => entry.claim) });
				return void dispatchQueued(conversation, said, said.claim?.action === 'steer');
			}
			if (said.claim) return host.toast(t('请等当前这一轮结束后再核对发送结果'));
			// Stopped to say this: said once it has (a ■ pressed just before does not hold it).
			stopAsked.delete(conversation.id);
			stopToSend.add(conversation.id);
			set({ queued: [said, ...rest], queueHeld: false });
			void api.stopConversation(conversation.id).catch((error: unknown) => {
				stopToSend.delete(conversation.id);
				if (get().conversation?.id === conversation.id) set({ queueHeld: true });
				host.toast(error instanceof Error ? error.message : t('没能停下'));
			});
		},
		/** 发出, the queue held after the author stopped it: its first said now, the rest after it turn by turn. */
		releaseQueue(): void {
			const [first] = get().queued;
			if (first) actions.sayNow(first.id);
			else set({ queueHeld: false });
		},
		/** 全部删掉, the queue held after the author stopped it: none of it said. */
		dropQueue(): void {
			for (const said of get().queued) {
				outbox.remove(get().conversation!.id, said);
				for (const picture of said.pictures) URL.revokeObjectURL(picture.url);
			}
			set({ queued: [], queueHeld: false });
		},
		/** A question it asked, answered (an answer with nothing chosen or written is not sent). */
		answerQuestion,
		/** 记住这条？ answered: 记住 (`keep`) or 不用. */
		answerMemory(item: string, keep: boolean): void {
			const shown = get().conversation;
			if (!shown) return;
			api.answerMemory(shown.id, item, keep).then(
				() => keep && host.toast(t('已记进偏好（.agents/memory/preferences.md）')),
				(error: unknown) => host.toast(error instanceof Error ? error.message : t('没能记住')),
			);
		},
		/** 记下了 undone: what the turn wrote into the memory put back (some changed since: left, and said). */
		undoRemembered(item: string): void {
			const shown = get().conversation;
			if (!shown) return;
			api.undoRemembered(shown.id, item).then(
				(undone) => host.toast(undone.kept?.length ? t('撤销了；{files} 没有动：之后又改过，或者太大', { files: undone.kept.join('、') }) : t('撤销了，记忆恢复成这一轮之前的样子')),
				(error: unknown) => host.toast(error instanceof Error ? error.message : t('没能撤销')),
			);
		},
		/** A leave asked, answered; whether the answer went (not: its buttons back, to answer again). */
		answer(item: string, option: string): Promise<boolean> {
			const shown = get().conversation;
			if (!shown) return Promise.resolve(false);
			return api.answerConversation(shown.id, item, option).then(
				() => true,
				(error: unknown) => {
					host.toast(error instanceof Error ? error.message : t('没能回答'));
					return false;
				},
			);
		},
		/** Nothing said after its work: asked to say it. */
		resume(): void {
			set({ draft: '接着说：把你刚才的结论告诉我。' }); // i18n-ignore: said to the AI
			void submit();
		},
		async insert(markdown: string): Promise<void> {
			try {
				host.toast(await host.insert(markdown) ? t('已插入到页面') : t('先打开一个页面'));
			} catch (error) {
				host.toast(error instanceof Error ? error.message : t('没能放进来'));
			}
		},
		noteWritten: (slug: string) => host.noteWritten?.(slug),
		flushArticle: () => host.flushArticle?.() ?? Promise.resolve(true),
		currentArticle: () => host.article(),
		/**
		 * `text` copied; `said`, what is said once it is (null: nothing, the button that copied it says so itself, as
		 * opencode's and DeepSeek Harness's copy buttons do); whether it was. Not copied is always said.
		 */
		async copy(text: string, said: string | null = t('已复制 Markdown')): Promise<boolean> {
			const done = await writeAnswer(text);
			if (!done) host.toast(t('没能复制，请检查剪贴板权限'));
			else if (said) host.toast(said);
			return done;
		},
		/** 复制 under an answer: the whole of its turn's answer (turnAnswer). */
		copyTurn(id: string, said: string | null = t('已复制 Markdown')): Promise<boolean> {
			return actions.copy(turnAnswer(get().items, id), said);
		},
		leaveOutArticle: () => set({ note: null }),
		leaveOutSelection: () => {
			const note = get().note;
			if (note) set({ note: { article: note.article } });
		},
		canAttachCurrentContext: () => Boolean(host.attachCurrentContext),
		/** The article open attached (as 问这篇), and what is selected in it with it, `withSelection`. */
		attachCurrentContext: (withSelection = true) => host.attachCurrentContext?.(withSelection),
		noteAnchor: () => host.noteAnchor?.() ?? null,
		showNoteAnchor: (anchor: NoteAnchor) => host.showNoteAnchor?.(anchor),
		articles: () => host.articles(),
		toggleReference(id: string, slug: string) {
			const { conversation, referenceSlugs } = get();
			if (!conversation || conversation.id !== id || conversation.groupChat || !slug) return;
			const removing = referenceSlugs.includes(slug);
			if (!removing && (referenceSlugs.length >= 5 || !host.articles().some(page => page.slug === slug))) return;
			const next = removing ? referenceSlugs.filter(s => s !== slug) : [...referenceSlugs, slug];
			remember(referenceKey(id), next.length ? JSON.stringify(next) : null);
			set({ referenceSlugs: next });
		},
		openArticle: (slug: string) => host.openArticle(slug),
		/** Whether a plan can be made a page here (not in a window of its own). */
		canMakePages: () => Boolean(host.newPage),
		/** A plan the AI made, 存成页面: a page of its steps as a to-do list (those done ticked), titled after the conversation. */
		planToPage(entries: ReadonlyArray<{ content: string; status: string }>): void {
			if (!host.newPage) return;
			const title = t('计划：{title}', { title: get().conversation?.title || t('新对话') });
			const body = `${entries.map((entry) => `- [${entry.status === 'completed' ? 'x' : ' '}] ${entry.content.replace(/\s*\n\s*/gu, ' ')}`).join('\n')}\n`;
			void host.newPage(title, body);
		},
		openLines: (slug: string, from: number, to: number) => (host.openLines ? host.openLines(slug, from, to) : host.openArticle(slug)),
		/** A file of a page (its folder's `path`) opened in the editor's own way (its preview, its editor); none where it cannot be. */
		openArticleFile: host.openArticleFile ? (slug: string, path: string) => host.openArticleFile!(slug, path) : null,
		/** ⤢: the panel whole, in the middle; the conversation listed there (in chats/) though nothing was said yet. ⤡: back. */
		toggleWhole(): void {
			if (get().full) return host.closeWhole?.();
			const shown = get().conversation;
			// Listed there once it is kept.
			void (shown ? api.pageConversation(shown.id).catch(() => null) : Promise.resolve(null)).then(() => host.openWhole?.());
		},
		/** 显示方式: in the side, floating, or whole (as Notion's AI chat). */
		layout(anchor: HTMLElement): void {
			host.layout?.(anchor, { full: get().full, whole: () => actions.toggleWhole() });
		},
		/** 显示方式's `layout` chosen in a menu of the panel's own (AI 问答's ···). */
		place(layout: Layout): void {
			host.place?.(layout, { full: get().full, whole: () => actions.toggleWhole() });
		},
		/** 对话记录: the other conversations, to go on with; the one shown, to delete. */
		history(anchor: HTMLElement): void {
			void api.listConversations().then((known) => {
				const shown = get().conversation;
				const entries = known.conversations.filter((entry) => entry.id !== shown?.id);
				const found: MenuItem[] = [
					{ label: t('搜索对话…'), action: search },
					...(host.manageChats ? [{ label: t('对话管理…'), hint: '⌘⇧O', action: () => host.manageChats?.() }] : []),
					{ label: t('定时任务…'), action: () => scheduledTasks() },
					{ label: t('导入其他 AI 的对话…'), action: importOthers },
					'separator',
				];
				const menu: MenuItem[] = entries.length
					? entries.map((entry) => ({
							label: entry.title || t('（还没说话）'),
							hint: entry.state === 'running' ? t('{agent} · {when} · 进行中', { agent: entry.agent.name, when: when(entry.updated) }) : `${entry.agent.name} · ${when(entry.updated)}`,
							action: () => void panel.open(entry.id, { entry }),
						}))
					: [{ label: t('还没有别的对话'), action: () => {} }];
				// The one shown, gone (its folder of chats/ too), after asking.
				if (shown && get().items.length) {
					menu.push({
						label: t('删除这个对话'),
						action: () => {
							if (!services.confirm(t('删除对话「{title}」？\n它在 chats/ 里的记录也会删掉，不能恢复。', { title: shown.title || t('新对话') }))) return;
							void api.deleteConversation(shown.id).then(
								() => {
									void begin();
									recent.delete(shown.id);
								},
								(error: unknown) => host.toast(error instanceof Error ? error.message : t('没能删除')),
							);
						},
					});
				}
				services.showMenu([...found, ...menu], anchor);
			});
		},
		/** What a widget in an answer told of itself before (`key`: its conversation's, its answer's, its place in it). */
		widgetState: (key: string): unknown => widgetStates.get(key),
		/** What a widget in an answer is at now: kept for it, and told the AI with what is said next. */
		widgetTold(key: string, title: string, state: unknown): void {
			widgetStates.set(key, state);
			const conversation = key.split('/')[0];
			toldWidgets.set(key, { conversation, title, state });
		},
		/** What a widget in an answer asks, for the reader (a button in it clicked): said, after what is being done. */
		widgetAsked(text: string): boolean {
			const shown = get().conversation;
			if (!shown) return false;
			const said: Said = { id: crypto.randomUUID(), text, mentions: [], pictures: [], files: [], quotes: [], pastes: [] };
			if (shown.state === 'running') set({ queued: [...get().queued, outbox.enqueue(shown.id, said)] });
			else void send(said);
			return true;
		},
	};

	/** What the RetainNote around it asks of the panel. */
	const panel = {
		/** The sidebar can open 定时任务 before the panel has ever been shown. Avoid starting a conversation just to list the AIs. */
		async openAutomations(open: (id: string) => void): Promise<void> {
			if (get().agents.length) return scheduledTasks(open);
			try {
				const known = await api.listConversations();
				scheduledTasks(open, { agent: preferredAgent(known), agents: known.agents, conversation: null });
			} catch (error) {
				host.toast(error instanceof Error ? error.message : t('读不到 AI 列表'));
			}
		},
		/** The conversation `id` named anew (in the left column): its name here too. */
		renamed(id: string, title: string): void {
			const shown = get().conversation;
			if (shown?.id === id) set({ conversation: { ...shown, title } });
		},
		/** The tab is on screen: the AIs read, and a conversation begun if none goes on (once). */
		shown(): void {
			void load();
		},
		attachArticle(article: ArticleRef, selection?: NoteSelection): void {
			set({ note: { article, ...(selection ? { selection } : {}) }, focusAsked: get().focusAsked + 1 });
		},
		async annotateFile(file: FileAnchor): Promise<void> {
			const target = get().conversation ?? await addressee();
			if (!target) return host.toast(t('无法添加批注，请先打开对话'));
			annotate(target.id, { ...file, kind: 'file' });
		},
		currentContext(article: ArticleRef | null, selection = '', selectionLines: { start: number; end: number } | null = null): void {
			const current = get().currentContext;
			if (current.article?.slug === article?.slug && current.article?.title === article?.title && current.selection === selection
				&& current.selectionLines?.start === selectionLines?.start && current.selectionLines?.end === selectionLines?.end) return;
			set({ currentContext: { article, selection, selectionLines } });
		},
		/** Shown whole in the middle (AI 问答), or in the side: the same panel, its ⤢ then ⤡. */
		/** Floating over the RetainNote, or not: its bar says which way it is shown. */
		setFloating(on: boolean): void {
			set({ floating: on });
		},
		setFull(on: boolean): void {
			pane.classList.toggle('is-full', on);
			set({ full: on });
			if (on) void load();
		},
		/** Whether the AI is at work (a turn going on), changing files perhaps. */
		working: (): boolean => get().conversation?.state === 'running',
		/** The conversation shown (null: none yet). */
		current: (): string | null => get().conversation?.id ?? null,
		/**
		 * The conversation `id` shown, followed. Not there (deleted; or begun, never spoken in, and so gone with the
		 * server's restart: only those spoken in are kept): a new one instead, said with a toast unless `quiet` (the
		 * address of a reload, ?chat=…: nothing the author asked for now).
		 */
		open(id: string, { quiet = false, entry, item }: { quiet?: boolean; entry?: Conversation; item?: string } = {}): Promise<void> {
			asked = true;
			if (get().conversation?.id === id) {
				if (item) {
					if (get().opening === id) follow(get().conversation, item);
					else if (!get().items.some((it) => it.id === item)) host.toast(t('原消息已不在这段对话里'));
					else {
						// The same citation can be opened several times after scrolling elsewhere.
						set({ jumpToItem: null });
						services.nextFrame(() => {
							if (get().conversation?.id === id) set({ jumpToItem: item });
						});
					}
				}
				return showing;
			}
			if (get().opening === id && !get().conversation) {
				if (!item) return showing;
				return showing.then(() => {
					if (get().conversation?.id === id) return panel.open(id, { item });
				});
			}
			/** Not there (deleted, or never kept): a new one, said unless `quiet`. */
			const gone = async () => {
				if (!quiet) host.toast(t('这个对话已经不在了（可能删了），开了一个新对话'));
				await load();
				await begin();
			};
			// Known here (the list's, or seen lately): shown at once, not the server asked first. One only seen lately
			// (not in the list, which would know it was deleted) asked after, as it is shown.
			const listed = entry ?? host.listed?.(id) ?? null;
			const known = listed ?? recent.get(id)?.conversation ?? null;
			if (known) {
				follow(known, item);
				void load();
				showing = listed
					? Promise.resolve()
					: api.conversationSummary(id).then(
							() => {},
							async (error: unknown) => {
								if ((error as { status?: number }).status !== 404 || get().conversation?.id !== id) return;
								recent.delete(id);
								await gone();
							},
						);
				return showing;
			}
			follow(null);
			// Its id known, its words on their way: not a new conversation meanwhile (no welcome, no 新对话 above).
			set({ opening: id });
			showing = (async () => {
				try {
					const found = await findConversation(id);
					// Another asked for meanwhile (opened, begun): that one.
					if (get().opening !== id || get().conversation) return;
					if (found) follow(found, item);
					else {
						set({ opening: null });
						await gone();
					}
				} catch (error) {
					if (get().opening === id && !get().conversation) set({ opening: null });
					say(error instanceof Error ? error.message : t('读不到对话'), !aiAway(error), undefined, true);
				}
			})();
			return showing;
		},
		/**
		 * The conversation `id` read ahead (the pointer rests on it in the list): its stream followed till all of it is
		 * here, kept with those seen lately, so that it is drawn at once when it is opened. One at a time.
		 */
		prefetch(id: string): void {
			if (get().conversation?.id === id || get().opening === id || recent.has(id) || ahead?.id === id) return;
			ahead?.stop();
			let stop: (() => void) | null = null;
			const done = () => {
				stop?.();
				stop = null;
				if (ahead?.id === id) ahead = null;
			};
			ahead = { id, stop: done };
			stop = api.followConversation(id, (event) => {
				// Not there, or the server not reached: nothing kept.
				if (event.type === 'lost') return done();
				if (event.type !== 'all') return;
				// Opened meanwhile: that stream's.
				if (get().conversation?.id !== id) keepSeen(id, { conversation: event.session, items: [...event.items], asides: event.asides ?? [], delegations: [] });
				done();
			});
		},
		/** A new conversation, with the AI chosen and its options (listed at once when whole); its id, once begun. */
		async newChat(): Promise<string | null> {
			asked = true;
			await load();
			// What is typed meanwhile is said in it, once it is there (submit waits for `starting`).
			return (await beginAfresh())?.id ?? null;
		},
		focus(): void {
			set({ focusAsked: get().focusAsked + 1 });
		},
		/** Puts `text` in the input, for the author to finish and send. */
		ask(text: string): void {
			set({ draft: text, focusAsked: get().focusAsked + 1 });
		},
		/** Sends `text` with what is said next, as a paste (lines of the terminal, say), the input focused for the words. */
		attach(text: string): void {
			if (text.trim()) set({ pastes: [...get().pastes, text], focusAsked: get().focusAsked + 1 });
		},
	};

	return { store, actions, panel, models: modelsHost };
}

/** The 子 AI listed with `changed` in its place (by its id; a newer one kept: a change told twice, or late). */
export function withDelegation(list: Delegation[], changed: Delegation): Delegation[] {
	const at = list.findIndex((entry) => entry.id === changed.id);
	if (at < 0) return [...list, changed];
	if ((list[at]!.revision ?? 0) > (changed.revision ?? 0)) return list;
	return list.map((entry, index) => (index === at ? changed : entry));
}

/** The AI chosen in the panel (the one asked by the AI in the editor too), and the options chosen for it. */
export function chosenAI(storage: ChoiceStorage = keptChoices): { agent: string; options: Record<string, string> } {
	const agent = storage.get(AGENT_KEY) || 'pi';
	try {
		return { agent, options: JSON.parse(storage.get(OPTIONS_KEY(agent)) ?? '{}') as Record<string, string> };
	} catch {
		return { agent, options: {} };
	}
}
