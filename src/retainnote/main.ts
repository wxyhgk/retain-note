// The RetainNote page: its parts, and how they talk to each other. Each part
// keeps to its own corner of the page; the open article lives in the session.
// What each feature does with the parts is in wiring/: the pages, the AI in the
// editor, AI 问答, the drive, the library, the plugins, the page's keys.
import './locale';
import { followTheme } from './common/theme';
import { changeAppearance, followAppearance } from './common/appearance';
import { followTextSize } from './common/text-size';
import { createHeadingFolds } from './pages/heading-folds';
import { showHeadingNumbers } from '@blog/editor-kit/blocks/heading-numbers.ts';
import {
	articleFileUrl,
	checkArticle,
	getArticle,
	gitStatus,
	listArticleFiles,
	saveArticle,
	saveMoleculeView,
	RetainNoteApiError,
	uploadArticleFile,
	keepVersion,
	listMiniApps,
	listTemplates,
	databaseConfig,
	addDatabaseOption,
	renderTemplate,
	tellStarted,
	openArticleFileInApp,
	revealArticleFile,
	articleGlance,
} from './api/client';
import { bindTitleFocus } from './editor/block-menu';
import { usePictureSizes } from './editor/figure-block';
import { createRetainNoteEditor, type RetainNoteEditor } from './editor/retainnote-editor';
import { createPeekEditor } from './wiring/peek-editor';
import { wireDatabases } from './wiring/databases';
import { editorHosts } from './wiring/editor-host';
import type { EditorView } from '@milkdown/prose/view';
import { createElement } from 'react';
import { retainnoteRoot } from './common/page-errors';
import { AppWindow, Copy, Eye, FolderSearch, History, LayoutTemplate } from 'lucide-react';
import { showContextMenu } from './common/context-menu';
import { WIDGET_ASK, WIDGET_START, type WidgetAsk, type WidgetStart } from '@blog/kernel/widget-events.ts';
import { useMacros } from '@blog/math/render.ts';
import { macrosFor } from '@blog/math/macros.mjs';
import { ARTICLE_TEXT_FILES, ArticleSession, type SaveState } from './state/article-session';
import type { ArticlePayload } from './types';
import { createArticleActions } from './pages/article-actions';
import { favoriteSlugs } from './pages/favorites';
import { createArticleList } from './pages/article-list';
import { watchDisk, watchSemanticIndex } from './common/disk-events';
import { semanticStatus, type SemanticProgress } from './api/semantic';
import { t } from '@blog/i18n/index.mjs';
import { BIBLIOGRAPHY_PATH } from '@blog/markdown/references/bibtex.mjs';
import { retainnoteFileUrl } from '@blog/document/file-url.mjs';
import { officeFilesChanged } from '@blog/office/card.ts';
import { firstSheetRows } from '@blog/office/render.ts';
import { openOfficeFile } from '@blog/office/viewer.ts';
import { createFilePanel } from './files/file-panel';
import { isImage } from './files/article-files';
import { pluginCommands, setRetainNotePluginEnabled, retainnotePluginInfo, retainnotePlugins } from './plugins';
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
import { mountShell } from './shell/mount';
import { shell as shellState, type View } from './shell/shell-state';
import { openDialog } from './shell/dialogs/Dialogs';
import { openCustom } from './shell/sidebar-layout';
import { confirmPublish, createQuickFind, openMemory, openSettings, provideMemory, providePageOpener, providePlugins, searchChats } from './shell/dialogs/ask';
import { answerWindows } from './windows/retainnote-line';
import { openFileEditor } from './files/file-editor';
import { openFileHistory } from './files/file-history-view';
import { openFilePreview } from './files/file-preview';
import { trackWrite } from './state/writes';
import { textFileLanguage } from '@blog/markdown/code-files/languages.mjs';
import { fileOpenWayFor, type FileClick } from './files/file-open';
import type { RetainNote } from './wiring/retainnote';
import { createPages } from './wiring/pages';
import { createEditorAi } from './wiring/editor-ai';
import { createAiChat } from './wiring/ai-chat';
import { watchMemoryDream } from './wiring/memory-notice';
import { watchPresence } from './wiring/presence';
import { inbox, watchInbox } from './common/inbox';
import { reviewing, toReview, watchToReview } from './common/to-review';
import { createDrive } from './wiring/drive';
import { createLibrary } from './wiring/library';
import { startPlugins } from './wiring/plugins';
import { bindPageKeys } from './wiring/keys';
import { createReading } from './wiring/reading';
import { createReadingPlace } from './pages/reading-place';
import { createFindBar } from './editor/find-in-article';

const shell = document.querySelector<HTMLElement>('.retainnote-shell')!;
// 设置 › 插件: how each is doing here, and turning one off or on at once.
providePlugins({ info: retainnotePluginInfo, setEnabled: setRetainNotePluginEnabled });
// The left column, the bar above and the right column's tabs, drawn by React (shell/), before anything looks in them.
mountShell(shell, {
	search: () => quickFind.open(),
	showView: (view) => view === 'editor' ? showEditor() : showView(view),
	newPage: () => void pages.newPage(),
	importMarkdown: (kind) => void pages.importMarkdown(kind),
	importNotion: () => pages.importNotion(),
	clipWeb: () => void pages.clipWeb(),
	newChat: () => chat.newChat(),
	openChat: (id) => chat.openChat(id),
	searchChats: () => searchChats((id) => chat.openChat(id)),
	renameChat: (entry, title) => chat.chatList.rename(entry, title),
	deleteChat: (entry) => chat.chatList.remove(entry),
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
	openPage: (slug) => {
		showView('editor');
		void session.open(slug);
	},
	pagesUnder: (slug) => articleList.childrenOf(slug),
	toggleFavorite: (slug) => pages.starPage(slug ?? session.slug),
	moveFavorite: (slug, before) => pages.moveStar(slug, before),
	forward: () => pages.visited.step(1),
	chooseTab: (tab) => sidePanel.choose(tab),
	togglePanel: () => sidePanel.toggle(),
	closePanel: () => sidePanel.close(),
});
const editorScroll = shell.querySelector<HTMLElement>('.editor-scroll')!;
// Light or dark: as chosen (设置 › 外观), or as the system is, followed as it changes.
followTheme();
followTextSize();
followAppearance();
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
	showing: () => (shell.dataset.view ?? 'editor') === 'editor',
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

const topBar = createTopBar(shell);
// The page as it is left, drawn at once on the next visit (page-snapshot.ts).
let saveState: SaveState['kind'] = 'loading';
let filesListed: Promise<void> = Promise.resolve();
let backlinksShown: Promise<void> = Promise.resolve();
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
const articleList = createArticleList(shell.querySelector<HTMLElement>('.article-sidebar')!, {
	open: (slug) => {
		showView('editor');
		// Marked at once, as it is clicked, not once it is shown; back on the one open if it is not opened.
		articleList.select(slug);
		void session.open(slug).then(() => {
			if (session.slug && session.slug !== slug) articleList.select(session.slug);
		});
	},
	duplicate: (article) => void articleActions.duplicate(article),
	remove: (article) => void articleActions.remove(article),
	commit: (article) => void articleActions.commit(article),
	createChild: (article) => void pages.newPage(article.slug),
	createDatabase: (article) => void pages.newDatabase(article.slug),
	merge: (article) => void articleActions.merge(article),
	// On disk, the open article too (saved first): what changes is its properties alone, which it takes in quietly.
	move: (slugs, parent, place) => void pages.movePages(slugs, parent, place),
	moveTo: (slugs) => {
		void (async () => {
			const target = await quickFind.pickPlace(slugs);
			if (target !== null) await pages.movePages(slugs, target);
		})();
	},
	removeMany: (articles) => void articleActions.removeMany(articles),
	isFavorite: (slug) => favoriteSlugs().includes(slug),
	toggleFavorite: (slug) => pages.starPage(slug),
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
	addDatabaseOption: (database, column, option) => trackWrite(() => addDatabaseOption(database, column, option)),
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
});
// The AI tab and AI 问答 (wiring/ai-chat.ts), before the right column, which asks at once whether its tab is shown.
// `pages` is made further down: asked for only once the author clicks (存成页面), long after.
const chat = createAiChat(retainnote, { withArticlePictures: (markdown) => drive.withArticlePictures(markdown), newPage: (title, body) => pages.newWith(title, body) });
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
// 消息: the notices told the author, followed; what each is about opened from it.
watchInbox({
	openChat: (id) => chat.openChat(id),
	openPage: (slug) => {
		showView('editor');
		void session.open(slug);
	},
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
			if (place.path && place.path !== 'index.md' && session.slug === place.slug) openArticleFile(place.path);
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
	opened: (kind) => windowOpened(kind),
});

/** A text file of the article open (a script, an input, data) to read and change; its previews drawn again once saved. */
function editArticleFile(path: string, initial?: 'history'): void {
	if (!session.slug) return;
	openFileEditor({
		slug: session.slug,
		path,
		initial,
		toast: (message, error) => showToast(message, error),
		saved(changed) {
			editor.redrawCodeFile(changed);
			void filePanel.refresh();
		},
	});
}

/** /模板: the templates listed where the caret is; the one chosen, filled in, put there. */
async function insertTemplate(view: EditorView): Promise<void> {
	const { templates } = await listTemplates().catch(() => ({ templates: [] }));
	if (!templates.length) {
		showToast(t('还没有模板：在页面的 ⋯ 里「存为模板…」，或在仓库的 templates/ 里放一个 .md'));
		return;
	}
	const caret = view.coordsAtPos(view.state.selection.from);
	showContextMenu(
		templates.map((template) => ({
			label: template.name,
			icon: LayoutTemplate,
			action: () => void renderTemplate(template.id, openTitle).then(({ body }) => editor.insertMarkdown(body), (error: unknown) => showToast(error instanceof Error ? error.message : String(error), true)),
		})),
		{ x: caret.left, y: caret.bottom + 4 },
	);
}

/** A file card's ⋯ (article-links.ts): its file opened, shown, its history, its path. */
function fileMenu(path: string, anchor: HTMLElement): void {
	const slug = session.slug;
	if (!slug) return;
	const failed = (error: unknown) => showToast(error instanceof Error ? error.message : String(error), true);
	showContextMenu(
		[
			{ label: t('打开'), icon: Eye, action: () => previewArticleFile(path) },
			{ label: t('用默认程序打开'), icon: AppWindow, action: () => void openArticleFileInApp(slug, path).catch(failed) },
			{ label: /Mac/u.test(navigator.platform) ? t('在 Finder 中显示') : t('在文件管理器中显示'), icon: FolderSearch, action: () => void revealArticleFile(slug, path).catch(failed) },
			{ label: t('历史版本…'), icon: History, action: () => showFileHistory(path) },
			'separator',
			{ label: t('复制路径'), icon: Copy, action: () => void navigator.clipboard.writeText(`./${path}`).then(() => showToast(t('已复制路径')), failed) },
		],
		anchor,
	);
}

/** A file of the article shown in the RetainNote as what it is (file-preview.ts): a PDF, a picture, a table, its editor… */
function previewArticleFile(path: string): void {
	const slug = session.slug;
	if (!slug) return;
	openFilePreview({
		slug,
		path,
		toast: (message, error) => showToast(message, error),
		edit: (file) => editArticleFile(file),
		viewOffice: (url, name) => void openOfficeFile(url, name),
		restored() {
			editor.redrawCodeFile(path);
			void filePanel.refresh();
		},
	});
}

/** A file's earlier versions (kept before it was written over): in its editor's 历史版本 tab, or alone for a file not edited here. */
function showFileHistory(path: string): void {
	const slug = session.slug;
	if (!slug) return;
	if (textFileLanguage(path)) return editArticleFile(path, 'history');
	openFileHistory({
		slug,
		path,
		toast: (message, error) => showToast(message, error),
		restored() {
			editor.redrawCodeFile(path);
			void filePanel.refresh();
		},
	});
}

/** A file of the article opened as the author chose for this click (设置 › 打开文件): its editor here, its program, Finder. */
function openArticleFile(path: string, click: FileClick = 'click'): void {
	const slug = session.slug;
	if (!slug) return;
	const failed = (error: unknown) => showToast(error instanceof Error ? error.message : String(error), true);
	const way = fileOpenWayFor(path, click);
	if (way === 'retainnote') previewArticleFile(path);
	else if (way === 'app') openArticleFileInApp(slug, path).catch(failed);
	else revealArticleFile(slug, path).catch(failed);
}

/** The windows of their own (显示方式 › 新窗口: a 小程序, the AI), answered: what they ask of the RetainNote here. */
const windows = answerWindows(async (method, args) => {
	if (method === 'app.call') return miniApps.answerFor(String(args[0]), String(args[1]), Array.isArray(args[2]) ? args[2] : []);
	if (method === 'app.dock') {
		const where = args[1] === 'side' || args[1] === 'float' ? args[1] : 'page';
		await miniApps.openIn(String(args[0]), where, String(args[2] ?? ''));
		return true;
	}
	if (method.startsWith('ai.')) return chat.answerWindow(method, args);
	throw new Error(t('RetainNote 不认识 {method}', { method }));
});
/** Whether a window showing `kind` says it is open within a few seconds. */
function windowOpened(kind: string): Promise<boolean> {
	return new Promise((resolve) => {
		const timer = window.setTimeout(() => {
			stop();
			resolve(false);
		}, 6000);
		const stop = windows.heard(({ what, kind: shown }) => {
			if (what !== 'hello' || shown !== kind) return;
			clearTimeout(timer);
			stop();
			resolve(true);
		});
	});
}
chat.windows(windows, windowOpened);
const filePanel = createFilePanel(shell.querySelector<HTMLElement>('#side-files')!, {
	source: () => session.current.source,
	revision: () => session.current.revision,
	settle: () => session.flush(),
	moved: (from, to, rewritten) => session.fileMoved(from, to, rewritten),
	insertMarkdown: (markdown) => editor.insertMarkdown(markdown),
	viewOffice: (url, name) => void openOfficeFile(url, name),
	editFile: (path) => editArticleFile(path),
	openFile: (path) => openArticleFile(path),
	fileHistory: (path) => showFileHistory(path),
	sheetRows: firstSheetRows,
	ocr: (path) => void editorAi.ocrPdf(path),
});
// Browser tests wait longer before saving, to have unsaved edits to work with.
const testDelay = (window as { RETAINNOTE_AUTOSAVE_DELAY?: number }).RETAINNOTE_AUTOSAVE_DELAY;
// A database row's text written in its side peek: an editor of its own (wiring/peek-editor.ts).
const peekEditor = createPeekEditor({
	api: { getArticle, saveArticle, saveMoleculeView, isConflict: (error) => error instanceof RetainNoteApiError && error.status === 409, keepVersion },
	hostFor: (slugOf, own) => editorHost(slugOf, own),
	whole(slug) {
		showView('editor');
		void session.open(slug);
	},
	toast: (message, error) => showToast(message, error),
	saved: (slug, saved) => articleList.saved(slug, saved),
	autosave: testDelay ? { delay: testDelay, maxWait: testDelay } : {},
});

wireDatabases(retainnote, peekEditor);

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
	insertTemplate,
});

const editor = createRetainNoteEditor(
	shell.querySelector<HTMLElement>('#crepe-editor')!,
	editorHost(() => session.slug ?? null, {
		// 转成子页面: a page under the open article, made with a section of it.
		subPage: {
			plan: () => pages.subPage.plan(),
			make: (slug, title, body, files) => pages.subPage.make(slug, title, body, files),
		},
		editFile: (path) => editArticleFile(path),
		reading: reading.plugins,
		openFile: (path, click) => openArticleFile(path, click),
		fileMenu: (path, anchor) => fileMenu(path, anchor),
		changed: (markdown) => {
			session.editBody(markdown);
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

const session = new ArticleSession(
	{
		getArticle,
		saveArticle,
		saveMoleculeView,
		isConflict: (error) => error instanceof RetainNoteApiError && error.status === 409,
		keepVersion,
	},
	{
		async mount(article, body, again) {
			useArticleContext(article);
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
			const markdown = await editor.mount(body, again, { from: readingPlace.start(), key: article.slug });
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
		resolve(article, conflicts) {
			useArticleContext(article);
			return mergeReview.resolve(conflicts);
		},
		stopResolving: () => mergeReview.stop(),
		settle: () => editor.settle(),
		confirm: (message) => window.confirm(message),
		toast: (message, action) => showToast(message, action ? { action } : false),
		opened({ article, properties: shown }) {
			openTitle = shown.title || t('无标题');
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
			filesListed = filePanel.show(article.slug);
			backlinksShown = backlinks.show(article.slug);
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
		},
		roundtrip: (exact) => topBar.roundtrip(exact),
		retitled(title) {
			openTitle = title || t('无标题');
			topBar.showTitle(openTitle);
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
const pages = createPages(retainnote, (selected) => void chat.askNote(selected));
// 设置 › 维护 › 文件检查: a page opened where it points at a file that is not there.
providePageOpener((slug, text) => void pages.openAt(slug, text));
const editorAi = createEditorAi(retainnote);
const library = createLibrary(retainnote);
// 安全模式 (?safe, or after two starts that did not finish): no plugins, whatever they are; a bar says so.
const safe = safeModeNow();
showSafeModeBar(safe);
startPlugins(retainnote, {
	shown: () => shownArticle,
	safe,
	// A plugin's block asking the AI (问 AI on a calculation): in the AI panel's input, for the author to finish and send.
	askAI: (text) => {
		chat.showAi();
		chat.aiPanel.ask(text);
	},
	open: (slug) => pages.openAt(slug),
});

// Something changed in blog/: the terminal, Finder or another editor.
watchDisk((changes) => {
	miniApps.notesChanged();
	windows.tell('notes-changed');
	snapshot.changed();
	backlinks.changed();
	articleList.changedOnDisk(changes);
	refreshGit();
	// Every article's, for the plugins that follow more than the open one (a calculation that ended on another page).
	retainnotePlugins.emit('retainnote/disk-changed', changes);
	const change = changes.find((entry) => entry.slug === session.slug);
	if (!change) return;
	void filePanel.refresh();
	// The AI at work, writing the article bit by bit: its text looked over once its turn is over, not at each bit; its
	// other files (a widget's page, the data one reads, an output) shown as they are now, as it works on them.
	const text = change.paths.some((path) => ARTICLE_TEXT_FILES.includes(path));
	if (!text || !chat.hold(change)) session.changedOnDisk(change.paths);
	retainnotePlugins.emit('retainnote/files-changed', change.slug, change.paths);
	officeFilesChanged(change.paths.map((path) => retainnoteFileUrl(change.slug, path)));
	if (change.paths.includes(BIBLIOGRAPHY_PATH)) void library.load(change.slug);
});

const backlinks = createBacklinks(shell.querySelector<HTMLElement>('#page-backlinks')!, { open: (slug, text) => void pages.openAt(slug, text) });

// 按意思搜 indexing in the background: how far, under the search in the left column; not for the moment an edit takes
// (one page indexed again), only once it has gone on a while.
let indexingSince = 0;
let indexingTimer = 0;
const indexingShown = (progress: SemanticProgress) => {
	window.clearTimeout(indexingTimer);
	if (progress.state !== 'indexing' || !progress.total) {
		indexingSince = 0;
		shellState.set({ indexing: null });
		return;
	}
	indexingSince ||= Date.now();
	const show = () => shellState.set({ indexing: { done: progress.done, total: progress.total } });
	const wait = indexingSince + 1500 - Date.now();
	if (wait <= 0) show();
	else indexingTimer = window.setTimeout(show, wait);
};
watchSemanticIndex(indexingShown);
void semanticStatus().then(indexingShown, () => {});

const quickFind = createQuickFind({
	articles: () => articleList.articles(),
	// The `#` of 链接到页面: a page's headings, with the blog's ids for them.
	headings: async (slug) => (await articleGlance(slug)).headings,
	open: (slug, text) => pages.openAt(slug, text),
	openDriveFile(path) {
		showView('drive');
		void drive.page.reveal(path);
	},
	async openArticleFile(slug, path) {
		await pages.openAt(slug);
		if (session.slug === slug) openArticleFile(path);
	},
	openChat: (id) => chat.openChat(id),
	openSearchSettings: () => openSettings('ai-search'),
	// `> …`: the plugins' commands, each app (opened, or at a command it gives), and making one.
	async commands() {
		const plugin = (pluginCommands()?.list() ?? []).map((command) => ({
			key: `plugin:${command.id}`,
			label: command.label,
			icon: command.icon && [...command.icon].length <= 2 ? command.icon : '›',
			hint: command.keys,
			run: () => void command.run({ from: 'call' }),
		}));
		// A database, and a page from each template (templates/).
		const templates = (await listTemplates().catch(() => ({ templates: [] }))).templates;
		const fromTemplates = [
			{ key: 'retainnote:new-database', label: t('新建数据库'), icon: '▦', hint: t('一个整页的数据库，它下面的页面就是各行'), run: () => void pages.newDatabase() },
			...templates.map((template) => ({ key: `template:${template.id}`, label: t('新建：{name}', { name: template.name }), icon: '＋', hint: template.description, run: () => void pages.newFromTemplate(template.id) })),
		];
		const apps = (await listMiniApps().catch(() => [])).filter((app) => !app.problem);
		const fromApps = apps.flatMap((app) => [
			{ key: `app:${app.id}`, label: t('打开小程序「{name}」', { name: app.name }), icon: app.icon, run: () => void miniApps.open(app.id) },
			...app.commands.map((command) => ({ key: `app:${app.id}:${command.id}`, label: `${app.name}：${command.title}`, icon: app.icon, run: () => void miniApps.open(app.id, command.entry) })),
		]);
		const imports = [
			{ key: 'retainnote:import-files', label: t('导入 Markdown 文件…'), icon: '⇪', hint: '.md .zip', run: () => void pages.importMarkdown('files') },
			{ key: 'retainnote:import-folder', label: t('导入 Markdown 文件夹…'), icon: '⇪', run: () => void pages.importMarkdown('folder') },
			{ key: 'retainnote:import-notion', label: t('从 Notion 导入…'), icon: '⇪', run: () => pages.importNotion() },
			{ key: 'retainnote:clip-web', label: t('剪藏网页…'), icon: '⇣', hint: t('网址上的文章存成一个页面'), run: () => void pages.clipWeb() },
		];
		const theme = { key: 'retainnote:theme', label: t('切换亮色 / 暗色'), icon: '◐', run: () => changeAppearance({ theme: document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark' }) };
		const spacing = { key: 'retainnote:cjk-spacing', label: t('中英文之间加空格'), icon: '␣', hint: t('选中的，或整页'), run: () => pages.spaceOut() };
		const pictures = { key: 'retainnote:web-pictures', label: t('把网络图片存到本页'), icon: '⇩', run: () => void pages.keepWebPictures() };
		const finding = { key: 'retainnote:replace', label: t('在全部页面里查找替换…'), icon: '⌕', hint: '⌘⇧F', run: () => findEverywhere() };
		// The functions at the foot of the left column, by name: what the author hid from it (自定义侧栏) is still here.
		const places = [
			{ key: 'retainnote:go-table', label: t('打开：全部页面'), icon: '▦', run: () => showView('table') },
			{ key: 'retainnote:go-drive', label: t('打开：资料库'), icon: '▢', run: () => showView('drive') },
			{ key: 'retainnote:go-apps', label: t('打开：小程序'), icon: '▣', run: () => showView('apps') },
			{ key: 'retainnote:go-inbox', label: t('打开：消息'), icon: '◔', run: () => inbox.set({ open: true }) },
			...(toReview.get().pages.length ? [{ key: 'retainnote:go-review', label: t('打开：待看'), icon: '◉', run: () => toReview.set({ open: true }) }] : []),
			{ key: 'retainnote:sidebar-custom', label: t('自定义侧栏…'), icon: '⚙', hint: t('左栏底部的图标：要哪些、什么顺序'), run: () => openCustom() },
		];
		const memory = { key: 'retainnote:memory', label: t('记忆'), icon: '◎', hint: t('AI 跨对话记住的东西，和夜里整理的建议'), run: () => openMemory() };
		return [...fromTemplates, ...places, finding, memory, ...(session.slug ? [pictures, spacing] : []), ...reading.commands(Boolean(session.slug)), theme, ...imports, ...plugin, ...fromApps, { key: 'retainnote:new-app', label: t('新建小程序…'), icon: '＋', run: () => miniApps.create() }];
	},
});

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
	const again = shellState.get().view === view;
	shell.dataset.view = view;
	shellState.set({ view });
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
	else if (chatId !== null) {
		if (chatId) chat.openChat(chatId);
		else chat.newChat();
	}
}

bindPageKeys(session, {
	find: () => quickFind.open(),
	go: (by) => pages.visited.step(by),
	findInArticle: () => (shell.dataset.view ?? 'editor') === 'editor' && findBar.open(),
	findEverywhere: () => {
		const view = editor.view();
		const selected = view && !view.state.selection.empty ? view.state.doc.textBetween(view.state.selection.from, view.state.selection.to, ' ') : '';
		findEverywhere(selected.includes('\n') ? '' : selected);
	},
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
	},
	showInitialArticleError,
);
// The page takes over from its picture once it looks the same: the article shown (a long one's first part; the rest
// comes in after), its files and backlinks listed, its outline drawn.
void Promise.race([opening, shown]).then(() => {
	const listed = Promise.all([filesListed, backlinksShown]).catch(() => {});
	void Promise.race([listed, new Promise((resolve) => window.setTimeout(resolve, 1000))]).then(() => {
		outline.draw();
		snapshot.ready();
	});
});
// The plugins get ready what will be wanted (RetainMol, loaded in the background), once the page has settled.
void opening.finally(() => retainnotePlugins.emit('retainnote/ready'));
// Started: not counted against the next start (safe-mode.ts); RetainNote.app, waiting for it, told (and the code that
// started kept as the last good version).
void opening.then(() => {
	startFinished();
	void tellStarted().catch(() => {});
}, () => {});
// The page put together: what page/early-watch.mjs waits for before it would offer to load it again.
document.documentElement.dataset.running = '';
