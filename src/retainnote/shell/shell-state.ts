import { createContext, useContext, useMemo } from 'react';

import { t } from '@blog/i18n/index.mjs';
import type { Conversation } from '@blog/agent-protocol/conversation.ts';
import type { ChatFolder, ChatLibraryShown, PlaceChange } from '../api/library.ts';
import { createStore, useStore } from '../common/store.ts';
import type { PageActions } from '../pages/page-menu.ts';
import type { VisitPlace } from '../pages/visits.ts';

/** What the middle shows: the article, the drive, the table of all articles, AI 问答, or the 小程序. */
export type View = 'editor' | 'drive' | 'table' | 'chat' | 'apps';

/** A tab of the right column: the RetainNote's (`ai`, `files`…) or a plugin's. */
/** A tab of the right column; `icon`, a plugin's (an SVG or a character): the RetainNote's own are drawn by key. */
export type SideTab = { key: string; label: string; id: string; controls: string; icon?: string };

/**
 * What the shell (the parts React draws: the left column, the bar above the editor, the right column's tabs) shows.
 * The rest of the RetainNote sets it (`shell.set`); the shell is drawn again from it.
 */
/** Another page with the RetainNote open (server/devices-here.mjs): its device (null: this machine's other window), what it looks at, whether it is in front. */
export type PageElsewhere = { client: string; device: string | null; /** Who it is, as this page says it (wiring/devices-here.ts). */ label?: string; view: { kind: 'article'; slug: string; title: string } | { kind: 'chat'; id: string; title: string } | { kind: 'other'; title: string }; active: boolean; seen: number };

/** A page ‹ or › can go to (pages/visits.ts), named as it is now: its title and icon follow renames. */
export type VisitShown = VisitPlace & { title: string; icon?: string };

export type ShellState = {
	view: View;
	sidebarCollapsed: boolean;
	/** The open article's title, in the bar; its icon (an emoji; empty for none). */
	title: string;
	icon: string;
	/** What the status line says, and in which tone (top-bar.ts `saveStateText`). */
	status: { text: string; tone: string };
	/** When the open article last changed; null for none. */
	edited: number | null;
	/** The open article on the blog. */
	articleHref: string;
	/** The pages the open one is under, the nearest last: links in the pane's sticky breadcrumb row, each with a menu of the pages under it. */
	path: Array<{ slug: string; title: string; icon?: string }>;
	/** 常用: the pages starred, shown at the top of the left column; whether the open one is. */
	favorites: Array<{ slug: string; title: string; icon?: string }>;
	favorite: boolean;
	/** The page open now (its folder name; empty for none): its tile among 常用 is the one on. */
	slug: string;
	/** How many articles there are (全部文章). */
	count: number;
	/** Whether there is a page to go back to, or forward to. */
	nav: { back: boolean; forward: boolean };
	pageIndex: ReadonlyMap<string, { title: string; icon?: string; type?: string; untitled?: boolean }>;
	/** The pages ‹ and › can go to, nearest first, and the one open (wiring/pages.ts): their lists, held down, and 全部历史. */
	visits: { back: VisitShown[]; forward: VisitShown[]; now: VisitShown | null };
	panelOpen: boolean;
	/** The tools beside a conversation shown (AI 问答: wiring/note-beside-chat.ts). */
	toolsOpen: boolean;
	/** The right column's tabs not lent elsewhere, in order, and the one shown. */
	tabs: SideTab[];
	tab: string;
	/** The conversations of AI 问答, the latest first (null: not read yet), and the one shown. */
	chats: Conversation[] | null;
	/** The other pages that have the RetainNote open (another device's, another window here), what each looks at (wiring/devices-here.ts). */
	elsewhere: PageElsewhere[];
	chat: string | null;
	/** Visible conversation beside the main one. The main selection and address follow `chat` only. */
	chatSplit: string | null;
	/** 对话的整理: the conversations' folders and where each is (null: not read yet). */
	chatLibrary: ChatLibraryShown | null;
	/** What was just done to a conversation that can be undone (deleted, archived), said at the foot of the list a while. */
	chatUndo: { key: string; text: string; undo(): void } | null;
	/**
	 * 对话管理 (shell/ChatManager.tsx) shown in AI 问答 in place of the conversation, at `place` (chat-shelf.ts placeKey);
	 * null when it is not. `query`, `select`: what it is asked to find, or to choose, as it is opened (`asked` tells one
	 * asking from another).
	 */
	chatManage: { place: string; query?: string; select?: string; asked: number } | null;
	/** 按意思搜 indexing in the background: how many sources of how many; null when it is not. */
	indexing: { done: number; total: number } | null;
};

/** What the shell's buttons do: the rest of the RetainNote's (main.ts). */
export type ShellActions = {
	search(): void;
	showView(view: View): void;
	newPage(): void;
	/** 从模板新建: a template chosen (shell/dialogs/TemplatePicker.tsx), a page made from it. */
	newFromTemplate(): void;
	/** 导入 Markdown: files (.md, .zip) or a folder, chosen in the system's dialog. */
	importMarkdown(kind: 'files' | 'folder'): void;
	/** 从 Notion 导入: a page or database shared with the RetainNote's Notion integration, chosen. */
	importNotion(): void;
	/** 剪藏网页: an address asked for, its article made a page. */
	clipWeb(): void;
	newChat(): void;
	openAutomations(): void;
	openChat(id: string): void;
	/** The conversation `id` read ahead (the pointer rests on it in the list), to be shown at once when it is opened. */
	prefetchChat(id: string): void;
	/** 搜索对话: the conversations found by their words (`query` to begin with), the one chosen shown. */
	searchChats(query?: string): void;
	/** A conversation named anew (typed in place in the list: double-click, F2, its menu), deleted (asked first). */
	renameChat(chat: Conversation, title: string): void;
	deleteChat(chat: Conversation): void;
	/** Several deleted at once (undone together). */
	deleteChats(chats: Conversation[]): void;
	/**
	 * 对话管理 opened (in AI 问答), at a place (none: where it was last), finding words or a conversation (or folder:
	 * its row's key) chosen; null: closed, the conversation shown again.
	 */
	manageChats(to: { place?: string; query?: string; select?: string } | null): void;
	/** A new conversation, put in `folder`. */
	newChatIn(folder: string): void;
	/**
	 * 对话的整理 (shell/chat-list.ts): a folder made (resolves with it; null when refused, said), changed, taken out (asked
	 * first; what is in it goes up); conversations placed; what the AI did to one's place undone. Each read anew after.
	 */
	addChatFolder(name: string, parent: string | null): Promise<ChatFolder | null>;
	changeChatFolder(id: string, change: { name?: string; parent?: string | null; pinned?: boolean; archived?: boolean }): Promise<void>;
	removeChatFolder(folder: ChatFolder | ChatFolder[]): Promise<void>;
	placeChats(ids: string[], change: PlaceChange): Promise<void>;
	undoChatPlace(id: string): Promise<void>;
	openTrash(): void;
	/** 设置: 语言, AI (设置 › AI, 识别图片, …), 插件…. */
	openSettings(): void;
	pageMenu(anchor: HTMLElement): void;
	/** The page open before (or after) this one, as a browser's ‹ and ›. */
	back(): void;
	/** A page of the path in the bar opened; the pages under one, for the menu after it. */
	openPage(slug: string, newTab?: boolean): Promise<boolean>;
	/** The strip's ＋: ⌘K, the page chosen in a tab of its own. */
	searchForTab(): void;
	pagesUnder(slug: string): Array<{ slug: string; title: string; icon?: string }>;
	/** What can be done to a page, for its menu wherever it is shown (pages/page-menu.ts); null: no such page. */
	pageActions(slug: string, rename?: () => void): PageActions | null;
	/** A page's title, typed where it is listed, as if typed in its header. */
	renamePage(slug: string, title: string): void;
	/** ☆: the page (the open one, unless named) starred in 常用, or no longer. */
	toggleFavorite(slug?: string): void;
	/** 常用's tile dragged: this page now before that one (at the end for none). */
	moveFavorite(slug: string, before: string | null): void;
	forward(): void;
	/** A page of ‹'s or ›'s list (held down, 全部历史) gone to in one step. */
	goToPlace(place: VisitPlace): void;
	/** 全部历史…: every page ‹ and › can go to, to find one among them. */
	showVisits(): void;
	sharePage(): void;
	chooseTab(key: string): void;
	togglePanel(): void;
	closePanel(): void;
};

/** The shell before the page's script changes it, as the server draws it. */
function initialState(): ShellState {
	return {
		view: 'editor',
		sidebarCollapsed: false,
		title: t('选择一个页面'),
		status: { text: t('正在连接…'), tone: '' },
		edited: null,
		articleHref: '/blog',
		nav: { back: false, forward: false },
		pageIndex: new Map(),
		visits: { back: [], forward: [], now: null },
		path: [],
		favorites: [],
		favorite: false,
		slug: '',
		count: 0,
		icon: '',
		panelOpen: true,
		toolsOpen: false,
		tabs: [
			{ key: 'ai', label: 'AI' },
			{ key: 'files', label: t('文件') },
			{ key: 'terminal', label: t('终端') },
			{ key: 'drive', label: t('资料库') },
		].map((tab) => ({ ...tab, id: `side-tab-${tab.key}`, controls: `side-${tab.key}` })),
		tab: 'files',
		chats: null,
		elsewhere: [],
		chat: null,
		chatSplit: null,
		chatLibrary: null,
		chatUndo: null,
		chatManage: null,
		indexing: null,
	};
}

/** The shell's state: read, changed (what is given, the rest as it was), and followed. */
export const shell = createStore(initialState());

/** The shell's state, drawn again when it changes. */
export function useShell(): ShellState {
	return useStore(shell, useMemo(initialState, []));
}

const nothing = () => {};
/** Drawn by the server (page/render.tsx), the buttons do nothing until the page's script draws the shell itself. */
export const ActionsContext = createContext<ShellActions>({
	search: nothing,
	showView: nothing,
	newPage: nothing,
	newFromTemplate: nothing,
	importMarkdown: nothing,
	importNotion: nothing,
	clipWeb: nothing,
	newChat: nothing,
	openAutomations: nothing,
	openChat: nothing,
	prefetchChat: nothing,
	searchChats: nothing,
	renameChat: nothing,
	deleteChat: nothing,
	deleteChats: nothing,
	manageChats: nothing,
	newChatIn: nothing,
	addChatFolder: async () => null,
	changeChatFolder: async () => {},
	removeChatFolder: async () => {},
	placeChats: async () => {},
	undoChatPlace: async () => {},
	openTrash: nothing,
	openSettings: nothing,
	pageMenu: nothing,
	back: nothing,
	openPage: async () => false,
	searchForTab() {},
	toggleFavorite: nothing,
	moveFavorite: nothing,
	pagesUnder: () => [],
	pageActions: () => null,
	renamePage: nothing,
	forward: nothing,
	goToPlace: nothing,
	showVisits: nothing,
	sharePage: nothing,
	chooseTab: nothing,
	togglePanel: nothing,
	closePanel: nothing,
});

export const useActions = (): ShellActions => useContext(ActionsContext);
