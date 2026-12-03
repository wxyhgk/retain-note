import type { AsideRecord, Conversation, ConversationEvent, ConversationItem, ConversationOption, Delegation, FormSchema, FoundConversation, ImportableSession } from '@blog/agent-protocol/conversation.ts';
import { follow } from './events.ts';
import { jsonOptions, request } from './http.ts';

/**
 * The AI panel (server/routes/conversations.mjs): its AIs, its conversations, what is said in them, their services and
 * models, the AI in the editor, 问问. What a conversation is made of is @blog/agent-protocol's, shared with the server.
 */
export type { AsideRecord, ChangedFile, Conversation, Delegation, DelegationEvent, DelegationUsage, DelegatedFrom, ConversationEvent, ConversationItem, ConversationOption, FormField, FormSchema, FoundConversation, ImportableSession, RememberedFile, Subagent, ToolContent } from '@blog/agent-protocol/conversation.ts';

/**
 * The AIs besides pi (server/ai/agent-settings.mjs), as 设置 › AI lists them: each whether it is in the AI
 * panel beside pi; one connected from the ACP registry with what it said of itself (`description`, `repository`).
 */
export type AgentsShown = { agents: Array<{ id: string; name: string; install: string; on: boolean; description?: string; repository?: string }>; goOnAfterRestart?: boolean; panelDefault?: string };

/**
 * An AI of the official ACP registry (server/ai/acp-agent-catalog.mjs), as 设置 › AI › 接入更多 AI lists it to connect: how it
 * is run (npx, uvx, or a program for this machine), whether RetainNote's tools work with it.
 */
export type CatalogAgent = {
	id: string;
	name: string;
	version: string;
	description: string;
	repository: string | null;
	distributions: {
		npx?: { package: string; args: string[] };
		uvx?: { package: string; args: string[] };
		binary?: Record<string, { archive: string; command: string; sha256?: string; args: string[] }>;
	};
	retainnoteMcp: boolean;
};

export function agentCatalog(): Promise<{ agents: CatalogAgent[] }> {
	return request('/api/retainnote/agents/catalog');
}

/** Connects `agent` as it is run by `distribution` (what it downloads, approved by the author's click). */
export function connectCatalogAgent(choice: { id: string; version: string; distribution: 'npx' | 'uvx' | 'binary'; package?: string; platform?: string; archive?: string; command?: string; sha256?: string }): Promise<{ agent: { id: string; name: string }; package: string; requiresFirstLaunchDownload: boolean }> {
	return request('/api/retainnote/agents/catalog/connect', jsonOptions('POST', choice));
}

export function listAgents(): Promise<AgentsShown> {
	return request<AgentsShown>('/api/retainnote/agents');
}

/** The AIs turned on (`on`, their ids), the others off. */
export function saveAgents(on: string[]): Promise<AgentsShown> {
	return request<AgentsShown>('/api/retainnote/agents', jsonOptions('PUT', { on }));
}

/** Whether a turn RetainNote's restart cut off is gone on with once it is back (设置 › AI › 通用). */
/** 通用 › 新对话默认用: the AI a new conversation is begun with. */
export function savePanelDefault(agent: string): Promise<AgentsShown> {
	return request<AgentsShown>('/api/retainnote/agents', jsonOptions('PUT', { panelDefault: agent }));
}

export function saveGoOnAfterRestart(on: boolean): Promise<AgentsShown> {
	return request<AgentsShown>('/api/retainnote/agents', jsonOptions('PUT', { goOnAfterRestart: on }));
}


const conversationApi = (id: string, action = '') => `/api/retainnote/conversations/${encodeURIComponent(id)}${action ? `/${action}` : ''}`;

/** The AIs the panel can talk to, the one chosen first, and the conversations going on. */
export function listConversations(): Promise<{ agents: Array<{ id: string; name: string; kind?: 'claude' | 'pi' | 'codex' | 'other'; billing?: 'free' | 'metered' | 'account' | null }>; default: string; conversations: Conversation[] }> {
	return request('/api/retainnote/conversations');
}

/** One conversation as the list says it (an error, 404, if there is none): one opened by its id alone, the list not read. */
export function conversationSummary(id: string): Promise<Conversation> {
	return request(conversationApi(id, 'summary'));
}

/**
 * An answer the server has drawn already (server/ai/answer-html.mjs): the whole `.ai-message`, sanitized, and the
 * version it was drawn at (`r1.<RULES_VERSION>.<hashText(text)>`), checked against the answer's words before it is used.
 */
export type RenderedAnswer = { id: string; html: string; htmlVersion: string };

/** Most answers asked for in one request, as the server takes them (server/ai/answer-rendering.mjs). */
export const RENDERED_ANSWERS_AT_MOST = 16;

/**
 * Finished answers of conversation `id` drawn by the server: those of `items` (answer item ids, 16 at most, each a
 * finished answer: one still being written is refused, 409), or none given, its latest 8. Fewer may come back (4 MiB of
 * HTML at most in one), and none when the server has none (an error).
 */
export function renderedAnswers(id: string, items: readonly string[] = [], { signal }: { signal?: AbortSignal } = {}): Promise<{ answers: RenderedAnswer[] }> {
	if (items.length > RENDERED_ANSWERS_AT_MOST) return Promise.reject(new RangeError(`At most ${RENDERED_ANSWERS_AT_MOST} answers in one request`));
	const query = new URLSearchParams();
	for (const item of items) query.append('item', item);
	return request(`${conversationApi(id, 'rendered-answers')}${items.length ? `?${query}` : ''}`, signal ? { signal } : undefined);
}

/** Those in memory only, as they are now (at work, waiting for the author): asked again and again by the chat list. */
export function liveConversations(): Promise<{ conversations: Conversation[] }> {
	return request('/api/retainnote/conversations/live');
}

/** Begins a conversation with `agent`, in blog/ (each thing said is told where the author is); resolves once it is ready. */
/** A conversation begun with `agent`; `page`: to be opened in the editor, its page in chats/ made at once. */
export function startConversation(agent: string, { page = false, shellSandbox = false }: { page?: boolean; shellSandbox?: boolean } = {}): Promise<Conversation> {
	return request('/api/retainnote/conversations', jsonOptions('POST', { agent, page, shellSandbox }));
}

/** Begins a shared room in which the selected AIs answer in sequence and see earlier replies. */
export function startGroupChat(agents: string[], maxRounds = 3): Promise<Conversation> {
	return request('/api/retainnote/group-chats', jsonOptions('POST', { agents, maxRounds }));
}

/** Says a plain-text message in a shared Agent room. */
export function tellGroupChat(id: string, text: string): Promise<void> {
	return request(conversationApi(id, 'prompt'), jsonOptions('POST', { text }));
}

/** Follows a conversation: all of it first, then each change. Returns the function that stops. */
export function followConversation(id: string, listener: (event: ConversationEvent) => void): () => void {
	// Lost: said (until it comes back, as `all`), and followed again.
	return follow(conversationApi(id, 'events'), listener, { reconnect: true, onLost: () => listener({ type: 'lost' }) });
}

/** Where the author is, told with what they say: the article open, the lines selected in it, the articles named with @. */
/** `widgets`: what the widgets in the conversation told of themselves since it was last spoken to (note.tell). */
/** `open`: the page open, given or not (the chip not clicked): the AI is told which it is, not its words. */
export type ConversationContext = { article?: string; open?: string; selection?: { start: number; end: number; text: string; words?: string }; mentions?: string[]; widgets?: Array<{ title: string; state: unknown }> };


/**
 * Says `text` in a conversation; `steer`: while it works (`canSteer`), taken as soon as it can be. `pictures`: paths
 * of pictures kept for it (keepConversationPicture); `quotes`: what was quoted of it (Markdown), put before;
 * `pastes`: what was pasted at length, after. `chats`: other conversations named with @ (their ids), each given as a
 * file of what was said in it.
 */
export async function tellConversation(id: string, text: string, context: ConversationContext = {}, { steer = false, pictures = [], files = [], quotes = [], pastes = [], chats = [] }: { steer?: boolean; pictures?: string[]; files?: string[]; quotes?: string[]; pastes?: string[]; chats?: string[] } = {}): Promise<void> {
	await request(conversationApi(id, 'prompt'), jsonOptions('POST', { text, context, ...(steer ? { steer } : {}), ...(pictures.length ? { pictures } : {}), ...(files.length ? { files } : {}), ...(quotes.length ? { quotes } : {}), ...(pastes.length ? { pastes } : {}), ...(chats.length ? { chats } : {}) }));
}

/** A picture given with what is said, kept in the conversation's folder: its path, to send it by. */
export async function keepConversationPicture(id: string, picture: Blob): Promise<string> {
	const { path } = await request<{ path: string }>(`${conversationApi(id, 'pictures')}?type=${encodeURIComponent(picture.type)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: picture });
	return path;
}

/** A file given with what is said (a PDF, a table, an output), kept in the conversation's folder: its path, told the AI. */
export async function keepConversationFile(id: string, file: File): Promise<string> {
	const { path } = await request<{ path: string }>(`${conversationApi(id, 'files')}?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
	return path;
}

export function conversationAttachmentUrl(id: string, item: string, name: string): string {
	return conversationApi(id, `attachments/${encodeURIComponent(item)}/${encodeURIComponent(name)}`);
}

/** A question it asked, answered: what was chosen (`accept`), skipped (`decline`). */
export async function answerQuestion(id: string, question: string, answer: { action: 'accept'; content: Record<string, unknown> } | { action: 'decline' | 'cancel' }): Promise<void> {
	await request(`${conversationApi(id, 'questions')}/${encodeURIComponent(question)}`, jsonOptions('POST', answer));
}

/** 记住这条？ answered: 记住 (`keep`), the preference added to .agents/memory/preferences.md; 不用, taken out and not offered again. */
export async function answerMemory(id: string, item: string, keep: boolean): Promise<void> {
	await request(`${conversationApi(id, 'memory')}/${encodeURIComponent(item)}`, jsonOptions('POST', { keep }));
}

/** 记下了 undone (撤销): what the turn wrote into the AIs' memory put back as it was; the item as it is then. */
export async function undoRemembered(id: string, item: string): Promise<Extract<ConversationItem, { kind: 'remembered' }>> {
	return request(`${conversationApi(id, 'remembered')}/${encodeURIComponent(item)}/undo`, jsonOptions('POST', {}));
}

/** Whether preferences said in the AI panel are offered to be remembered (设置 › AI › 记忆), and the model asked (null: none). */
export type MemorySuggestShown = { on: boolean; model: { service: string; model: string } | null };

export function memorySuggest(): Promise<MemorySuggestShown> {
	return request<MemorySuggestShown>('/api/retainnote/memory-suggest');
}

export function saveMemorySuggest(on: boolean): Promise<MemorySuggestShown> {
	return request<MemorySuggestShown>('/api/retainnote/memory-suggest', jsonOptions('PUT', { on }));
}

/** The last turn, gone wrong or stopped, gone on with where it was (重试, 继续): nothing said again. */
export async function againConversation(id: string): Promise<void> {
	await request(conversationApi(id, 'again'), jsonOptions('POST', {}));
}

/** A turn its usage limit stopped (the error item `item`): gone on with when that resets (`auto`), or not. */
export function setLimitAuto(id: string, item: string, auto: boolean): Promise<{ resetAt: number | null; auto: boolean }> {
	return request(conversationApi(id, `limit/${encodeURIComponent(item)}`), jsonOptions('POST', { auto }));
}

/**
 * Gone back to before what was said in `item` (回退): it and all after it taken out (the AI forgets them too);
 * `files`, what the turns since changed put back. What was said there, given back to be changed and said again.
 */
export function rewindConversation(id: string, item: string, files: boolean): Promise<{ text: string; quotes: string[]; restored: string[]; failed: Array<{ path: string; why: string }> }> {
	return request(conversationApi(id, 'rewind'), jsonOptions('POST', { item, files }));
}

/** A conversation of its own from this one, through the turn of `item` (另开对话). */
export function forkConversation(id: string, item: string): Promise<Conversation> {
	return request(conversationApi(id, 'fork'), jsonOptions('POST', { item }));
}

/** A file a turn changed (its `changes` item), before and after (null: not there then, or not text). */
export function conversationChange(id: string, item: string, path: string): Promise<{ path: string; before: string | null; after: string | null }> {
	return request(`${conversationApi(id, `changes/${encodeURIComponent(item)}`)}?path=${encodeURIComponent(path)}`);
}

/** What a turn changed put back (`paths`, or all): those changed again since named, not put back, unless `force`. */
export function undoConversationChanges(id: string, item: string, paths: string[] | null, force = false): Promise<{ changedSince: string[]; restored: string[]; failed: Array<{ path: string; why: string }> }> {
	return request(`${conversationApi(id, `changes/${encodeURIComponent(item)}`)}/undo`, jsonOptions('POST', { paths, force }));
}

/** The conversations with all these words in them (搜索对话), the latest first. */
export async function searchConversations(query: string): Promise<FoundConversation[]> {
	return (await request<{ results: FoundConversation[] }>(`/api/retainnote/conversations/search?q=${encodeURIComponent(query)}`)).results;
}

/** 导入其他 AI 的对话: the sessions of Claude Code, Codex, pi and OpenCode on this machine, the latest first. */
export function listImportableSessions(): Promise<{ sessions: ImportableSession[]; truncated: Record<string, number> }> {
	return request('/api/retainnote/conversations/importable');
}

/**
 * Those picked kept as conversations (those imported before as they are): each conversation's id, title, whether it is
 * new; those that could not be, and why.
 */
export function importSessions(sessions: Array<Pick<ImportableSession, 'source' | 'externalId'>>): Promise<{ conversations: Array<{ id: string; title: string; imported: boolean }>; failed: Array<{ key: string; why: string }> }> {
	return request('/api/retainnote/conversations/import', jsonOptions('POST', { sessions }));
}

export async function stopConversation(id: string): Promise<void> {
	await request(conversationApi(id, 'cancel'), jsonOptions('POST', {}));
}

/** 同时问几个 AI: what was said given to `agents` too (each with the model chosen for it), only reading. */
export function delegateTo(id: string, agents: Array<{ id: string; model?: string; modelName?: string }>, task: string, { readOnly = true }: { readOnly?: boolean } = {}): Promise<{ delegations: Delegation[] }> {
	return request(conversationApi(id, 'delegations'), jsonOptions('POST', { agents, task, readOnly }));
}

/** A 子 AI stopped (停止). */
export function cancelDelegation(id: string, task: string): Promise<Delegation> {
	return request(conversationApi(id, `delegations/${encodeURIComponent(task)}/cancel`), jsonOptions('POST', {}));
}

/** A paid AI an AI delegated to: the author's yes (同意). */
/**
 * A 子 AI that failed (or was stopped, cut off) tried again: the same task, AI and model delegated anew, in the same
 * turn (the new task says `retryOf`, the old one `retriedBy`).
 */
export function retryDelegation(id: string, task: string): Promise<Delegation> {
	return request<Delegation>(conversationApi(id, `delegations/${encodeURIComponent(task)}/retry`), jsonOptions('POST', {}));
}

export function approveDelegation(id: string, task: string): Promise<Delegation> {
	return request(conversationApi(id, `delegations/${encodeURIComponent(task)}/approve`), jsonOptions('POST', {}));
}

/** The author's answer to leave the agent asked: one of its options, or `null` for no. */
export async function answerConversation(id: string, permission: string, option: string | null): Promise<void> {
	await request(conversationApi(id, `permissions/${encodeURIComponent(permission)}`), jsonOptions('POST', { option }));
}

/**
 * Gone on with by another service (`provider`: Claude Code's, pi's or Codex's, with the `model` of it for Codex) or
 * another AI (`agent`), what was said kept.
 */
export function switchConversation(id: string, to: { agent?: string; provider?: string; model?: string }): Promise<Conversation> {
	return request(conversationApi(id, 'switch'), jsonOptions('POST', to));
}

/** Its goal (/goal) set, paused, gone on with or cleared: the conversation as it is then. */
export function setConversationGoal(id: string, command: { action: 'set'; objective: string } | { action: 'pause' | 'resume' | 'clear' }): Promise<Conversation> {
	return request(conversationApi(id, 'goal'), jsonOptions('POST', command));
}

export function setConversationOption(id: string, configId: string, value: string | boolean): Promise<Conversation> {
	return request(conversationApi(id, 'options'), jsonOptions('POST', { configId, value }));
}

/** A service the panel's Claude Code can talk to (server/ai/panel-models.mjs): its address and models; whether a key is saved. */
export type PanelProvider = { id: string; name: string; baseUrl: string; keyStyle: string; main: string; fast: string; keyUrl: string; hasKey: boolean; suggested: { baseUrl: string; main: string; fast: string } };

export type PanelModelsShown = { chosen: string; providers: PanelProvider[] };

export type PanelAccounts = { claude: { loggedIn: boolean; plan: string; missing: boolean }; codex: { loggedIn: boolean; how: string; missing: boolean } };

export function panelModels(): Promise<PanelModelsShown> {
	return request('/api/retainnote/panel-models');
}

/** Chooses a service, with what is given of it (`apiKey: ''` forgets its key; left out, kept). */
export function savePanelModels(change: { provider: string; baseUrl?: string; apiKey?: string; main?: string; fast?: string }): Promise<PanelModelsShown> {
	return request('/api/retainnote/panel-models', jsonOptions('PUT', change));
}

/** Tries the service chosen with a word: what it answered, or why it did not. */
export function checkPanelModels(): Promise<{ ok: true; model: string; answered: string }> {
	return request('/api/retainnote/panel-models/check', jsonOptions('POST', {}));
}

/**
 * A service pi can use (its own catalog of them), by the environment variable it reads the key from; where 设置 › AI
 * lists it (`group`: 国内, 国外, 中转, 本机), its name there when the whole is long (`short`), the line under it (`site`),
 * what else a search finds it by (`words`).
 */
export type PiProvider = { id: string; name: string; env: string; keyUrl: string; hasKey: boolean; group?: 'cn' | 'global' | 'relay' | 'local'; short?: string; site?: string; words?: string };

export function piModels(): Promise<{ chosen: string; providers: PiProvider[] }> {
	return request('/api/retainnote/panel-models/pi');
}

export function savePiModels(change: { provider: string; apiKey?: string }): Promise<{ chosen: string; providers: PiProvider[] }> {
	return request('/api/retainnote/panel-models/pi', jsonOptions('PUT', change));
}

/** pi asks the service a word with its first model: what it answered, and the service's models in pi's catalog. */
export function checkPiModels(): Promise<{ ok: true; model: string; answered: string; models: string[] }> {
	return request('/api/retainnote/panel-models/pi/check', jsonOptions('POST', {}));
}

/**
 * A service the panel's Codex can talk to (server/ai/codex-services.mjs), one of OpenAI's Responses API: its address,
 * the model typed for it and those it listed when saved (`choices`: what the model menu offers of it), whether a key is
 * saved (never the key).
 */
export type CodexService = { id: string; preset: string; name: string; baseUrl: string; model: string; models: string[]; choices: string[]; hasKey: boolean };
/** A kind of service offered first: its address, where its key is got, a model suggested. */
export type CodexPreset = { id: string; name: string; baseUrl: string; keyUrl: string; model: string };
/** Codex's services; the one a new conversation of Codex begins on (`last`: a service's id, or `own`'s). */
export type CodexServicesShown = { last: string; own: { id: string; name: string }; presets: CodexPreset[]; services: CodexService[] };
/** A service as typed: a new one without `id`; a key left empty keeps the one saved. */
export type CodexServiceChange = { id?: string; preset?: string; name?: string; baseUrl?: string; apiKey?: string; model?: string };
export type CodexChecked = { ok: true; model: string; answered: string; models: string[] };

export function codexServices(): Promise<CodexServicesShown> {
	return request('/api/retainnote/panel-models/codex');
}

/** Tried as Codex talks to it (its models listed, a word asked of its Responses API), saved only if Codex can use it. */
export function saveCodexService(change: CodexServiceChange): Promise<CodexServicesShown & { saved: string; checked: CodexChecked }> {
	return request('/api/retainnote/panel-models/codex', jsonOptions('POST', change));
}

/** Tried as Codex talks to it, not saved: what it answered and its models, or why Codex could not use it. */
export function checkCodexService(change: CodexServiceChange): Promise<CodexChecked> {
	return request('/api/retainnote/panel-models/codex/check', jsonOptions('POST', change));
}

/** The service a new conversation of Codex begins on. */
export function chooseCodexService(id: string): Promise<CodexServicesShown> {
	return request('/api/retainnote/panel-models/codex/use', jsonOptions('POST', { id }));
}

export function deleteCodexService(id: string): Promise<CodexServicesShown> {
	return request(`/api/retainnote/panel-models/codex/${encodeURIComponent(id)}/delete`, jsonOptions('POST', {}));
}

export function panelAccounts(): Promise<PanelAccounts> {
	return request('/api/retainnote/panel-models/accounts');
}

/**
 * 用 DeepSeek 账号登录 (server/ai/deepseek-account.mjs): RetainNote's DeepSeek Harness, downloaded or being downloaded,
 * signed in or signing in; the account's pages (usage, topping up) once dsh has said them.
 */
export type DeepSeekAccountShown = {
	installed: boolean;
	version: string;
	size: string;
	nodeOk: boolean;
	node: string;
	signedIn: boolean;
	/** `registry`: where it comes from (`npmmirror`: the mirror in China; `own`: the one npm is set up with). */
	installing: { phase: 'downloading' | 'failed'; since: number; bytes: number; registry?: string | null; error?: string } | null;
	signingIn: { phase: string; url?: string; error?: string; since: number } | null;
	links: { usageUrl: string; topUpUrl: string } | null;
};

/** What goes with a sign-in: the author's language and time zone (DeepSeek's page is shown in it). */
const signInClient = () => ({ locale: document.documentElement.lang || navigator.language || 'zh-CN', timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60 });

export function deepseekAccount(): Promise<DeepSeekAccountShown> {
	return request('/api/retainnote/deepseek-account');
}

/** OpenCode on this machine (opencode-program.mjs): its free models, no login. */
export type OpenCodeShown = {
	installed: boolean;
	source: 'test' | 'retainnote' | 'installer' | 'path' | null;
	version: string | null;
	site: string;
	/** RetainNote can download its own here (a platform OpenCode builds for). */
	downloadable: boolean;
	size: string;
	installing: { phase: 'downloading' | 'failed'; since: number; bytes: number; total: number | null; registry: string | null; error?: string } | null;
};

export function opencodeStatus(): Promise<OpenCodeShown> {
	return request('/api/retainnote/opencode');
}

/** RetainNote's own OpenCode downloaded (its progress in opencodeStatus().installing). */
export function installOpenCode(): Promise<OpenCodeShown> {
	return request('/api/retainnote/opencode/install', jsonOptions('POST', {}));
}

/** OpenCode turned on among the AI panel's AIs (免费用 OpenCode). */
export function useOpenCode(): Promise<OpenCodeShown> {
	return request('/api/retainnote/opencode/use', jsonOptions('POST', {}));
}

export function installDeepSeek(): Promise<DeepSeekAccountShown> {
	return request('/api/retainnote/deepseek-account/install', jsonOptions('POST', {}));
}

/** Begins signing in: the DeepSeek page to open in the browser (the rest in deepseekAccount().signingIn). */
export function signInDeepSeek(): Promise<{ url: string }> {
	return request('/api/retainnote/deepseek-account/sign-in', jsonOptions('POST', signInClient()));
}

export function cancelDeepSeekSignIn(): Promise<DeepSeekAccountShown> {
	return request('/api/retainnote/deepseek-account/cancel', jsonOptions('POST', {}));
}

export function signOutDeepSeek(): Promise<DeepSeekAccountShown> {
	return request('/api/retainnote/deepseek-account/sign-out', jsonOptions('POST', signInClient()));
}

/** The AI in the editor (@blog/agents/inline-ai.mjs): a session of `agent` made ready, as the author is about to ask. */
/**
 * What the AI panel's welcome offers to ask (server/ai/welcome-suggestions.mjs): a short label, the sentence it puts in
 * the input; of the day's batch or of the page open; made by the cheap model, the panel's AI, or put together from the
 * titles (`composed`). `stale`: a model could make better now (makeWelcomeIdeas).
 */
export type WelcomeIdea = { label: string; prompt: string; from: 'daily' | 'page'; source: 'cheap' | 'agent' | 'composed' };
export type WelcomeIdeas = { ideas: WelcomeIdea[]; stale: boolean };

/** What the welcome shows at once, with the page `page` open (its slug; '' none) and `agent` chosen. */
export function welcomeIdeas(asked: { page: string; agent: string }): Promise<WelcomeIdeas> {
	return request(`/api/retainnote/welcome/suggestions?${new URLSearchParams(asked)}`);
}

/** The welcome's lines made by a model where they are not of now (`force`, 换一批: anyway); resolves once they are. */
export function makeWelcomeIdeas(asked: { page: string; agent: string; options: Record<string, string>; force?: boolean }): Promise<WelcomeIdeas> {
	return request('/api/retainnote/welcome/suggestions', jsonOptions('POST', asked));
}

export async function warmInline(agent: string): Promise<void> {
	await request('/api/retainnote/inline/warm', jsonOptions('POST', { agent }));
}

/**
 * 问问 (@blog/agents/ai-aside.mjs): `question` asked beside the conversation `id`, of the words `selected` in its answer
 * `item`, in the card `aside` (asked there before) or a new one: its id, to follow what it answers. `kind` opinion:
 * the answer looked at by `agent` with `model`, only reading (让另一个 AI 看看).
 */
export function askAside(id: string, asked: { aside?: string | null; agent: string; options: Record<string, string>; item: string; selected: string; question: string; kind?: 'aside' | 'opinion'; model?: string }): Promise<{ aside: string }> {
	return request(conversationApi(id, 'aside'), jsonOptions('POST', asked));
}

/** What a 问问 card is answered, as a conversation's events; lost, not followed again (its card says so). */
export function followAside(aside: string, listener: (event: ConversationEvent) => void): () => void {
	return follow(`/api/retainnote/asides/${encodeURIComponent(aside)}/events`, listener, { onLost: () => listener({ type: 'lost' }) });
}

export async function stopAside(aside: string): Promise<void> {
	await request(`/api/retainnote/asides/${encodeURIComponent(aside)}/cancel`, jsonOptions('POST', {}));
}

/** Its card closed: its session let go. */
export async function closeAside(aside: string): Promise<void> {
	await request(`/api/retainnote/asides/${encodeURIComponent(aside)}/close`, jsonOptions('POST', {}));
}

/** What the AI in the editor is asked: the blocks selected rewritten, or something written where the caret is. */
export type InlineAsk = { id: string; agent: string; options: Record<string, string>; mode: 'rewrite' | 'write'; instruction: string; slug: string; selected: string; before: string; after: string };

/** The Markdown that goes in place of the blocks selected (rewrite), or where the caret is (write). */
export function askInline(asked: InlineAsk): Promise<{ markdown: string }> {
	return request('/api/retainnote/inline', jsonOptions('POST', asked));
}

export async function cancelInline(id: string): Promise<void> {
	await request(`/api/retainnote/inline/${encodeURIComponent(id)}/cancel`, jsonOptions('POST', {}));
}

export async function closeConversation(id: string): Promise<void> {
	await request(conversationApi(id, 'close'), jsonOptions('POST', {}));
}

/** A conversation of the AI tab given its page (chats/<id>/index.md), to be opened in the editor. */
export function pageConversation(id: string): Promise<Conversation> {
	return request(conversationApi(id, 'page'), jsonOptions('POST', {}));
}

/** A conversation gone, its folder of chats/ too. */
export async function deleteConversation(id: string): Promise<void> {
	await request(conversationApi(id, 'delete'), jsonOptions('POST', {}));
}

/** A conversation named by the author (the AI's own title no longer put over it). */
export async function renameConversation(id: string, title: string): Promise<void> {
	await request(conversationApi(id, 'title'), jsonOptions('POST', { title }));
}
