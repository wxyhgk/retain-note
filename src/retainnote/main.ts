// The RetainNote page: its parts, and how they talk to each other. Each part
// keeps to its own corner of the page; the open article lives in the session.
// What each feature does with the parts is in wiring/: the pages, the AI in the
// editor, AI 问答, the drive, the library, the plugins, the page's keys, the
// article's files, templates, the windows of their own, ⌘K's commands, changes
// on disk. A new feature goes there, given the parts here.
import './locale';
import { followTheme } from './common/theme';
import { followAppearance } from './common/appearance';
import { followPrefs } from './common/shared-prefs';
import { followDrafts } from './common/chat-drafts';
import { followTextSize } from './common/text-size';
import { trackKeyboardInset } from './common/keyboard-inset';
import { createHeadingFolds } from './pages/heading-folds';
import { showHeadingNumbers } from '@blog/editor-kit/blocks/heading-numbers.ts';
import {
	articleFileUrl,
	checkArticle,
	getArticle,
	gitStatus,
	listArticleFiles,
	saveArticle,
	THIS_PAGE,
	saveMoleculeView,
	RetainNoteApiError,
	uploadArticleFile,
	saveWebPicture,
	keepVersion,
	databaseConfig,
	addDatabaseOption,
	tellStarted,
	articleGlance,
} from './api/client';
import { bindTitleFocus } from './editor/block-menu';
import { usePictureSizes } from './editor/figure-block';
import { createRetainNoteEditor, type RetainNoteEditor } from './editor/retainnote-editor';
import { createPeekEditor } from './wiring/peek-editor';
import { followDevicesHere } from './wiring/devices-here';
import { wireDatabases } from './wiring/databases';
import { editorHosts } from './wiring/editor-host';
import { WIDGET_ASK, WIDGET_START, type WidgetAsk, type WidgetStart } from '@blog/kernel/widget-events.ts';
import { useMacros } from '@blog/math/render.ts';
import { macrosFor } from '@blog/math/macros.mjs';
import { ArticleSession, type SaveState } from './state/article-session';
import type { ArticlePayload, ArticleSummary } from './types';
import { createArticleActions } from './pages/article-actions';
import { favoriteSlugs } from './pages/favorites';
import { createArticleList } from './pages/article-list';
import { t } from '@blog/i18n/index.mjs';
import { firstSheetRows } from '@blog/office/render.ts';
import { openOfficeFile } from '@blog/office/viewer.ts';
import { createFilePanel } from './files/file-panel';
import { isImage } from './files/article-files';
import { pluginCommands, preloadPlugins, setRetainNotePluginEnabled, retainnotePluginInfo, retainnotePlugins } from './plugins';
import { modsListed, refreshMods, statusOf as modStatus, watchModsHere } from './mods';
import { safeModeNow, showSafeModeBar, startFinished } from './safe-mode';
import { createOutline } from './pages/outline';
import { keepFormulasFitted } from '@blog/math/browser/fit-formulas.ts';
import { createPageSnapshot } from './pages/page-snapshot';
import { anchorScroll } from './pages/scroll-anchor';
import { watchOverflow } from './pages/overflow-watch';
import { createBacklinks } from './pages/backlinks';
import { createArticleTable } from './pages/article-table';
import { createPageHeader } from './pages/page-header';
import { createReviewBar } from './pages/review-bar';
import { createMergeReview } from './pages/merge-review';
import { createSidePanel } from './panels/side-panel';
import { registerNativeBrowser } from './panels/native-browser';
import { createTerminalPane } from './panels/terminal';
import { createMiniApps } from './panels/mini-apps';
import { showToast } from './common/toast';
import { createTopBar } from './shell/top-bar';
import { inNewTab } from './shell/new-tab';
import { mountShell } from './shell/mount';
import { toggleSidebar } from './shell/sidebar-edge';
import { shell as shellState, type View } from './shell/shell-state';
import { openDialog } from './shell/dialogs/Dialogs';
import { confirmPublish, createQuickFind, openSettings, openVisits, toggleShortcuts, provideMemory, providePageOpener, providePlugins, searchChats } from './shell/dialogs/ask';
import { trackWrite } from './state/writes';
import type { RetainNote } from './wiring/retainnote';
import { createArticleFiles } from './wiring/article-files';
import { insertTemplate, newFromTemplate } from './wiring/templates';
import { connectWindows } from './wiring/windows';
import { followDisk } from './wiring/disk-changes';
import { showIndexingProgress } from './wiring/indexing-progress';
import { quickCommands } from './wiring/quick-commands';
import { createPages } from './wiring/pages';
import { createBlockMoves } from './wiring/move-blocks';
import { createEditorAi } from './wiring/editor-ai';
import { createAiChat } from './wiring/ai-chat';
import { watchMemoryDream } from './wiring/memory-notice';
import { watchPresence } from './wiring/presence';
import { watchInbox } from './common/inbox';
import { assistantShown, openAssistant, watchAssistant } from './common/assistant';
import { reviewing, watchToReview } from './common/to-review';
import { createDrive } from './wiring/drive';
import { createLibrary } from './wiring/library';
import { startPlugins } from './wiring/plugins';
import { bindPageKeys } from './wiring/keys';
import { saveForDesktop } from './wiring/desktop-saving';
import { desktopBridge } from './common/desktop-bridge';
import { createReading } from './wiring/reading';
import { createReadingPlace } from './pages/reading-place';
import { createFindBar } from './editor/find-in-article';
import { createSideArticle } from './wiring/side-article';
import { createLiveCollab } from './wiring/live-collab';

const shell = document.querySelector<HTMLElement>('.retainnote-shell')!;
const safe = safeModeNow();
if (!safe.safe) preloadPlugins();
// 设置 › 插件: how each is doing here, and turning one off or on at once.
providePlugins({ info: retainnotePluginInfo, setEnabled: setRetainNotePluginEnabled, mods: { list: modsListed, watch: watchModsHere, status: modStatus, refresh: refreshMods }, commands: () => pluginCommands()?.list() ?? [] });
// Page sharing decorates the open document. It never owns a second article view.
let sharing: { owner: typeof import('./sharing/owner'); finished: Promise<void> } | undefined;
let nativeBinding: ReturnType<typeof import('./sharing/native-binding').bindNative> | undefined;
let sharedPage: string | undefined;

async function leaveSharing() {
	const active = sharing;
	if (!active) return true;
	if (!(await active.owner.closeSharing())) return false;
	await active.finished;
	return true;
}

async function sharePage(automatic = false) {
	const slug = session.slug;
	if (!slug) return;
	if (sharing) {
		if (!automatic) sharing.owner.showSettings();
		return;
	}
	if (saveState === 'reviewing') {
		if (!automatic) showToast(t('请先完成当前改动审阅，再进入协作。'));
		return;
	}
	if (saveState === 'loading') return;
	if (editor.bookStart() !== null) {
		if (!automatic) showToast(t('分段加载的长文暂不支持共享编辑'));
		return;
	}
	try {
		const [owner, { bindNative }] = await Promise.all([import('./sharing/owner'), import('./sharing/native-binding')]);
		if (sharing || session.slug !== slug || shellState.get().view !== 'editor' || !(await session.flush())) return;
		if (sharing || session.slug !== slug || session.hasUnsavedEdits() || shellState.get().view !== 'editor') return;
		const previous = editor.shared();
		if (previous) liveCollab.leave();
		// Prevent a keystroke landing in the old autosaver between the checkpoint
		// and receipt of the first server snapshot. Never wait forever offline.
		const active = document.activeElement;
		const wasInert = editorPanel.inert;
		editorPanel.inert = true;
		let waiting = true;
		const unlock = () => {
			if (!waiting) return;
			waiting = false;
			window.clearTimeout(timeout);
			editorPanel.inert = wasInert;
			if (automatic && active instanceof HTMLElement && editorPanel.contains(active) && document.activeElement === document.body) active.focus({ preventScroll: true });
		};
		const timeout = window.setTimeout(() => {
			if (!waiting) return;
			void owner.closeSharing();
			showToast(t('共享连接超时，请重试'));
		}, 8000);
		const finished = owner.openSharing(slug, channel => {
			const binding = bindNative(channel, editor, session);
			nativeBinding = binding;
			unlock();
			return {
				flush: () => binding.flush(),
				destroy: () => {
					sharedPage = channel.state().links.length ? slug : undefined;
					binding.destroy();
					nativeBinding = undefined;
					session.invalidatePage(slug);
				},
			};
		}, automatic).finally(() => {
			unlock();
			sharing = undefined;
		});
		sharing = { owner, finished };
		await finished;
		if (previous && slug === session.slug && !session.hasUnsavedEdits()) await session.remount();
	} catch {
		showToast(t('无法打开共享页面，请检查本机服务'));
	}
}
// Render the shell before looking up controls in its sidebars or top bar.
mountShell(shell, {
	search: () => quickFind.open(),
	searchForTab: () => quickFind.open(true),
	showView: (view) => view === 'editor' ? showEditor() : showView(view),
	newPage: () => void pages.newPage(),
	newFromTemplate: () => newFromTemplate(pages),
	importMarkdown: (kind) => void pages.importMarkdown(kind),
	importNotion: () => pages.importNotion(),
	clipWeb: () => void pages.clipWeb(),
	newChat: () => chat.newChat(),
	openAutomations: () => void chat.aiPanel.openAutomations((id) => chat.openChat(id)),
	openChat: (id) => chat.openChat(id),
	prefetchChat: (id) => chat.prefetchChat(id),
	searchChats: (query) => searchChats((id) => chat.openChat(id), typeof query === 'string' ? query : undefined),
	renameChat: (entry, title) => chat.chatList.rename(entry, title),
	deleteChat: (entry) => chat.chatList.remove(entry),
	deleteChats: (entries) => chat.chatList.remove(entries),
	manageChats: (to) => chat.manageChats(to),
	newChatIn: (folder) => void chat.newChatIn(folder),
	addChatFolder: (name, parent) => chat.chatList.addFolder(name, parent),
	changeChatFolder: (id, change) => chat.chatList.changeFolder(id, change),
	removeChatFolder: (folder) => chat.chatList.removeFolder(folder),
	placeChats: (ids, change) => chat.chatList.place(ids, change),
	undoChatPlace: (id) => chat.chatList.undoAi(id),
	openTrash: () =>
		openDialog('trash', {
			host: {
				articleRestored: (slug) => void articleList.load().then(() => session.open(slug)),
				fileRestored(slug) {
					if (slug === session.slug) void filePanel.refresh();
				},
			},
		}),
	openSettings: () => openSettings(),
	pageMenu: (anchor) => pages.showPageMenu(anchor),
	back: () => pages.visited.step(-1),
	openPage: (slug, newTab) => (newTab ? openInNewTab(slug) : openInTab(slug)),
	pagesUnder: (slug) => articleList.childrenOf(slug),
	pageActions: (slug, rename) => pages.actionsOf(slug, rename),
	renamePage: (slug, title) => void pages.retitle(slug, title),
	toggleFavorite: (slug) => pages.starPage(slug ?? session.slug),
	moveFavorite: (slug, before) => pages.moveStar(slug, before),
	forward: () => pages.visited.step(1),
	goToPlace: (place) => pages.visited.goTo(place),
	showVisits: () => openVisits(),
	sharePage: () => sharePage(),
	chooseTab: (tab) => sidePanel.choose(tab),
	togglePanel: () => (shellState.get().view === 'chat' && !shellState.get().chatManage ? chat.toggleTools() : sidePanel.toggle()),
	closePanel: () => sidePanel.close(),
});
const editorScroll = shell.querySelector<HTMLElement>('.editor-scroll')!;
// Light or dark: as chosen (设置 › 外观), or as the system is, followed as it changes.
followTheme();
followTextSize();
// The on-screen keyboard of an iPad or a phone left out of the page's height (keyboard-inset.ts, page/touch.css).
trackKeyboardInset();
// iOS shows what a finger presses (:active, page/touch.css) only when the page listens to touches.
document.addEventListener('touchstart', () => undefined, { passive: true });
followAppearance();
// What follows the author from device to device: the starred models, the left column, the unsent words.
followPrefs();
followDrafts();
const readingPlace = createReadingPlace(editorScroll, () => madeEditor?.bookStart() ?? null);
// The headings folded in each article, folded again when it is opened (heading-folds.ts).
const headingFolds = createHeadingFolds(() => madeEditor?.view() ?? null);
/** 查找替换 in all the articles (ReplaceDialog), with these words to look for. */
let replaceRound = 0;
function findEverywhere(words = ''): void {
	openDialog('replace', {
		round: ++replaceRound,
		find: words,
		flush: () => session.flush(),
		changed: async (slugs) => (session.slug && slugs.includes(session.slug) ? session.reload() : undefined),
		open(slug) {
			showView('editor');
			void session.open(slug);
		},
	});
}
const editorPanel = shell.querySelector<HTMLElement>('.editor-panel')!;
// ⌘F in the article (find-in-article.ts), over the editor.
const findBar = createFindBar({ panel: editorPanel, scroller: editorScroll, view: () => editor.view(), findEverywhere });
// A book's: all its headings, one outside the window the editor holds gone to by opening the window there. (The
// editor is made further down: asked for once it is there.)
let madeEditor: RetainNoteEditor | null = null;
const outline = createOutline(editorScroll, shell.querySelector<HTMLElement>('#editor-outline')!, {
	headings: () => madeEditor?.bookHeadings() ?? null,
	start: () => madeEditor?.bookStart() ?? null,
	reveal: async (at) => madeEditor?.revealBook(at),
}, { view: () => madeEditor?.view() ?? null });
// 书签 in the margin (listed in the outline, ⌘K's 搜索书签), 专注模式, 打字机模式 (wiring/reading.ts).
const reading = createReading({
	panel: editorPanel,
	scroller: editorScroll,
	rail: shell.querySelector<HTMLElement>('#editor-outline')!,
	outline,
	showing: () => (shell.dataset.view ?? 'editor') === 'editor' || chat.noteBeside.showing(),
	title: (slug) => articleList.articles().find((entry) => entry.slug === slug)?.title ?? null,
	open(slug) {
		showView('editor');
		void session.open(slug);
	},
});
// Display formulas wider than the page: in lines, or smaller, not scrolled (fit-formulas.ts).
keepFormulasFitted(editorScroll);
anchorScroll(editorScroll);
watchOverflow(editorScroll);

/** The open article's title as typed (the plugins' `ctx.retainnote.article()`). */
let openTitle = '';
/** The parts, for the features (wiring/), each read when used: some features are made before the parts they reach. */
const retainnote: RetainNote = {
	shell,
	editorScroll,
	get session() {
		return session;
	},
	get editor() {
		return editor;
	},
	get articleList() {
		return articleList;
	},
	get articleActions() {
		return articleActions;
	},
	get properties() {
		return properties;
	},
	get topBar() {
		return topBar;
	},
	get sidePanel() {
		return sidePanel;
	},
	get terminal() {
		return terminal;
	},
	get filePanel() {
		return filePanel;
	},
	title: () => openTitle,
	showEditor,
	showView: (view, folder) => showView(view, folder),
};
// The open article's files: opened, shown, edited, their history (wiring/article-files.ts).
const articleFiles = createArticleFiles(retainnote, (text): void => chat.attachText(text));

const topBar = createTopBar(shell);
// The page as it is left, drawn at once on the next visit (page-snapshot.ts).
let saveState: SaveState['kind'] = 'loading';
/** Done once the editor first shows an article. */
let articleShown: () => void = () => {};
const shown = new Promise<void>((resolve) => {
	articleShown = resolve;
});
const snapshot = createPageSnapshot(shell, {
	slug: () => session.slug,
	settled: () => (shell.dataset.view ?? 'editor') === 'editor' && (saveState === 'loaded' || saveState === 'saved') && !session.hasUnsavedEdits(),
});
const articleActions = createArticleActions({
	openSlug: () => session.slug,
	leave: () => session.saveBeforeLeaving(),
	// The one open already is read again: what was done may have changed it on disk.
	open: (slug) => (slug === session.slug ? session.reload() : session.open(slug, { discard: true })),
	reload: () => articleList.load(),
	refreshGit: () => refreshGit(),
});
/** Opens a page in the tab open; whether it is shown. */
async function openInTab(slug: string, heading?: string): Promise<boolean> {
	showView('editor');
	await (heading ? pages.openHeading(slug, heading) : session.open(slug));
	return session.slug === slug;
}
/** 在新标签页打开: the page open stays in its own tab (shell/PageStrip.tsx). */
function openInNewTab(slug: string, heading?: string): Promise<boolean> {
	return inNewTab(slug, () => openInTab(slug, heading));
}
/** 移到… (the tree's menu, the page's own): asks where, then moves the pages there. */
async function movePagesTo(slugs: string[]): Promise<void> {
	const target = await quickFind.pickPlace(slugs);
	if (target !== null) await pages.movePages(slugs, target);
}
/** What a page's menu does, wherever it is asked for (pages/page-menu.ts). */
const pageMenuHost = {
	isFavorite: (slug: string) => favoriteSlugs().includes(slug),
	toggleFavorite: (slug: string) => pages.starPage(slug),
	copyLink: (article: ArticleSummary) => void pages.copyLink(article),
	duplicate: (article: ArticleSummary) => void articleActions.duplicate(article),
	remove: (article: ArticleSummary) => void articleActions.remove(article),
	moveTo: (slugs: string[]) => void movePagesTo(slugs),
	openInNewTab: (slug: string) => void openInNewTab(slug),
	openBeside: (slug: string) => openBeside(slug),
	edited: (slug: string) => (slug === session.slug ? shellState.get().edited : null),
};
const articleList = createArticleList(shell.querySelector<HTMLElement>('.article-sidebar')!, {
	...pageMenuHost,
	open: (slug) => {
		showView('editor');
		// Marked at once, as it is clicked, not once it is shown; back on the one open if it is not opened.
		articleList.select(slug);
		void session.open(slug).then(() => {
			if (session.slug && session.slug !== slug) articleList.select(session.slug);
		});
	},
	commit: (article) => void articleActions.commit(article),
	createChild: (article) => void pages.newPage(article.slug),
	createChildInTree: (article, title) => pages.createChildInTree(article.slug, title),
	createDatabase: (article) => void pages.newDatabase(article.slug),
	merge: (article) => void articleActions.merge(article),
	rename: (article, title) => void pages.retitle(article.slug, title),
	// On disk, the open article too (saved first): what changes is its properties alone, which it takes in quietly.
	move: (slugs, parent, place) => void pages.movePages(slugs, parent, place),
	removeMany: (articles) => void articleActions.removeMany(articles),
	listed: (articles) => {
		pages.showPath();
		properties.knowTags(articles.flatMap((article) => article.tags ?? []));
		if (shell.dataset.view === 'table') articleTable.refresh();
	},
});

/** Asks git, a moment after the last change, which articles have changes not committed. */
let gitTimer = 0;
function refreshGit(): void {
	window.clearTimeout(gitTimer);
	gitTimer = window.setTimeout(() => {
		gitStatus().then((status) => articleList.showGit(status), () => {});
	}, 400);
}
const properties = createPageHeader(shell.querySelector<HTMLElement>('.document-header')!, {
	changed: (typed) => session.editProperties(typed),
	// The article as the editor holds it, saved or not, is what gets published.
	async mayPublish() {
		const slug = session.slug;
		if (!slug) return false;
		editor.settle();
		try {
			return await confirmPublish(await checkArticle(slug, session.current.source));
		} catch (error) {
			showToast(t('发布前检查没能完成：{error}', { error: error instanceof Error ? error.message : t('未知错误') }));
			return false;
		}
	},
	publish: () => void pages.publishAndName(),
	leaveTitle: (newBlock, text) => (newBlock ? editor.startNewBlock(text) : editor.focusStart()),
	fileUrl: (src) => (session.slug ? articleFileUrl(session.slug, src) : src),
	addDatabaseOption: (database, column, option) => addDatabaseOption(database, column, option),
	async pictures() {
		const slug = session.slug;
		if (!slug) return [];
		const entries = await listArticleFiles(slug);
		return entries.filter((entry) => entry.kind === 'file' && entry.path.startsWith('img/') && isImage(entry.path)).map((entry) => `./${entry.path}`);
	},
	async upload(file) {
		const slug = session.slug;
		if (!slug) throw new Error(t('页面尚未载入'));
		const { path } = await uploadArticleFile(slug, 'img', file);
		void filePanel.refresh();
		return `./${path}`;
	},
	async webPicture(url) {
		const slug = session.slug;
		if (!slug) throw new Error(t('页面尚未载入'));
		const { path } = await saveWebPicture(slug, url);
		void filePanel.refresh();
		return `./${path}`;
	},
});
// The AI tab and AI 问答 (wiring/ai-chat.ts), before the right column, which asks at once whether its tab is shown.
// `pages` is made further down: asked for only once the author clicks (存成页面), long after.
const chat = createAiChat(retainnote, {
	pickNote: () => quickFind.pickPage(new Set(), t('在对话旁打开笔记')),
	withArticlePictures: (markdown) => drive.withArticlePictures(markdown),
	newPage: (title, body) => pages.newWith(title, body),
	// A file of a page the AI panel's file view names (在编辑器打开): the page opened, the file shown as its links show it.
	async openArticleFile(slug, path) {
		retainnote.showView('editor');
		await pages.openAt(slug);
		if (session.slug === slug) articleFiles.preview(path);
	},
});
// 记忆: a conversation it names shown in the AI panel, where it is; a note it names opened (called by its title);
// 整理记忆's proposals told of once a run.
provideMemory({
	openChat(id) {
		chat.showAi();
		void chat.aiPanel.open(id).then(() => chat.aiPanel.focus());
	},
	openArticle: (slug) => void session.open(slug),
	articleTitle: (slug) => articleList.articles().find((entry) => entry.slug === slug)?.title ?? null,
	seen: watchMemoryDream().seen,
});
// 主动告诉你: the server told the author is here (so what it has to say goes to their phone only when they are away).
watchPresence();
// 待看: the pages an AI made or changed, not yet looked at, followed; the bar over such a page (shell/ToReview.tsx).
watchToReview({
	openChat: (id) => chat.openChat(id),
	openPage: (slug) => {
		showView('editor');
		void session.open(slug);
	},
	// Its versions (the one before the AI's change among them), of the page open: opened first if it is another.
	openHistory: (slug) => {
		showView('editor');
		void (session.slug === slug ? Promise.resolve() : session.open(slug)).then(() => {
			if (session.slug === slug) openDialog('history', { slug, host: { restore: (source) => void session.restoreVersion(source) } });
		});
	},
	title: (slug) => articleList.articles().find((entry) => entry.slug === slug)?.title ?? null,
});
// 助手: its conversation and channels followed; its page (the left column's row, ⌘K) opened in AI 问答.
watchAssistant({ openChat: (id) => chat.openChat(id) });
// 消息: the notices told the author, followed (read on the 助手 page); what each is about opened from it.
watchInbox({
	openChat: (id) => chat.openChat(id),
	openPage: (slug) => {
		showView('editor');
		void session.open(slug);
	},
	openAssistant: () => void openAssistant(),
	quiet: () => assistantShown() && document.hasFocus(),
});

const sidePanel = createSidePanel(shell, { shown: (tab) => tab === 'ai' && chat.aiPanel.shown() });
chat.restoreLayout();
registerNativeBrowser(sidePanel.registerTab, chat.attachText, sidePanel.addTab);
const terminal = createTerminalPane(shell.querySelector<HTMLElement>('#side-terminal')!, {
	// A path in what it printed clicked: a page's file opened as 设置 › 打开文件 says (the page, for its index.md), the
	// drive's shown in 资料库.
	open(place) {
		if ('drive' in place) {
			showView('drive');
			void drive.page.reveal(place.drive);
			return;
		}
		void pages.openAt(place.slug).then(() => {
			if (place.path && place.path !== 'index.md' && session.slug === place.slug) articleFiles.open(place.path);
		});
	},
	// Lines selected in it, 问 AI: sent with what is said next.
	askAI(paste) {
		chat.showAi();
		chat.aiPanel.attach(paste);
	},
});
// A widget in the article asking the AI (note.ask, a button in it clicked): put in the AI's input, for the author to
// send (one in an answer is said in its conversation: the panel takes it first).
document.addEventListener(WIDGET_START, (event) => {
	(event as CustomEvent<WidgetStart>).detail.canAsk = true;
});
document.addEventListener(WIDGET_ASK, (event) => {
	event.preventDefault();
	chat.showAi();
	chat.aiPanel.ask((event as CustomEvent<WidgetAsk>).detail.text);
});
// 小程序: the tools of apps/, in floating windows; what they may reach of the article shown.
const appsView = shell.querySelector<HTMLElement>('#apps-view')!;
const miniApps = createMiniApps(appsView, shell.querySelector<HTMLElement>('#mini-app-layer')!, {
	article: () => (session.slug ? { slug: session.slug, title: openTitle, source: session.current.source } : null),
	insert: (markdown) => editor.insertMarkdown(markdown),
	toast: (message) => showToast(message),
	openPage: (slug, find) => void pages.openAt(slug, find),
	askAI: (prompt) => {
		chat.showAi();
		chat.aiPanel.ask(prompt);
	},
	showApps: () => {
		if (shellState.get().view !== 'apps') showView('apps');
	},
	addSideTab: (panel) => sidePanel.addTab(panel),
	removeSideTab: (key) => sidePanel.removeOwnTab(key),
	opened: (kind) => windows.opened(kind),
});
// The windows of their own (显示方式 › 新窗口: a 小程序, the AI), answered (wiring/windows.ts).
const windows = connectWindows(miniApps, chat);
const filePanel = createFilePanel(shell.querySelector<HTMLElement>('#side-files')!, {
	source: () => session.current.source,
	revision: () => session.current.revision,
	settle: () => session.flush(),
	moved: (from, to, rewritten) => session.fileMoved(from, to, rewritten),
	insertMarkdown: (markdown) => editor.insertMarkdown(markdown),
	viewOffice: (url, name) => void openOfficeFile(url, name),
	editFile: (path) => articleFiles.edit(path),
	openFile: (path) => articleFiles.open(path),
	fileHistory: (path) => articleFiles.history(path),
	sheetRows: firstSheetRows,
	ocr: (path) => void editorAi.ocrPdf(path),
});
// Browser tests wait longer before saving, to have unsaved edits to work with.
const testDelay = (window as { RETAINNOTE_AUTOSAVE_DELAY?: number }).RETAINNOTE_AUTOSAVE_DELAY;
// A database row's text written in its side peek: an editor of its own (wiring/peek-editor.ts).
const peekEditor = createPeekEditor({
	api: { getArticle, saveArticle, saveMoleculeView, isConflict: (error) => error instanceof RetainNoteApiError && error.status === 409, keepVersion, page: THIS_PAGE },
	hostFor: (slugOf, own) => editorHost(slugOf, own),
	whole(slug) {
		showView('editor');
		void session.open(slug);
	},
	toast: (message, error) => showToast(message, error),
	saved: (slug, saved) => articleList.saved(slug, saved),
	autosave: testDelay ? { delay: testDelay, maxWait: testDelay } : {},
});

wireDatabases(retainnote, peekEditor, chat.attachText, (slug) => void openInNewTab(slug), movePagesTo, (...asked) => pages.movePages(...asked));

// The files listed anew: the editor's file cards say their sizes.
filePanel.listed(() => editor.filesListed());

const editorHost = editorHosts(retainnote, {
	get drive() {
		return drive;
	},
	get quickFind() {
		return quickFind;
	},
	get pages() {
		return pages;
	},
	get library() {
		return library;
	},
	insertTemplate: (view) => insertTemplate(retainnote, view),
	openBeside: (slug, heading) => openBeside(slug, heading),
	openInNewTab: (slug, heading) => void openInNewTab(slug, heading),
	cutPages: (from, cut) => void blockMoves.cutPages(from, cut),
});

const editor = createRetainNoteEditor(
	shell.querySelector<HTMLElement>('#crepe-editor')!,
	editorHost(() => session.slug ?? null, {
		// 转成子页面: a page under the open article, made with a section of it.
		subPage: {
			plan: () => pages.subPage.plan(),
			make: (slug, title, body, files) => pages.subPage.make(slug, title, body, files),
		},
		// 移到…: blocks of the open article moved to another page (wiring/move-blocks.ts).
		moveBlocks: {
			accepts: (slug) => blockMoves.accepts(slug),
			drop: (slug) => blockMoves.drop(slug),
			choose: () => void blockMoves.choose(),
		},
		editFile: (path) => articleFiles.edit(path),
		reading: reading.plugins,
		openFile: (path, click) => articleFiles.open(path, click),
		fileMenu: (path, anchor) => articleFiles.menu(path, anchor),
		changed: (markdown) => {
			if (nativeBinding) nativeBinding.changed(markdown);
			else session.editBody(markdown);
		},
		selectionChanged: chat.selectionChanged,
		// A link to a heading (`#…`): the article opened there.
		openArticle: (slug, heading) => void (heading ? pages.openHeading(slug, heading) : session.open(slug)),
		// 页面 (/page): a page under the open one, linked where the caret is, and gone into.
		makePage: () => pages.makePage(),
		enterPage: (slug) => void pages.enterNewPage(slug),
		askAI: () => void editorAi.askAI(),
		writeWithAI: () => void editorAi.askAI(),
		ocrPdf: (view, pos, path) => void editorAi.ocrPdf(path, view, pos),
		recognize: (view, pos) => editorAi.recognizePicture(view, pos),
		reviewing: (pending) => reviewBar.show(pending),
		shown: () => {
			articleShown();
			readingPlace.show();
			findBar.refresh();
		},
	}),
);
madeEditor = editor;
// 在旁边打开: another article (or this one) in a column beside it, read only (wiring/side-article.ts).
const side = createSideArticle({
	columns: shell.querySelector<HTMLElement>('.article-columns')!,
	mainPanel: editorPanel,
	hostFor: (slugOf, own) => editorHost(slugOf, own),
	mainSlug: () => session.slug ?? null,
	mainShown: () => shownArticle,
	async openMain(slug) {
		showView('editor');
		await session.open(slug);
	},
	openInNewTab: (slug) => openInNewTab(slug),
	showing: (slug) => retainnotePlugins.emit('retainnote/article-showing', slug),
	siblingsOf: (slug) => {
		const entry = articleList.articles().find((each) => each.slug === slug);
		return articleList.childrenOf(entry?.parent ?? '').map((each) => each.slug);
	},
	findEverywhere: (words) => findEverywhere(words),
	changed: () => snapshot.changed(),
});
function openBeside(slug: string, heading?: string, list?: string[]): void {
	showView('editor');
	void side.open(slug, heading, list);
}
const reviewBar = createReviewBar(shell, {
	acceptAll: () => editor.acceptAll(),
	rejectAll: () => editor.rejectAll(),
	// What the AI wrote, not wanted as it is: let go, and asked again once the article is as it was.
	async retry() {
		editor.rejectAll();
		for (let waited = 0; saveState === 'reviewing' && waited < 2000; waited += 50) await new Promise((done) => setTimeout(done, 50));
		editorAi.retry();
	},
});
bindTitleFocus(() => properties.focusTitle());
const mergeReview = createMergeReview(shell);

/** What had the keyboard in the page left, while the next is read. */
let heldFocus: HTMLElement | null = null;
let lockTimer = 0;
const session = new ArticleSession(
	{
		getArticle,
		saveArticle,
		saveMoleculeView,
		isConflict: (error) => error instanceof RetainNoteApiError && error.status === 409,
		keepVersion,
		page: THIS_PAGE,
	},
	{
		closeSharing: leaveSharing,
		async mount(article, body, again) {
			useArticleContext(article);
			sharedPage = article.shared ? article.slug : undefined;
			const scrollTop = editorScroll.scrollTop;
			// Another article: where it was read last (reading-place.ts), else from its top; where the one left was, kept.
			if (!again) {
				readingPlace.leave();
				readingPlace.enter(article.slug);
				editorScroll.scrollTop = 0;
			}
			headingFolds.leave();
			headingFolds.enter(article.slug);
			reading.leave();
			// Shown again (changed on disk): all at once, to be where it was.
			// By its slug: an article shown before, unchanged since, comes back with its ⌘Z (keptStates).
			// 实时协同: bound to the page's shared document when it is on (wiring/live-collab.ts).
			const markdown = await editor.mount(body, again, { from: readingPlace.start(), key: article.pageIdentity ? article.slug + ':' + article.pageIdentity : article.slug, collab: article.shared ? undefined : liveCollab.joiner(article) });
			liveCollab.shown(article);
			headingFolds.show();
			// Its 书签 found again, once all of it is there.
			void reading.opened(article.slug, editor.bookStart() === null);
			// Its headings numbered as the page says (its properties may be shown before or after it: both see to it).
			showHeadingNumbers(editor.view(), properties.isNumbered());
			if (again) editorScroll.scrollTop = scrollTop;
			// All of it there (a long one is shown a part at a time): where it was read, if the author has not moved since.
			else readingPlace.show(true);
			// The files it names, once it is shown (a book's take a while to read).
			filePanel.sourceChanged();
			reviewing(article.slug);
			return markdown;
		},
		review(article, body, from) {
			useArticleContext(article);
			reviewBar.reviewing(from);
			return editor.review(body);
		},
		apply: (body, options) => editor.apply(body, options),
		resolve(article, conflicts, from) {
			useArticleContext(article);
			return mergeReview.resolve(conflicts, from ?? null);
		},
		stopResolving: () => mergeReview.stop(),
		settle: () => editor.settle(),
		confirm: (message) => window.confirm(message),
		toast: (message, action) => showToast(message, action ? { action } : false),
		leaving(leaving, stays) {
			window.clearTimeout(lockTimer);
			if (leaving) {
				// The page shown takes neither a press nor a key till the other is there. Not at once: the press that opens it is
				// still going on (a link's would then be the browser's, to its address), and most pages are there sooner.
				lockTimer = window.setTimeout(() => {
					heldFocus = editorScroll.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
					editorScroll.inert = true;
				}, 150);
				return;
			}
			editorScroll.inert = false;
			// The caret back in it, should it stay.
			if (stays && heldFocus?.isConnected && document.activeElement === document.body) heldFocus.focus({ preventScroll: true });
			heldFocus = null;
		},
		opened({ article, properties: shown }) {
			openTitle = shown.title || t('无标题');
			// The AI panel's chip of the article open: told its slug already (the session's), its title only now.
			chat.titleChanged();
			retainnotePlugins.emit('retainnote/article-opened', article.slug);
			properties.show(shown, article.problems ?? []);
			// A row of a database (the page it is under is one): its columns among its properties.
			if (shown.parent) {
				const [opening, parent] = [article.slug, shown.parent];
				void databaseConfig(parent).then((config) => session.slug === opening && properties.showDatabase(config ? { slug: parent, config } : null), () => {});
			}
			topBar.showArticle(article.slug, shown.title || t('无标题'), shown.kind);
			topBar.edited(article.modified ?? null);
			editorPanel.classList.toggle('is-wide', Boolean(shown.wide));
			showHeadingNumbers(madeEditor?.view() ?? null, Boolean(shown.numbered));
			articleList.select(article.slug);
			pages.showPath();
			void filePanel.show(article.slug).catch(() => {});
			void backlinks.show(article.slug).catch(() => {});
			terminal.showArticle(article.slug);
			void library.load(article.slug);
			const url = new URL(window.location.href);
			url.searchParams.set('article', article.slug);
			history.replaceState(null, '', url);
			pages.visited.shown(article.slug);
			snapshot.changed();
		},
		saveState: (state) => {
			saveState = state.kind;
			topBar.saveState(state);
			if (state.kind === 'loaded' && sharedPage && !sharing && session.slug === sharedPage && shellState.get().view === 'editor') void sharePage(true);
		},
		roundtrip: (exact) => topBar.roundtrip(exact),
		retitled(title) {
			openTitle = title || t('无标题');
			topBar.showTitle(openTitle);
			chat.titleChanged();
			if (session.slug) {
				articleList.retitled(session.slug, title);
			}
		},
		saved(slug, saved, problems) {
			articleList.saved(slug, saved);
			topBar.edited(Date.now());
			properties.showProblems(problems);
			snapshot.changed();
		},
	},
	testDelay ? { delay: testDelay, maxWait: testDelay } : {},
);
// 实时协同（试验）: the page open edited together with the other windows and devices that have it open (wiring/live-collab.ts).
const liveCollab = createLiveCollab({ editor, session: () => session, toast: (message) => showToast(message) });
chat.startContextTracking();
// Not while an article is being shown: its files are read once it is (a book's take a while).
session.subscribe(() => saveState !== 'loading' && filePanel.sourceChanged());

/** The article the editor shows, or is about to (the plugins' `ctx.retainnote.shown()`). */
let shownArticle: ArticlePayload | null = null;

/** What the article is drawn with: its formulas' macros; the plugins' blocks are told it is the one shown (its files, its saved views). */
function useArticleContext(article: ArticlePayload): void {
	shownArticle = article;
	useMacros(macrosFor(article.macros));
	usePictureSizes(article.pictures);
	// Before its blocks are drawn: what they draw with is this article's.
	retainnotePlugins.emit('retainnote/article-showing', article.slug);
}

// The features, once the parts they use are made (wiring/).
const pages = createPages(retainnote, (selected) => void chat.askNote(selected), pageMenuHost);
// 设置 › 维护 › 文件检查: a page opened where it points at a file that is not there.
providePageOpener((slug, text) => void pages.openAt(slug, text));
const editorAi = createEditorAi(retainnote);
const library = createLibrary(retainnote);
// 安全模式 (?safe, or after two starts that did not finish): no plugins, whatever they are; a bar says so.
showSafeModeBar(safe);
startPlugins(retainnote, {
	// The article beside it while that one is drawn (wiring/side-article.ts).
	shown: () => side.drawing() ?? shownArticle,
	shownAt: (element) => side.slugAt(element) ?? shownArticle?.slug ?? null,
	safe,
	// A plugin's block asking the AI (问 AI on a calculation): in the AI panel's input, for the author to finish and send.
	askAI: (text) => {
		chat.showAi();
		chat.aiPanel.ask(text);
	},
	open: (slug) => pages.openAt(slug),
});

const backlinks = createBacklinks(shell.querySelector<HTMLElement>('#page-backlinks')!, { open: (slug, text) => void pages.openAt(slug, text) });

// Something changed in blog/: the terminal, Finder or another editor (wiring/disk-changes.ts).
followDisk(retainnote, { miniApps, windows, snapshot, backlinks, chat, library, refreshGit });
// Who else has the RetainNote open, and what each looks at (wiring/devices-here.ts): this page's view said to them.
followDevicesHere(() => {
	if (shell.dataset.view === 'chat') {
		const id = chat.aiPanel.current();
		return id ? { kind: 'chat', id, title: chat.chatList.entry(id)?.title ?? '' } : { kind: 'other', title: '' };
	}
	if ((shell.dataset.view ?? 'editor') === 'editor' && session.slug) return { kind: 'article', slug: session.slug, title: openTitle };
	return { kind: 'other', title: '' };
});

// 按意思搜 indexing in the background, under the search in the left column (wiring/indexing-progress.ts).
showIndexingProgress();

const quickFind = createQuickFind({
	articles: () => articleList.articles(),
	// Not among 最近打开: the page open.
	current: () => session.slug,
	// The `#` of 链接到页面: a page's headings, with the blog's ids for them.
	headings: async (slug) => (await articleGlance(slug)).headings,
	open: (slug, text) => pages.openAt(slug, text),
	openInNewTab: (slug, text) => void inNewTab(slug, async () => {
		await pages.openAt(slug, text);
		return session.slug === slug;
	}),
	openBeside: (slug, list) => openBeside(slug, undefined, list),
	openDriveFile(path) {
		showView('drive');
		void drive.page.reveal(path);
	},
	async openArticleFile(slug, path) {
		await pages.openAt(slug);
		if (session.slug === slug) articleFiles.open(path);
	},
	openChat: (id) => chat.openChat(id),
	openSearchSettings: () => openSettings('ai-search'),
	// `> …`: what can be done by name (wiring/quick-commands.ts).
	commands: quickCommands(retainnote, { pages, miniApps, reading, findEverywhere: () => findEverywhere(), fromTemplate: () => newFromTemplate(pages) }),
});

// 移到…: blocks of the open article moved to the end of another page, dropped on it or chosen (wiring/move-blocks.ts).
const blockMoves = createBlockMoves(retainnote, { quickFind });

const drive = createDrive(retainnote);

// All the articles, as a table or a board (article-table.ts).
const tableView = shell.querySelector<HTMLElement>('#table-view')!;
const articleTable = createArticleTable(tableView, {
	articles: () => articleList.articles(),
	current: () => session.slug,
	open(slug) {
		showView('editor');
		void session.open(slug);
	},
});

/**
 * The article in the middle, the drive, the table of all articles, AI 问答, 小程序 or 翻译 (the article stays open behind them); the
 * left column lists the conversations for AI 问答, the pages for the others.
 */
function showView(view: View, folder?: string): void {
	if (sharing && view !== 'editor') {
		void leaveSharing().then(ok => { if (ok) showView(view, folder); });
		return;
	}
	const again = shellState.get().view === view;
	shell.dataset.view = view;
	shellState.set({ view });
	if (!again && view === 'editor' && sharedPage && sharedPage === session.slug) void sharePage(true);
	drive.view.hidden = view !== 'drive';
	tableView.hidden = view !== 'table';
	appsView.hidden = view !== 'apps';
	chat.showChat(view === 'chat');
	const url = new URL(window.location.href);
	if (view === 'drive') void drive.page.open(folder);
	else url.searchParams.delete('drive');
	if (view === 'table') {
		url.searchParams.set('pages', '');
		articleTable.show();
	} else {
		url.searchParams.delete('pages');
	}
	if (view === 'apps') url.searchParams.set('apps', '');
	else {
		url.searchParams.delete('apps');
		url.searchParams.delete('app');
	}
	history.replaceState(null, '', url);
	if (view === 'apps') {
		if (again) miniApps.list();
		else miniApps.shown();
	}
}
{
	const address = new URL(window.location.href).searchParams;
	const folder = address.get('drive');
	const chatId = address.get('chat');
	if (folder !== null) showView('drive', folder);
	else if (address.has('pages')) showView('table');
	else if (address.get('app')) void miniApps.open(address.get('app')!);
	else if (address.has('apps')) showView('apps');
	else if (chatId !== null || chat.managedFromAddress(address) !== null) {
		const managed = chat.managedFromAddress(address);
		if (chatId) chat.openChat(chatId, true, address.get('item') || undefined);
		else if (chatId !== null && managed === null) chat.newChat();
		else showView('chat');
		// 对话管理 as it was left (the conversation behind it as it was).
		if (managed !== null) chat.manageChats({ place: managed });
		// The note that was beside it (`?note=`), there again.
		const note = address.get('note');
		if (note && shell.dataset.view === 'chat') void chat.noteBeside.show(note);
	}
}

saveForDesktop([session, peekEditor]);
bindPageKeys(session, {
	find: () => quickFind.open(),
	go: (by) => pages.visited.step(by),
	// In the article beside it when the keys were last there.
	findInArticle: () => ((shell.dataset.view ?? 'editor') === 'editor' ? (side.wantsFind() ? side.find() : findBar.open()) : chat.noteBeside.showing() && Boolean(document.activeElement?.closest('.article-columns')) && findBar.open()),
	findEverywhere: () => {
		const view = editor.view();
		const selected = view && !view.state.selection.empty ? view.state.doc.textBetween(view.state.selection.from, view.state.selection.to, ' ') : '';
		findEverywhere(selected.includes('\n') ? '' : selected);
	},
	toggleSidebar,
	shortcuts: toggleShortcuts,
});

function showInitialArticleError(error: unknown): void {
	topBar.error(error instanceof Error ? error.message : t('无法连接本地 RetainNote'));
}
function showEditor(): void {
	showView('editor');
	if (!session.slug) void pages.openFromList().catch(showInitialArticleError);
}
const opening = (shellState.get().view === 'chat' ? articleList.load() : pages.openFromList()).then(
	() => {
		articleActions.offerPendingUndo();
		refreshGit();
		// The article that was beside it (`?beside=`), there again.
		const beside = new URL(window.location.href).searchParams.get('beside');
		if (beside && articleList.articles().some((entry) => entry.slug === beside)) void side.open(beside);
	},
	showInitialArticleError,
);
// The desktop app's tray: its words in the page's language, and its 新建页面 as the left column's.
const desktop = desktopBridge();
if (desktop?.platform === 'electron') {
	void opening.then(() => desktop.electron.window.connectTray?.(
		{ open: t('打开 RetainNote'), newPage: t('新建页面'), quit: t('退出 RetainNote') },
		() => void pages.newPage(),
	));
}
// Hand off the snapshot once the editor can accept input. Files and
// backlinks are independent and can still be scanning a large notebook.
void Promise.race([opening, shown]).then(() => {
	outline.draw();
	snapshot.ready();
});
// The plugins get ready what will be wanted (RetainMol, loaded in the background), once the page has settled.
void opening.finally(() => retainnotePlugins.emit('retainnote/ready'));
// Started: not counted against the next start (safe-mode.ts); RetainNote.app, waiting for it, told (and the code that
// started kept as the last good version).
void opening.then(() => {
	startFinished();
	void tellStarted().catch(() => {});
	if (!safe.safe && document.querySelector('meta[name="retainnote-updates"]')) {
		void import('./updates/client').then(({ followUpdates }) => followUpdates()).catch(console.warn);
	}
}, () => {});
// The page put together: what page/early-watch.mjs waits for before it would offer to load it again.
document.documentElement.dataset.running = '';
