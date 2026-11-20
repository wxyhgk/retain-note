import { follow } from './events.ts';
import { jsonOptions, request } from './http.ts';

/**
 * The AI panel (server/routes/conversations.mjs): its AIs, its conversations, what is said in them, their services and
 * models, the AI in the editor, 问问.
 */

/** 设置 › AI › 高级 (server/ai/agent-settings.mjs): Claude Code and Codex, each whether it is in the AI panel beside pi. */
export type AgentsShown = { agents: Array<{ id: string; name: string; install: string; on: boolean }> };

export function listAgents(): Promise<AgentsShown> {
	return request<AgentsShown>('/api/studio/agents');
}

/** Those of 高级 turned on (`on`, their ids), the others off. */
export function saveAgents(on: string[]): Promise<AgentsShown> {
	return request<AgentsShown>('/api/studio/agents', jsonOptions('PUT', { on }));
}

/** One of a conversation's options (model, mode, effort…), as its agent offers them (ACP's session config options). */
export type ConversationOption = {
	id: string;
	name: string;
	description?: string | null;
	category?: string | null;
	type: 'select' | 'boolean';
	currentValue: string | boolean;
	options?: Array<{ value: string; name: string; description?: string | null } | { group: string; name: string; options: Array<{ value: string; name: string; description?: string | null }> }>;
};

/** A conversation of the AI panel (server/ai/agent-sessions.mjs). */
export type Conversation = {
	id: string;
	agent: { id: string; name: string };
	slug: string | null;
	cwd: string;
	title: string;
	/** `saved`: kept in chats/, its agent not running; spoken to, it goes on (its agent's session loaded again). */
	state: 'starting' | 'idle' | 'running' | 'closed' | 'failed' | 'saved';
	error: string;
	created: string;
	updated: string;
	configOptions: ConversationOption[];
	/** Its slash commands (/compact…), as its agent offers them; `hint`: what to write after one. */
	commands: Array<{ name: string; description: string; hint?: string }>;
	usage: { used: number; size: number; cost: { amount: number; currency: string } | null } | null;
	/** The service Claude Code or pi talks to (its name, its id), when not the Claude account or pi's own setting. */
	service: string | null;
	serviceId?: string | null;
	/** The last item written on its page (chats/<id>/index.md); what comes after is the turn going on. */
	pageThrough: string | null;
	/** Whether it has a page (opened in the editor as one): spoken to, or begun as one. */
	onPage: boolean;
	/** Whether it can be spoken to while it works (pi in the Studio's process, Claude Code, Codex). */
	canSteer?: boolean;
	/** Whether its agent takes pictures with what it is told. */
	/** Whether its agent takes pictures; null till it has said (as it starts). */
	seesPictures?: boolean | null;
};

/** A tool call's content: words, a change to a file, or a terminal. */
export type ToolContent = { type: 'content'; content: { type: string; text?: string } } | { type: 'diff'; path: string; oldText?: string | null; newText: string } | { type: 'terminal'; terminalId: string };

/**
 * A subagent a tool call runs (pi's subagent extension), as it is now: what it was given, what it is doing, its steps
 * so far (the last few), how long (`startedAt`, `endedAt`: ms), how much (tokens, cost), what it said in the end.
 */
export type Subagent = { id: string; name: string; task: string; status: 'waiting' | 'running' | 'completed' | 'failed' | 'interrupted'; model: string; step: number | null; steps: Array<{ title: string; kind: string; failed: boolean }>; toolUses: number; turns: number; tokens: number; cost: number; doing: string; output: string; error: string; startedAt: number; endedAt: number | null };

/** What a conversation is made of, in order. */
export type ConversationItem =
	/** `checkpoint`: the notes as they were just before it was said (it can be gone back to, its files too). */
	| { kind: 'user'; id: string; text: string; context?: { article: string | null; selection: string | null; mentions: string[]; articleSlug?: string | null; mentionSlugs?: string[]; widgets?: string[] }; steer?: boolean; quotes?: string[]; pictures?: string[]; files?: string[]; pastes?: string[]; checkpoint?: string }
	| { kind: 'message'; id: string; text: string }
	| { kind: 'thought'; id: string; text: string }
	| { kind: 'tool'; id: string; title: string; toolKind: string; status: 'pending' | 'in_progress' | 'completed' | 'failed' | 'interrupted'; content: ToolContent[]; locations: Array<{ path: string; line?: number | null }>; rawInput: unknown; output: string; exitCode: number | null; subagents?: Subagent[]; startedAt?: number; endedAt?: number }
	| { kind: 'plan'; id: string; entries: Array<{ content: string; priority: string; status: 'pending' | 'in_progress' | 'completed' }> }
	/** Its context compacted (what was said before made a summary). */
	| { kind: 'compaction'; id: string; status: 'in_progress' | 'completed' | 'failed' | 'cancelled'; error: string; summary: string }
	/** A question it asks (a form: its fields a JSON Schema's properties); `answer` once answered. */
	| { kind: 'question'; id: string; toolCallId: string | null; message: string; schema: FormSchema; answer: { action: 'accept'; content: Record<string, unknown> } | { action: 'decline' | 'cancel' } | null }
	| { kind: 'permission'; id: string; title: string; toolCallId: string | null; options: Array<{ optionId: string; name: string; kind: 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always' }>; chosen: string | null }
	/** `resume`: a turn over with nothing said; it can be asked to go on (接着说). */
	| { kind: 'notice'; id: string; severity: string; title: string; description: string; resume?: boolean; passing?: boolean }
	| { kind: 'stop'; id: string; reason: string }
	| { kind: 'error'; id: string; message: string }
	/** The files a turn changed, at its end (`undone`: those put back since). */
	| { kind: 'changes'; id: string; from: string; to: string; files: ChangedFile[]; undone?: string[] };

/** A file a turn changed: its lines added and taken away (text), whether how it was before is kept (`copied`). */
export type ChangedFile = { path: string; status: 'added' | 'changed' | 'deleted'; added?: number; removed?: number; copied: boolean };

/** A conversation found by its words: where they are (the author's, or the AI's). */
export type FoundConversation = { id: string; title: string; agent: { id: string; name: string }; updated: string; hits: Array<{ kind: 'user' | 'message'; text: string }> };

/** 问问 asked beside a conversation (server/ai/ai-aside.mjs), kept with it: of which answer, the words, what was asked and answered. */
export type AsideRecord = { id: string; item: string; selected: string; created: string; turns: Array<{ question: string; answer: string; failed?: string }> };

export type ConversationEvent =
	| { type: 'all'; session: Conversation; items: ConversationItem[]; asides?: AsideRecord[] }
	/** A 问问 asked beside it, kept (asked again: in its place). */
	| { type: 'aside'; aside: AsideRecord }
	/** `after`: a new one put after that one, not at the end (what a turn changed, listed once something was said after it). */
	| { type: 'item'; item: ConversationItem; after?: string }
	| { type: 'append'; id: string; text: string }
	/** Items taken out: what said a turn went wrong, the turn gone on with (againConversation). */
	| { type: 'gone'; ids: string[] }
	| { type: 'session'; session: Conversation }
	/** Its connection to the server gone; followed again (it comes back as `all`). */
	| { type: 'lost' };

const conversationApi = (id: string, action = '') => `/api/studio/conversations/${encodeURIComponent(id)}${action ? `/${action}` : ''}`;

/** The AIs the panel can talk to, the one chosen first, and the conversations going on. */
export function listConversations(): Promise<{ agents: Array<{ id: string; name: string; kind?: 'claude' | 'pi' | 'other' }>; default: string; conversations: Conversation[] }> {
	return request('/api/studio/conversations');
}

/** Begins a conversation with `agent`, in blog/ (each thing said is told where the author is); resolves once it is ready. */
/** A conversation begun with `agent`; `page`: to be opened in the editor, its page in chats/ made at once. */
export function startConversation(agent: string, { page = false }: { page?: boolean } = {}): Promise<Conversation> {
	return request('/api/studio/conversations', jsonOptions('POST', { agent, page }));
}

/** Follows a conversation: all of it first, then each change. Returns the function that stops. */
export function followConversation(id: string, listener: (event: ConversationEvent) => void): () => void {
	// Lost: said (until it comes back, as `all`), and followed again.
	return follow(conversationApi(id, 'events'), listener, { reconnect: true, onLost: () => listener({ type: 'lost' }) });
}

/** Where the author is, told with what they say: the article open, the lines selected in it, the articles named with @. */
/** `widgets`: what the widgets in the conversation told of themselves since it was last spoken to (note.tell). */
export type ConversationContext = { article?: string; selection?: { start: number; end: number; text: string; words?: string }; mentions?: string[]; widgets?: Array<{ title: string; state: unknown }> };

/** The fields of a question an AI asks: a JSON Schema's, each a choice of one (`oneOf`), of several (`items.anyOf`) or words. */
export type FormField = { type: string; title?: string; description?: string; oneOf?: Array<{ const: string; title?: string; description?: string }>; items?: { anyOf?: Array<{ const: string; title?: string; description?: string }> } };

export type FormSchema = { type: 'object'; properties: Record<string, FormField>; required?: string[] };

/**
 * Says `text` in a conversation; `steer`: while it works (`canSteer`), taken as soon as it can be. `pictures`: paths
 * of pictures kept for it (keepConversationPicture); `quotes`: what was quoted of it (Markdown), put before;
 * `pastes`: what was pasted at length, after.
 */
export async function tellConversation(id: string, text: string, context: ConversationContext = {}, { steer = false, pictures = [], files = [], quotes = [], pastes = [] }: { steer?: boolean; pictures?: string[]; files?: string[]; quotes?: string[]; pastes?: string[] } = {}): Promise<void> {
	await request(conversationApi(id, 'prompt'), jsonOptions('POST', { text, context, ...(steer ? { steer } : {}), ...(pictures.length ? { pictures } : {}), ...(files.length ? { files } : {}), ...(quotes.length ? { quotes } : {}), ...(pastes.length ? { pastes } : {}) }));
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

/** A question it asked, answered: what was chosen (`accept`), skipped (`decline`). */
export async function answerQuestion(id: string, question: string, answer: { action: 'accept'; content: Record<string, unknown> } | { action: 'decline' | 'cancel' }): Promise<void> {
	await request(`${conversationApi(id, 'questions')}/${encodeURIComponent(question)}`, jsonOptions('POST', answer));
}

/** The last turn, gone wrong or stopped, gone on with where it was (重试, 继续): nothing said again. */
export async function againConversation(id: string): Promise<void> {
	await request(conversationApi(id, 'again'), jsonOptions('POST', {}));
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
	return (await request<{ results: FoundConversation[] }>(`/api/studio/conversations/search?q=${encodeURIComponent(query)}`)).results;
}

export async function stopConversation(id: string): Promise<void> {
	await request(conversationApi(id, 'cancel'), jsonOptions('POST', {}));
}

/** The author's answer to leave the agent asked: one of its options, or `null` for no. */
export async function answerConversation(id: string, permission: string, option: string | null): Promise<void> {
	await request(conversationApi(id, `permissions/${encodeURIComponent(permission)}`), jsonOptions('POST', { option }));
}

/** Gone on with by another service (`provider`: Claude Code's or pi's) or another AI (`agent`), what was said kept. */
export function switchConversation(id: string, to: { agent?: string; provider?: string }): Promise<Conversation> {
	return request(conversationApi(id, 'switch'), jsonOptions('POST', to));
}

export function setConversationOption(id: string, configId: string, value: string | boolean): Promise<Conversation> {
	return request(conversationApi(id, 'options'), jsonOptions('POST', { configId, value }));
}

/** A service the panel's Claude Code can talk to (server/ai/panel-models.mjs): its address and models; whether a key is saved. */
export type PanelProvider = { id: string; name: string; baseUrl: string; keyStyle: string; main: string; fast: string; keyUrl: string; hasKey: boolean; suggested: { baseUrl: string; main: string; fast: string } };

export type PanelModelsShown = { chosen: string; providers: PanelProvider[] };

export type PanelAccounts = { claude: { loggedIn: boolean; plan: string; missing: boolean }; codex: { loggedIn: boolean; how: string; missing: boolean } };

export function panelModels(): Promise<PanelModelsShown> {
	return request('/api/studio/panel-models');
}

/** Chooses a service, with what is given of it (`apiKey: ''` forgets its key; left out, kept). */
export function savePanelModels(change: { provider: string; baseUrl?: string; apiKey?: string; main?: string; fast?: string }): Promise<PanelModelsShown> {
	return request('/api/studio/panel-models', jsonOptions('PUT', change));
}

/** Tries the service chosen with a word: what it answered, or why it did not. */
export function checkPanelModels(): Promise<{ ok: true; model: string; answered: string }> {
	return request('/api/studio/panel-models/check', jsonOptions('POST', {}));
}

/** A service pi can use (its own catalog of them), by the environment variable it reads the key from. */
export type PiProvider = { id: string; name: string; env: string; keyUrl: string; hasKey: boolean };

export function piModels(): Promise<{ chosen: string; providers: PiProvider[] }> {
	return request('/api/studio/panel-models/pi');
}

export function savePiModels(change: { provider: string; apiKey?: string }): Promise<{ chosen: string; providers: PiProvider[] }> {
	return request('/api/studio/panel-models/pi', jsonOptions('PUT', change));
}

/** pi asks the service a word with its first model: what it answered, and the service's models in pi's catalog. */
export function checkPiModels(): Promise<{ ok: true; model: string; answered: string; models: string[] }> {
	return request('/api/studio/panel-models/pi/check', jsonOptions('POST', {}));
}

export function panelAccounts(): Promise<PanelAccounts> {
	return request('/api/studio/panel-models/accounts');
}

/** The AI in the editor (server/ai/inline-ai.mjs): a session of `agent` made ready, as the author is about to ask. */
export async function warmInline(agent: string): Promise<void> {
	await request('/api/studio/inline/warm', jsonOptions('POST', { agent }));
}

/**
 * 问问 (server/ai/ai-aside.mjs): `question` asked beside the conversation `id`, of the words `selected` in its answer
 * `item`, in the card `aside` (asked there before) or a new one: its id, to follow what it answers.
 */
export function askAside(id: string, asked: { aside?: string | null; agent: string; options: Record<string, string>; item: string; selected: string; question: string }): Promise<{ aside: string }> {
	return request(conversationApi(id, 'aside'), jsonOptions('POST', asked));
}

/** What a 问问 card is answered, as a conversation's events; lost, not followed again (its card says so). */
export function followAside(aside: string, listener: (event: ConversationEvent) => void): () => void {
	return follow(`/api/studio/asides/${encodeURIComponent(aside)}/events`, listener, { onLost: () => listener({ type: 'lost' }) });
}

export async function stopAside(aside: string): Promise<void> {
	await request(`/api/studio/asides/${encodeURIComponent(aside)}/cancel`, jsonOptions('POST', {}));
}

/** Its card closed: its session let go. */
export async function closeAside(aside: string): Promise<void> {
	await request(`/api/studio/asides/${encodeURIComponent(aside)}/close`, jsonOptions('POST', {}));
}

/** What the AI in the editor is asked: the blocks selected rewritten, or something written where the caret is. */
export type InlineAsk = { id: string; agent: string; options: Record<string, string>; mode: 'rewrite' | 'write'; instruction: string; slug: string; selected: string; before: string; after: string };

/** The Markdown that goes in place of the blocks selected (rewrite), or where the caret is (write). */
export function askInline(asked: InlineAsk): Promise<{ markdown: string }> {
	return request('/api/studio/inline', jsonOptions('POST', asked));
}

export async function cancelInline(id: string): Promise<void> {
	await request(`/api/studio/inline/${encodeURIComponent(id)}/cancel`, jsonOptions('POST', {}));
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

/** The conversations in the order dragged into (the left column's 对话). */
export async function orderConversations(ids: string[]): Promise<void> {
	await request('/api/studio/conversations/order', jsonOptions('PUT', { ids }));
}
