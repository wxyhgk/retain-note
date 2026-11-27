import type { AsideRecord, Conversation, ConversationItem } from '@blog/agent-protocol/conversation.ts';
import type { AsideAsk } from './Aside.tsx';
import type { MenuItem } from '../../common/context-menu.ts';
import type { ArticleSummary } from '../../types.ts';
import type { AutomationsAsk } from '../../shell/dialogs/AutomationsDialog.tsx';
import type { OrganizeStyle } from './conversation-words.ts';

/**
 * The AI panel's types (panel-state.ts makes the state, AiPanel.tsx shows it): what it needs of the RetainNote around it
 * (AiPanelHost, PanelServices), its state, what the author says and gives with it, a model as the menu offers it.
 */

/** What the AI panel needs of the RetainNote around it. */
export type AiPanelHost = {
	/** The article open, if one is. */
	article(): { slug: string; title: string } | null;
	/** The articles, to name one with @, and to show one the conversation names. */
	articles(): PageInfo[];
	/** Opens one of the articles (from AI 问答, back in the editor). */
	openArticle(slug: string): void;
	/** A new page with `title` and `body` made and opened (a plan, 存成页面); none where pages cannot be made (a window of its own). */
	newPage?(title: string, body: string): Promise<void>;
	/** Opens one at lines `from`–`to` of its file (an AI's citation of them, `[slug#L12-L18]`), shown and marked. */
	openLines?(slug: string, from: number, to: number): void;
	/** Whether something is selected in the article open. */
	hasSelection(): boolean;
	/** The lines of the article selected (the article saved first, so they are the file's), and the words selected of them; null when none. */
	selection(): Promise<{ start: number; end: number; text: string; words?: string } | null>;
	/** `action`: a button in it (打开). */
	toast(message: string, action?: { label: string; run(): void }): void;
	/** Runs a command in the 终端 tab (an account's login). */
	runInTerminal(command: string): void;
	/** Puts Markdown in the article open, where its caret is, as blocks; false when no article is open. */
	insert(markdown: string): boolean;
	/** ⤢: the panel whole, in the middle (AI 问答); ⤡: back in the side. */
	openWhole?(): void;
	closeWhole?(): void;
	/** 显示方式 (侧栏, 悬浮, 全屏) under `anchor`: whether it is whole now, and how to make it so. */
	layout?(anchor: HTMLElement, now: { full: boolean; whole(): void }): void;
	/** Another conversation shown (chosen, begun): the one AI 问答 lists as shown. */
	followed?(id: string): void;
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
	/** null: let go. */
	set(key: string, value: string | null): void;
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
	/** ⚙: 设置 › AI › 模型和账号. */
	openModels(): void;
	/** 设置 › AI › 记忆 (shell/dialogs/ask.ts openMemory): the AIs' memory, at the file `path` and its entry `line`. */
	openMemory(path?: string, line?: string): void;
	/** A menu under `anchor` (common/context-menu.ts). */
	showMenu(items: readonly MenuItem[], anchor: HTMLElement): void;
	/** Asked yes or no (window.confirm: a dialog of the system's in the Mac app). */
	confirm(message: string): boolean;
	storage: ChoiceStorage;
	/** Told each time the selection in the page changes (the document's selectionchange). */
	onSelectionChange(listener: () => void): void;
	/** `run` before the next frame is drawn (requestAnimationFrame). */
	nextFrame(run: () => void): void;
	/** `run` every `ms` until the function returned is called (setInterval). */
	every(run: () => void, ms: number): () => void;
};

export type ArticleRef = { slug: string; title: string };
/** An article as the panel shows one it names: its link, and what its card says of it as the pointer rests on it. */
export type PageInfo = ArticleRef & Pick<ArticleSummary, 'icon' | 'parent' | 'description' | 'pubDate' | 'tags' | 'draft' | 'kind' | 'modified'>;

/** What the panel shows (AiPanel.tsx draws it). */
export type PanelState = {
	agents: Array<{ id: string; name: string; kind?: 'claude' | 'pi' | 'other' }>;
	/** The AI chosen for what is begun next. */
	agent: string;
	conversation: Conversation | null;
	items: ConversationItem[];
	jumpToItem: string | null;
	/** A conversation being begun (said by `status` meanwhile). */
	starting: boolean;
	/** `retry`: what 重试 does after it (said again what failed, the last thing said, the AI started again). */
	status: { text: string; error: boolean; retry?: 'send' | 'last' | 'start' };
	/** Whole in the middle (AI 问答). */
	full: boolean;
	/** Floating over the RetainNote (显示方式 › 悬浮). */
	floating: boolean;
	/** What is told with what is said: the article open (unless left out), whether something is selected in it (and not left out); the articles named with @ are links in what is written. */
	article: ArticleRef | null;
	leftOut: string | null;
	selected: boolean;
	selectionLeftOut: boolean;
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
	 * The model picker asked open (⌘/, 换个模型重试): what the model chosen is for, counted so each ask is one (0: not
	 * asked yet).
	 */
	/** The model picker asked open (its `at` counted): for what; `item`, the answer to be looked at (opinion). */
	picking: { purpose: 'switch' | 'retry' | 'opinion'; at: number; item?: string };
	/** 问问 asked beside the conversation shown, kept with it (each under the answer it was asked of). */
	asides: AsideRecord[];
	/** The 问问 card open (Aside.tsx): a new one, or one kept, opened again. */
	aside: AsideAsk | null;
};

export type Picture = { id: string; blob: Blob; url: string };
export type Attachment = { id: string; file: File };
/**
 * Something to say: the words, the articles named with @, the pictures and files (`kept`, `keptFiles`: sent before),
 * what was quoted and pasted; `alone`, told without where the author is (the article open, what is selected in it):
 * 整理成笔记's ask, which says where the note goes itself; `selecting`, queued while something was selected in the
 * article (said with it, so never as words in between).
 */
/** Another conversation named with @ in what is said. */
export type ChatRef = { id: string; title: string };
export type Said = { id: string; text: string; mentions: ArticleRef[]; pictures: Picture[]; files: Attachment[]; quotes: string[]; pastes: string[]; chats?: ChatRef[]; kept?: string[]; keptFiles?: string[]; alone?: boolean; selecting?: boolean };

/**
 * A model as the model menu offers it: of which AI, run for which service (Claude Code's or pi's; null: the one the
 * conversation has), its value in the conversation's model option, its name.
 */
export type ModelChoice = { agent: string; provider: string | null; value: string; name: string };
/** The services the model menu lists for an AI: their models, whether they can be used (a key saved). */
export type MenuService = { id: string; name: string; usable: boolean; models: Array<{ value: string; name: string }> };
