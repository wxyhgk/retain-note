import type { AsideRecord, Conversation, ConversationItem, Delegation, DelegationStepEvent } from '@blog/agent-protocol/conversation.ts';
import type { AsideAsk } from './Aside.tsx';
import type { NoteAnchor } from './annotations.ts';
import type { MenuItem } from '../../common/context-menu.ts';
import type { Layout } from '../../common/layout-menu.ts';
import type { ArticleSummary } from '../../types.ts';
import type { AutomationsAsk } from '../../shell/dialogs/AutomationsDialog.tsx';
import type { OrganizeStyle } from './conversation-words.ts';
import type { RewindTarget } from '../../api/conversations.ts';

/**
 * The AI panel's types (panel-state.ts makes the state, AiPanel.tsx shows it): what it needs of the RetainNote around it
 * (AiPanelHost, PanelServices), its state, what the author says and gives with it, a model as the menu offers it.
 */

/** What the AI panel needs of the RetainNote around it. */
export type AiPanelHost = {
	/** Only for a second conversation beside the main one. */
	split?: { expand(): void; close(): void };
	/** 对话管理 opened (AI 问答's page of all the conversations and their folders); none where there is none (a window of its own). */
	manageChats?(): void;
	/** The article open, if one is. */
	article(): { slug: string; title: string } | null;
	/** Save pending edits before the agent reads a page referenced by this message. */
	flushArticle?(): Promise<boolean>;
	/** Attaches the current article (and, `withSelection`, the editor text selected in it) to the next message. */
	attachCurrentContext?(withSelection: boolean): void;
	noteAnchor?(): NoteAnchor | null;
	showNoteAnchor?(anchor: NoteAnchor): Promise<boolean>;
	/** The articles, to name one with @, and to show one the conversation names. */
	articles(): PageInfo[];
	/** Opens one of the articles (from AI 问答, back in the editor). */
	openArticle(slug: string): void;
	/** A new page with `title` and `body` made and opened (a plan, 存成页面); none where pages cannot be made (a window of its own). */
	newPage?(title: string, body: string): Promise<void>;
	/** Opens one at lines `from`–`to` of its file (an AI's citation of them, `[slug#L12-L18]`), shown and marked. */
	openLines?(slug: string, from: number, to: number): void;
	/** Opens a file of a page (`path` in its folder: a script, a picture) as the editor does (its preview, its editor). */
	openArticleFile?(slug: string, path: string): void;
	/** `action`: a button in it (打开). */
	toast(message: string, action?: { label: string; run(): void }): void;
	/** The toast with a button (撤销) closed, its button done another way (⌘Z); none shown, nothing. */
	untoast?(): void;
	/** Runs a command in the 终端 tab (an account's login). */
	runInTerminal(command: string): void;
	/** Puts Markdown in the article open, where its caret is, as blocks; false when no article is open. */
	insert(markdown: string): boolean | Promise<boolean>;
	/** Refresh the tree and reconcile an open page with the version written by the answer dialog. */
	noteWritten?(slug: string): void;
	/** ⤢: the panel whole, in the middle (AI 问答); ⤡: back in the side. */
	openWhole?(): void;
	closeWhole?(): void;
	/** 显示方式 (侧栏, 悬浮, 全屏) under `anchor`: whether it is whole now, and how to make it so. */
	layout?(anchor: HTMLElement, now: { full: boolean; whole(): void }): void;
	/** 显示方式's `layout` chosen from elsewhere than its button (AI 问答's ··· › 显示方式). */
	place?(layout: Layout, now: { full: boolean; whole(): void }): void;
	/** Another conversation shown (chosen, begun): the one AI 问答 lists as shown. */
	followed?(id: string): void;
	/**
	 * The conversation `id` as the list at the left has it (null: not listed, or not read yet): one opened from there
	 * (the list, ⌘K, 消息) is shown at once, without the server asked for it first.
	 */
	listed?(id: string): Conversation | null;
	/** The conversation shown was given a title, or spoken in (listed anew). */
	changed?(id: string): void;
	/** Its turn is over (done, stopped, failed): what it changed on disk meanwhile can be looked over now. */
	turnOver?(): void;
	/**
	 * What the author is wanted for, in the conversation shown: it waits for them (leave asked, a question), or its turn
	 * is over; null when nothing. Said to them where they are when the panel is not in sight (ai-chat.ts).
	 */
	attention?(what: { kind: 'asking' | 'done'; title: string } | null): void;
};

/** Where the panel's choices are kept (the AI, the conversation left open, the options, the models starred). */
export type ChoiceStorage = {
	get(key: string): string | null;
	keys?(): string[];
	/** null: let go. */
	set(key: string, value: string | null): void;
	/** Told when `key` is changed elsewhere (another device of the author's); returns the function that stops. */
	watch?(key: string, listener: () => void): () => void;
};

/**
 * What the panel opens and uses of the RetainNote's shell and of the browser: the dialogs, the menu, storage, frames and
 * timers. ai-panel.ts gives the RetainNote's (the same in its window and in a window of its own); a test, stand-ins.
 */
export type PanelServices = {
	/**
	 * 回到这里，改一改再问 asked (shell/dialogs/ask.ts askRewind): `turns` said from there on, `files` the AI changed since.
	 * Resolves with the files put back too (`files`), only what was said (`talk`), or not (null).
	 */
	askRewind(turns: number, files: string[]): Promise<'files' | 'talk' | null>;
	/** 搜索对话 (shell/dialogs/ask.ts searchChats): the one chosen shown by `open`. */
	searchChats(open: (id: string) => void): void;
	/**
	 * 整理成笔记 (shell/dialogs/ask.ts askOrganize): how (摘要, 详细, 问答) and under which page (`parent` first; '' the top);
	 * null when given up.
	 */
	askOrganize(ask: { title: string; pages: PageInfo[]; parent: string }): Promise<{ style: OrganizeStyle; parent: string } | null>;
	/** 定时任务 (shell/dialogs/ask.ts scheduledTasks): a run's conversation shown by `open`; a new task's AI the panel's. */
	scheduledTasks(ask: AutomationsAsk): void;
	/** 导入其他 AI 的对话 (shell/dialogs/ask.ts importChats): `done` given the conversations imported, why the others were not. */
	importChats(done: (ids: string[], failed: string[]) => void): void;
	/** 设置 › AI; that AI chosen in its list, at the card that sets it up (`data-settings-card`: pi, claude, codex, deepseek, opencode), pointed at. */
	openModels(card?: string, begin?: boolean): void;
	/** 设置 › 自动帮你做 › 便宜的模型 (what makes 要点), pointed at. */
	openCheapModel?(): void;
	/** 设置 › AI › 记忆 (shell/dialogs/ask.ts openMemory): the AIs' memory, at the file `path` and its entry `line`. */
	openMemory(path?: string, line?: string): void;
	/** A menu under `anchor` (common/context-menu.ts). */
	showMenu(items: readonly MenuItem[], anchor: HTMLElement): void;
	/** Asked yes or no (window.confirm: a dialog of the system's in the Mac app). */
	confirm(message: string): boolean;
	storage: ChoiceStorage;
	/** `run` before the next frame is drawn (requestAnimationFrame). */
	nextFrame(run: () => void): void;
	/** `run` every `ms` until the function returned is called (setInterval). */
	every(run: () => void, ms: number): () => void;
};

export type ArticleRef = { slug: string; title: string };
export type NoteSelection = { start: number; end: number; text: string; words?: string };
export type NoteAttachment = { article: ArticleRef; selection?: NoteSelection };
export type CurrentEditorContext = { article: ArticleRef | null; selection: string; selectionLines: { start: number; end: number } | null };
/** An article as the panel shows one it names: its link, and what its card says of it as the pointer rests on it. */
export type PageInfo = ArticleRef & Pick<ArticleSummary, 'icon' | 'parent' | 'description' | 'pubDate' | 'tags' | 'draft' | 'kind' | 'modified'>;

/** What the panel shows (AiPanel.tsx draws it). */
export type PanelState = {
	/** `billing`: how it is paid for (同时问's 免费 / 按量 / 账号; none said: not shown). */
	agents: Array<{ id: string; name: string; kind?: 'claude' | 'pi' | 'codex' | 'opencode' | 'other'; billing?: Billing | null }>;
	/** The AI chosen for what is begun next. */
	agent: string;
	/** OS shell sandbox preference for the next Pi conversation. */
	shellSandbox: boolean;
	conversation: Conversation | null;
	items: ConversationItem[];
	/**
	 * The conversation being opened (one of before, its id known), until what was said in it is here (its `all`): not
	 * a conversation nothing was said in, so no welcome meanwhile (Transcript.tsx).
	 */
	opening: string | null;
	jumpToItem: string | null;
	/** A conversation being begun (said by `status` meanwhile). */
	starting: boolean;
	/** `retry`: what 重试 does after it (said again what failed, the last thing said, the AI started again). */
	/** `plain`: not the AI's (the server away, a conversation not found): no 「设置 › AI」 offered for it. */
	status: { text: string; error: boolean; retry?: 'send' | 'last' | 'start'; plain?: boolean };
	/** Whole in the middle (AI 问答). */
	full: boolean;
	/** Floating over the RetainNote (显示方式 › 悬浮). */
	floating: boolean;
	/** The note explicitly attached to this draft, with a snapshot of selected text if given. */
	note: NoteAttachment | null;
	referenceSlugs: string[];
	/** The live editor context shown in the composer; it is not sent until attached. */
	currentContext: CurrentEditorContext;
	/** What is typed. */
	draft: string;
	/** Asked to take the keys (focus): counted, so each ask is one. */
	focusAsked: number;
	/** The models starred in the model menu, first in it. */
	favorites: ModelChoice[];
	/** Gone on with by another service or AI (switchTo), until it can be spoken to. */
	switching: boolean;
	/** Pictures given with what is said next (pasted, dropped), shown small by `url`. */
	pictures: Picture[];
	/** Files given with what is said next (pasted, dropped): kept in the conversation's folder, their paths told the AI. */
	files: Attachment[];
	/** What was quoted of the conversation (Markdown, formulas as written), said before what is said next. */
	quotes: string[];
	/** What was pasted at length (a log, an output), a chip each: said after what is said next. */
	pastes: string[];
	/** Other conversations named with @ (or dragged in from the list), a chip each: each given as a file of what was said in it. */
	chats: ChatRef[];
	/** Said while it worked, to one that cannot take words then: each said in turn once it is done. */
	queued: Said[];
	/**
	 * The author stopped it (■, Esc) with something queued: the queue waits for them (已停下：排队的话还没发, with 发出 and
	 * 全部删掉), not said by itself once a turn is over, until it is sent or emptied.
	 */
	queueHeld: boolean;
	rewinding?: { target: RewindTarget; original: string; turns: number; sending?: boolean } | null;
	/** The author pressed Enter in the input while a card waited above it (leave, a question): counted, each a flash of it. */
	nudged: number;
	/**
	 * The model picker asked open (⌘/, 换个模型重试): what the model chosen is for, counted so each ask is one (0: not
	 * asked yet).
	 */
	/** The model picker asked open (its `at` counted): for what; `item`, the answer to be looked at (opinion). */
	picking: { purpose: 'switch' | 'retry' | 'opinion'; at: number; item?: string };
	/** 问问 asked beside the conversation shown, kept with it (each under the answer it was asked of). */
	asides: AsideRecord[];
	/** The 问问 card open (Aside.tsx): a new one, or one kept, opened again. */
	aside: AsideAsk | null;
	/** The 子 AI of the conversation shown (tasks delegated from it, by its AI or the author), as they are now. */
	delegations: Delegation[];
	/** 并排比较 open (TeamCompare.tsx): of the 子 AI of the turn begun by this (what the author said); null: shut. */
	comparing: string | null;
	/** 同时问几个 AI (AskAlso.tsx): the other AIs what is said next goes to too (1 to 3; none: only the conversation's own). */
	alsoAsk: AlsoPick[];
	/** The AIs asked too last time (上次：pi + Codex), kept on this computer. */
	alsoLast: AlsoPick[];
	/** The models each AI was last seen to have (its latest conversation's model option): 同时问's model of each. */
	agentModels: Record<string, Array<{ value: string; name: string }>>;
	/** What each 子 AI is doing, by its task's id (its latest step, the files it changed: TeamCard.tsx). */
	delegationSteps: Record<string, DelegationStep>;
	/** The 子 AI being tried again (重试中: asked, the new task not back yet). */
	retrying: string[];
};

/** How an AI is paid for: free, by use (an API key), an account (a subscription, its own login). */
export type Billing = 'free' | 'metered' | 'account';
/** What a 子 AI is doing (delegation-steps.mjs): its latest step, how many it took, what it changed. */
export type DelegationStep = Omit<DelegationStepEvent, 'type' | 'id'>;

export type Picture = { id: string; blob: Blob; url: string };
export type Attachment = { id: string; file: File };
/**
 * Something to say: the words, the articles named with @, the pictures and files (`kept`, `keptFiles`: sent before),
 * what was quoted and pasted. The attached note travels with the message, including while it is queued.
 */
/** Another conversation named with @ in what is said. */
export type ChatRef = { id: string; title: string };
export type Said = {
	id: string; text: string; mentions: ArticleRef[]; pictures: Picture[]; files: Attachment[]; quotes: string[]; pastes: string[];
	chats?: ChatRef[]; kept?: string[]; keptFiles?: string[]; alone?: boolean; note?: NoteAttachment; open?: string; also?: AlsoPick[];
	rewind?: RewindTarget;
	/** Browser outbox only. A claim without a receipt must never be replayed automatically. */
	order?: number;
	claim?: { id: string; action: 'steer' | 'prompt' };
};
/** Another AI asked too (同时问几个 AI): which, its name; the model chosen for it (none: its own). */
export type AlsoPick = { agent: string; name: string; model?: string; modelName?: string; starred?: true; role?: string };

/**
 * A model as the model menu offers it: of which AI, run for which service (Claude Code's or pi's; null: the one the
 * conversation has), its value in the conversation's model option, its name.
 */
export type ModelChoice = { agent: string; provider: string | null; value: string; name: string };
/** The services the model menu lists for an AI: their models, whether they can be used (a key saved). */
export type MenuService = { id: string; name: string; usable: boolean; models: Array<{ value: string; name: string }>; logo?: string; own?: boolean };
