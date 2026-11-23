import { createContext, useContext, useMemo } from 'react';

import { t } from '@blog/i18n/index.mjs';
import type { Conversation } from '@blog/agent-protocol/conversation.ts';
import type { ChatFolder, ChatLibraryShown, PlaceChange } from '../api/library.ts';
import { createStore, useStore } from './store.ts';

/** What the card in the middle shows: the article, 今天, the drive, the table of all articles, AI 问答, or the 小程序. */
export type View = 'editor' | 'today' | 'drive' | 'table' | 'chat' | 'apps';

/** A tab of the right column: the Studio's (`ai`, `files`…) or a plugin's. */
/** A tab of the right column; `icon`, a plugin's (an SVG or a character): the Studio's own are drawn by key. */
export type SideTab = { key: string; label: string; id: string; controls: string; icon?: string };

/**
 * What the shell (the parts React draws: the left column, the bar above the editor, the right column's tabs) shows.
 * The rest of the Studio sets it (`shell.set`); the shell is drawn again from it.
 */
export type ShellState = {
	view: View;
	/** The left column folded away (⌘\, or a narrow window: shell/sidebar-fold.ts); slid out over the card meanwhile. */
	sidebarCollapsed: boolean;
	sidebarPeek: boolean;
	/** 专注模式 (⌥⌘F): the card alone, the chrome around it gone. */
	focus: boolean;
	/** How many words the open article has (汉字 and Latin words; null: not counted, none open). */
	words: number | null;
	/** The open article's title, in the bar; its icon (an emoji; empty for none). */
	title: string;
	icon: string;
	/** What the status line says, and in which tone (top-bar.ts `saveStateText`). */
	status: { text: string; tone: string };
	/** When the open article last changed; null for none. */
	edited: number | null;
	/** The open article on the blog. */
	articleHref: string;
	/** The pages the open one is under, the nearest last: links in the bar, each with a menu of the pages under it. */
	path: Array<{ slug: string; title: string; icon?: string }>;
	/** 常用: the pages starred, shown at the top of the left column; whether the open one is. */
	favorites: Array<{ slug: string; title: string; icon?: string }>;
	favorite: boolean;
	/** How many articles there are (全部文章). */
	count: number;
	/** Whether there is a page to go back to, or forward to. */
	nav: { back: boolean; forward: boolean };
	panelOpen: boolean;
	/** The right column's tabs not lent elsewhere, in order, and the one shown. */
	tabs: SideTab[];
	tab: string;
	/** The conversations of AI 问答, the latest first (null: not read yet), and the one shown. */
	chats: Conversation[] | null;
	chat: string | null;
	/** 对话的整理: the conversations' folders and where each is (null: not read yet). */
	chatLibrary: ChatLibraryShown | null;
	/** 按意思搜 indexing in the background: how many sources of how many; null when it is not. */
	indexing: { done: number; total: number } | null;
};

/** A page of the left column as its card on hover says it (TreePeek.tsx): the pages above it, outermost first. */
export type PagePeekInfo = { slug: string; title: string; icon?: string; above: string[]; description?: string; modified?: number; children: number; draft?: boolean };

/** What the shell's buttons do: the rest of the Studio's (main.ts). */
export type ShellActions = {
	search(): void;
	/** ⌘\: the left column folded away, or back. */
	toggleSidebar(): void;
	/** 专注模式 left (its button in the bar). */
	leaveFocus(): void;
	/** The words counted: the 字数 tab, where the plugin is. */
	showWords(): void;
	/** A page of the tree, for its card on hover; null when there is none by this name. */
	pagePeek(slug: string): PagePeekInfo | null;
	showView(view: View): void;
	newPage(): void;
	/** 导入 Markdown: files (.md, .zip) or a folder, chosen in the system's dialog. */
	importMarkdown(kind: 'files' | 'folder'): void;
	/** 从 Notion 导入: a page or database shared with the Studio's Notion integration, chosen. */
	importNotion(): void;
	/** 剪藏网页: an address asked for, its article made a page. */
	clipWeb(): void;
	newChat(): void;
	openChat(id: string): void;
	/** 搜索对话: the conversations found by their words, the one chosen shown. */
	searchChats(): void;
	/** A conversation named anew (double-click, its menu), deleted (asked first). */
	renameChat(chat: Conversation): void;
	deleteChat(chat: Conversation): void;
	/** A new conversation, put in `folder`. */
	newChatIn(folder: string): void;
	/**
	 * 对话的整理 (shell/chat-list.ts): a folder made (resolves with it; null when refused, said), changed, taken out (asked
	 * first; what is in it goes up); conversations placed; what the AI did to one's place undone. Each read anew after.
	 */
	addChatFolder(name: string, parent: string | null): Promise<ChatFolder | null>;
	changeChatFolder(id: string, change: { name?: string; parent?: string | null; pinned?: boolean; archived?: boolean }): Promise<void>;
	removeChatFolder(folder: ChatFolder): Promise<void>;
	placeChats(ids: string[], change: PlaceChange): Promise<void>;
	undoChatPlace(id: string): Promise<void>;
	openTrash(): void;
	/** 设置: 语言, AI (模型和账号, 识别图片, 高级), 插件…. */
	openSettings(): void;
	pageMenu(anchor: HTMLElement): void;
	/** The page open before (or after) this one, as a browser's ‹ and ›. */
	back(): void;
	/** A page of the path in the bar opened; the pages under one, for the menu after it. */
	openPage(slug: string): void;
	pagesUnder(slug: string): Array<{ slug: string; title: string }>;
	/** ☆: the page (the open one, unless named) starred in 常用, or no longer. */
	toggleFavorite(slug?: string): void;
	forward(): void;
	chooseTab(key: string): void;
	togglePanel(): void;
	closePanel(): void;
};

/** The shell before the page's script changes it, as the server draws it. */
function initialState(): ShellState {
	return {
		view: 'editor',
		sidebarCollapsed: false,
		sidebarPeek: false,
		focus: false,
		words: null,
		title: t('选择一个页面'),
		status: { text: t('正在连接…'), tone: '' },
		edited: null,
		articleHref: '/blog',
		nav: { back: false, forward: false },
		path: [],
		favorites: [],
		favorite: false,
		count: 0,
		icon: '',
		panelOpen: true,
		tabs: [
			{ key: 'ai', label: 'AI' },
			{ key: 'files', label: t('文件') },
			{ key: 'terminal', label: t('终端') },
			{ key: 'drive', label: t('资料库') },
		].map((tab) => ({ ...tab, id: `side-tab-${tab.key}`, controls: `side-${tab.key}` })),
		tab: 'files',
		chats: null,
		chat: null,
		chatLibrary: null,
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
	toggleSidebar: nothing,
	leaveFocus: nothing,
	showWords: nothing,
	pagePeek: () => null,
	showView: nothing,
	newPage: nothing,
	importMarkdown: nothing,
	importNotion: nothing,
	clipWeb: nothing,
	newChat: nothing,
	openChat: nothing,
	searchChats: nothing,
	renameChat: nothing,
	deleteChat: nothing,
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
	openPage: nothing,
	toggleFavorite: nothing,
	pagesUnder: () => [],
	forward: nothing,
	chooseTab: nothing,
	togglePanel: nothing,
	closePanel: nothing,
});

export const useActions = (): ShellActions => useContext(ActionsContext);
