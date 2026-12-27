// The AI tab (a coding agent doing what it is asked, by itself, shown as it goes) and AI 问答, as Notion's: the AI tab's
// panel itself, moved whole into the middle, the conversations listed in the left column in place of the pages; back
// in the side when an article is shown again. What the AI changes in the article open is held while it works.
import { t } from '@blog/i18n/index.mjs';
import { aiFloatingBox } from '../ai/ai-float';
import { createAiPanel, type AiPanelHost } from '../ai/ai-panel';
import { createChatSplit } from './chat-split';
import { onFileAnnotation } from '../ai/panel/file-annotation';
import { answerDestination } from '../ai/panel/answer-note';
import { notePosition, revealNotePosition } from '../editor/annotation-positions';
import { keepText, keptText } from '../common/kept';
import { layoutMenu, type Layout } from '../common/layout-menu';
import { dismissToast, gathering, showToast, toasts } from '../common/toast';
import { attentionChanges, attentionContent, noticeDetail, withNotice, type AttentionNotice } from '../common/attention-notices';
import type { Conversation } from '@blog/agent-protocol/conversation.ts';
import { systemNotice } from '../common/system-notice';
import { watchChatLibrary, watchConversationList } from '../common/disk-events';
import { conversationSummary } from '../api/conversations';
import { sourceLinesOf } from '@blog/document/source-lines.ts';
import { goToLines } from './go-to-lines';
import { createNoteBeside } from './note-beside-chat';
import { createChatList } from '../shell/chat-list';
import { placeKey, placeOfKey } from '../shell/chat-shelf';
import { shell as shellStore } from '../shell/shell-state';
import { provideModels } from '../shell/dialogs/ask';
import { wroteJustNow } from '../state/writes';
import { reportOpenPage } from '../api/articles';
import type { ArticleSummary } from '../types';
import type { RetainNote } from './retainnote';
import type { answerWindows } from '../windows/retainnote-line';
import { APP_KEYS, comboCode } from '../common/shortcuts';

export function createAiChat(retainnote: RetainNote, { withArticlePictures, newPage, openArticleFile, pickNote }: { pickNote(): Promise<string | null>; withArticlePictures(markdown: string): Promise<string>; newPage(title: string, body: string): Promise<void>; openArticleFile?(slug: string, path: string): void }) {
	// Made before the parts it reaches (the right column asks at once whether its tab is shown): each read when used.
	const { shell } = retainnote;

	/** The changes on disk to the article open while the AI worked (its files), to be looked over once it is done. */
	let heldChanges: { slug: string; paths: Set<string> } | null = null;

	let aiArticles: { from: ArticleSummary[] | null; named: ArticleSummary[] } = { from: null, named: [] };
	const aiPane = shell.querySelector<HTMLElement>('#side-ai')!;
	/** What the AI is told of the article open: here, and in a window of its own (answerWindow). */
	const article = () => (retainnote.session.slug ? { slug: retainnote.session.slug, title: retainnote.title() } : null);
	const hasSelection = () => Boolean(retainnote.session.slug) && retainnote.editor.hasSelection();
	async function selection() {
		const slug = retainnote.session.slug;
		const marked = slug && hasSelection() ? retainnote.editor.markSelection() : null;
		if (!marked) return null;
		// The excerpt, before saving (which may draw the article again).
		const selected = retainnote.editor.selectedContent();
		if (!(await retainnote.session.flush()) || slug !== retainnote.session.slug) return null;
		const lines = sourceLinesOf(retainnote.session.current.source, marked);
		if (!lines || !selected?.text) return lines;
		return selected.wholeBlocks ? { ...lines, text: selected.text } : { ...lines, words: selected.text };
	}
	async function askNote(selected: boolean, panel: ReturnType<typeof createAiPanel> = aiPanel): Promise<void> {
		const note = article();
		if (!note) return;
		const conversation = panel.current();
		const excerpt = selected ? await selection() : null;
		if (selected && (!excerpt || panel.current() !== conversation)) {
			showToast(t('没能附上选中的内容，请重新选择后再试'), true);
			return;
		}
		if (panel === aiPanel && inWindow && windows) {
			windows.tell('ai-note', { article: note, selection: excerpt });
			return;
		}
		if (panel === aiPanel) showAi();
		panel.attachArticle(note, excerpt ?? undefined);
	}
	async function insert(markdown: string, slug = retainnote.session.slug): Promise<boolean> {
		if (!slug) return false;
		const view = retainnote.editor.view();
		if (slug !== retainnote.session.slug || !view) throw new Error(t('页面已切换，请重新选择插入位置'));
		const { doc, selection } = view.state;
		const taken = await withArticlePictures(markdown);
		if (slug !== retainnote.session.slug || view !== retainnote.editor.view() || doc !== view.state.doc || !selection.eq(view.state.selection))
			throw new Error(t('页面或光标位置已变化，请重新选择插入位置'));
		retainnote.editor.insertMarkdown(taken);
		if (view.state.doc.eq(doc)) throw new Error(t('页面内容没有变化，请检查插入位置'));
		return true;
	}
	function noteWritten(slug: string): void {
		void retainnote.articleList.load();
		if (retainnote.session.slug === slug) retainnote.session.changedOnDisk(['index.md']);
	}
	function runInTerminal(command: string): void {
		if (shell.dataset.view === 'chat' && !shellStore.get().chatManage) noteBeside.showTerminal();
		else retainnote.sidePanel.show('terminal');
		retainnote.terminal.run(command);
	}
	const host: AiPanelHost = {
		manageChats: () => manageChats({}),
		article,
		flushArticle: async () => !retainnote.session.hasUnsavedEdits() || retainnote.session.flush(),
		attachCurrentContext: (withSelection) => void askNote(withSelection && hasSelection()),
		noteAnchor() {
			const current = article();
			const view = retainnote.editor.view();
			const marked = retainnote.editor.markSelection();
			const selected = retainnote.editor.selectedContent();
			if (!view || !current || !selected?.text) return null;
			const lines = marked && sourceLinesOf(retainnote.session.current.source, marked);
			const position = notePosition(view);
			if (!position) return null;
			return { ...position, ...current, kind: 'note', text: selected.text, from: lines ? lines.start : 0, to: lines ? lines.end : 0 };
		},
		async showNoteAnchor(anchor) {
			const beside = shell.dataset.view === 'chat';
			if (beside) {
				if (!(await noteBeside.show(anchor.slug))) return false;
			} else retainnote.showView('editor');
			if (retainnote.session.slug !== anchor.slug) await retainnote.session.open(anchor.slug);
			if (retainnote.session.slug !== anchor.slug) return false;
			await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
			let view = retainnote.editor.view();
			if (view && revealNotePosition(view, anchor)) return true;
			// A windowed article may not have loaded these blocks yet.
			if (!anchor.from) return false;
			await goToLines(retainnote, anchor.slug, anchor.from, anchor.to, { beside });
			view = retainnote.editor.view();
			return Boolean(view && retainnote.session.slug === anchor.slug && revealNotePosition(view, anchor));
		},
		articles() {
			// The same list while the pages are (the panel's links drawn again only when they change).
			const listed = retainnote.articleList.articles();
			if (aiArticles.from !== listed) aiArticles = { from: listed, named: listed.map((entry) => ({ ...entry, title: entry.title || entry.slug })) };
			return aiArticles.named;
		},
		openArticle(slug) {
			// In AI 问答: beside the conversation, which stays (as the page: the conversation would go to the side).
			if (shell.dataset.view === 'chat') return void noteBeside.show(slug);
			retainnote.showView('editor');
			void retainnote.session.open(slug);
		},
		newPage: (title, body) => newPage(title, body),
		openLines(slug, from, to) {
			if (shell.dataset.view === 'chat') return void noteBeside.show(slug).then(opened => {
				if (opened) return goToLines(retainnote, slug, from, to, { beside: true });
			});
			void goToLines(retainnote, slug, from, to);
		},
		...(openArticleFile ? { openArticleFile } : {}),
		toast: (message, action) => showToast(message, action ? { action } : false),
		untoast() {
			const shown = toasts.get().shown;
			if (shown?.action) dismissToast(shown.round);
		},
		runInTerminal,
		insert,
		noteWritten,
		// ⤢ / ⤡: the panel whole in the middle (AI 问答), or back where it was (in the side, or floating).
		openWhole: () => retainnote.showView('chat'),
		closeWhole: () => retainnote.showEditor(),
		// 显示方式, as Notion's: in the side, floating over the RetainNote, or whole (全屏, AI 问答).
		layout(anchor, now) {
			layoutMenu(anchor, now.full ? 'full' : mode, (layout) => place(layout, now));
		},
		place: (layout, now) => place(layout, now),
		followed(id) {
			split.primaryChanged(id);
			chatList.select(id);
			if (shell.dataset.view === 'chat' && !shellStore.get().chatManage) noteBeside.follow(true, id);
			// One from the list (opened from there): it is listed; others (another's 另开, one begun) read anew.
			if (!chatList.entry(id)) void chatList.refresh();
			if (shell.dataset.view === 'chat') showChatAddress(id);
		},
		listed: (id) => chatList.entry(id),
		changed: () => void chatList.refresh(),
		// What it changed in the article open, held while it worked: looked over now, all at once.
		turnOver: () => queueMicrotask(lookOverHeld),
		attention: (what) => wanted(what),
	};
	const aiPanel = createAiPanel(aiPane, host);
	const noteBeside = createNoteBeside({
		shell,
		pickNote,
		title: slug => (retainnote.session.slug === slug ? retainnote.title() : retainnote.articleList.articles().find(entry => entry.slug === slug)?.title) || slug,
		lendTerminal: lent => retainnote.sidePanel.lend('terminal', lent),
		open: async slug => {
			await retainnote.session.open(slug);
			return retainnote.session.slug === slug;
		},
		showPage: () => retainnote.showView('editor'),
		store: aiPanel.store,
		showSidePanel: () => retainnote.sidePanel.open(),
	});
	function updateCurrentContext(): void {
		const currentArticle = article();
		const selected = currentArticle ? retainnote.editor.selectedContent()?.text ?? '' : '';
		const marked = selected ? retainnote.editor.markSelection() : null;
		const lines = marked ? sourceLinesOf(retainnote.session.current.source, marked) : null;
		aiPanel.currentContext(currentArticle, selected, lines ? { start: lines.start, end: lines.end } : null);
		split.panel()?.currentContext(currentArticle, selected, lines ? { start: lines.start, end: lines.end } : null);
		reportOpen(currentArticle?.slug ?? null, lines && selected ? { start: lines.start, end: lines.end, text: selected } : null);
	}
	/**
	 * The page open and the lines selected, said to the server when they change (a moment after): an AI asks it there
	 * (/pages/open), to know what 「当前」「这篇」 is without the chip clicked.
	 */
	let reported = '';
	let reportTimer = 0;
	function reportOpen(slug: string | null, selected: { start: number; end: number; text: string } | null): void {
		const now = JSON.stringify([slug, selected]);
		window.clearTimeout(reportTimer);
		if (now === reported) return;
		reportTimer = window.setTimeout(() => {
			reported = now;
			void reportOpenPage(slug, selected).catch(() => {
				reported = '';
			});
		}, 300);
	}
	let selectionUpdate = 0;
	function selectionChanged(): void {
		// Wait for the editor transaction and avoid lining up Markdown on every mouse move during a drag.
		window.clearTimeout(selectionUpdate);
		selectionUpdate = window.setTimeout(updateCurrentContext, 100);
	}
	let contextTracking = false;
	function startContextTracking(): void {
		if (contextTracking) return;
		contextTracking = true;
		retainnote.session.subscribe(updateCurrentContext);
		// Restored tabs may precede the page list on a reload. Follow title changes even behind a preview.
		retainnote.articleList.follow(() => {
			if (shell.dataset.workbenchTool) noteBeside.draw();
		});
		updateCurrentContext();
	}
	/**
	 * The open article's title is known now (it is shown, or renamed): the session tells of a new article (its slug)
	 * before main.ts has its title, and nothing after; without this the chip above the input kept the title of the
	 * article open before.
	 */
	function titleChanged(): void {
		if (noteBeside.showing()) noteBeside.draw();
		if (contextTracking) updateCurrentContext();
	}
	// 设置 › AI: a service saved there for the AI chosen here, a conversation begun with it.
	provideModels(aiPanel.models);

	/**
	 * The AI wants the author (it waits for leave, or is done) while its panel is out of sight (another tab, the panel
	 * shut, the window behind another): a dot on its tab and in the window's title, and a message to go to it (tell);
	 * all gone once the panel is in sight.
	 */
	let calledFor = '';
	const aiTab = () => document.getElementById('side-tab-ai');
	function inSight(): boolean {
		return !aiPane.hidden && aiPane.getClientRects().length > 0 && document.visibilityState === 'visible' && document.hasFocus();
	}
	function wanted(what: { kind: 'asking' | 'done'; title: string } | null): void {
		if (!what || inSight()) return;
		const said = `${what.kind}:${what.title}`;
		if (said === calledFor) return;
		calledFor = said;
		aiTab()?.setAttribute('data-attention', what.kind);
		if (!document.title.startsWith('● ')) document.title = `● ${document.title}`;
		const id = aiPanel.current();
		const name = (id && chatList.entry(id)?.title) || (what.kind === 'done' ? what.title : '') || t('新对话');
		tell({ id: id ?? '', kind: what.kind, detail: noticeDetail(what.title), name });
	}

	/**
	 * A conversation wanting the author, said in a toast (with those said while it shows: one toast naming them, each to
	 * go to; common/attention-notices.ts); with the window behind another app's (or shut), the Mac's own notification
	 * too, in RetainNote.app. The same turn heard twice (the panel's own word, then the list's reading) is said once.
	 */
	const ATTENTION = 'ai-attention';
	let notices: { round: number; list: AttentionNotice[] } | null = null;
	const toldAt = new Map<string, number>();
	function tell(notice: AttentionNotice): void {
		const key = `${notice.kind}:${notice.id}`;
		const now = Date.now();
		if (notice.id && now - (toldAt.get(key) ?? 0) < 10_000) return;
		toldAt.set(key, now);
		const showing = gathering(ATTENTION);
		const list = showing && notices?.round === showing.round ? withNotice(notices.list, notice) : [notice];
		const { message, error, named, more } = attentionContent(list);
		const latest = list.at(-1)!;
		showToast(message, {
			error,
			merge: ATTENTION,
			...(named.length ? {} : { action: { label: t('去看看'), run: () => goToChat(latest.id) } }),
			links: [...named.map((each) => ({ label: each.name, run: () => goToChat(each.id) })), ...(more ? [{ label: t('其余 {count} 个…', { count: more }), run: () => manageChats({}) }] : [])],
		});
		notices = { round: gathering(ATTENTION)?.round ?? -1, list };
		if (!document.hasFocus()) systemNotice(notice.kind === 'asking' ? t('AI 在等你') : notice.kind === 'failed' ? t('AI 出错了') : t('AI 做完了'), notice.kind === 'asking' ? notice.detail : notice.name);
	}

	/** A conversation of a toast gone to: the panel's own, the panel shown; another, in the panel where it is. */
	function goToChat(id: string): void {
		if (!id || id === aiPanel.current()) return showAi();
		if (inWindow || shell.dataset.view === 'chat') return openChat(id);
		showAi();
		void aiPanel.open(id).then(() => aiPanel.focus());
	}

	/**
	 * The other conversations (not the panel's: it says its own, `wanted`), as the list reads how each is (chat-list.ts,
	 * every few seconds while one works): one that came to want the author said too, so that several finishing together
	 * are one toast naming them.
	 */
	let listedBefore: Conversation[] | null = null;
	shellStore.subscribe(() => {
		const listed = shellStore.get().chats;
		if (listed === listedBefore) return;
		const before = listedBefore;
		listedBefore = listed;
		if (!before || !listed) return;
		for (const notice of attentionChanges(before, listed)) {
			if (notice.id !== aiPanel.current() && notice.id !== shellStore.get().chatSplit) tell(notice);
		}
	});
	function seen(): void {
		if (!inSight() || !calledFor) return;
		calledFor = '';
		aiTab()?.removeAttribute('data-attention');
		if (document.title.startsWith('● ')) document.title = document.title.slice(2);
	}
	new IntersectionObserver(seen).observe(aiPane);
	window.addEventListener('focus', seen);
	document.addEventListener('visibilitychange', seen);

	/** What the AI changed in the article open while it worked, looked over now, all at once. */
	function lookOverHeld(): void {
		if (aiPanel.working() || workingInWindow || split.panel()?.working()) return;
		const held = heldChanges;
		heldChanges = null;
		if (held && held.slug === retainnote.session.slug) retainnote.session.changedOnDisk([...held.paths], { lookOver: true });
	}
	const aiPaneHome = { parent: aiPane.parentElement!, next: aiPane.nextSibling };

	/** Where the panel is when not whole in the middle: in the right column, or floating over the RetainNote. Kept. */
	type Mode = 'side' | 'float';
	const MODE = 'retainnote.ai.mode';
	let mode: Mode = keptText(MODE) === 'float' ? 'float' : 'side';
	const floatBox = shell.querySelector<HTMLElement>('#ai-float')!;
	const floating = aiFloatingBox(floatBox, () => aiPane.querySelector<HTMLElement>('.ai-toolbar'));

	/** The AI is in a window of its own (新窗口): not shown here meanwhile; back where it was once that window shuts. */
	let inWindow = false;
	/** The AI in its window is at work: what it changes in the article open is held here, as it is for the one here. */
	let workingInWindow = false;
	let windows: ReturnType<typeof answerWindows> | null = null;
	onFileAnnotation(file => {
		if (inWindow && windows) return windows.tell('ai-file-annotation', { file });
		showAi();
		void aiPanel.annotateFile(file);
	});
	let windowOpened: (kind: string) => Promise<boolean> = async () => false;

	function hideHere(): void {
		floatBox.hidden = true;
		aiPane.classList.remove('is-floating');
		aiPanel.setFloating(false);
		retainnote.sidePanel.lend('ai', true);
		aiPane.hidden = true;
	}

	/** 新窗口: the AI in a window of the computer's own (beside the editor, on another screen), with this conversation. */
	async function popOut(): Promise<void> {
		const opening = windowOpened('ai');
		window.open('/retainnote/window?ai=1&w=460&h=780&title=AI', 'retainnote-ai', 'popup,width=460,height=780');
		if (!(await opening)) return showToast(t('没能打开新窗口（浏览器拦下了弹出窗口？）'), true);
		inWindow = true;
		if (shell.dataset.view === 'chat') retainnote.showEditor();
		else hideHere();
	}

	/** The panel put where its mode says (not while whole in the middle): its tab lent by the right column when it floats. */
	function home(): void {
		if (inWindow) return hideHere();
		if (mode === 'float') {
			if (aiPane.parentElement !== floatBox) floatBox.prepend(aiPane);
			aiPane.hidden = false;
			aiPane.classList.add('is-floating');
			aiPanel.setFloating(true);
			floating.place();
			floatBox.hidden = false;
			retainnote.sidePanel.lend('ai', true);
		} else {
			floatBox.hidden = true;
			aiPane.classList.remove('is-floating');
			aiPanel.setFloating(false);
			if (aiPane.parentElement !== aiPaneHome.parent) aiPaneHome.parent.insertBefore(aiPane, aiPaneHome.next);
			retainnote.sidePanel.lend('ai', false);
		}
	}

	/** 显示方式's `layout` chosen: whole in the middle, a window of its own, or in the side or floating. */
	function place(layout: Layout, { full, whole }: { full: boolean; whole(): void }): void {
		if (layout === 'full') {
			if (!full) whole();
		} else if (layout === 'window') void popOut();
		else setMode(layout);
	}

	function setMode(next: Mode): void {
		mode = next;
		keepText(MODE, next);
		// Whole in the middle: back to the article, where it goes as asked.
		if (shell.dataset.view === 'chat') retainnote.showEditor();
		else home();
		if (next === 'side') retainnote.sidePanel.show('ai');
		aiPanel.focus();
	}

	/** The AI panel shown where it is (asked for by a 小程序, a command): its tab, or the floating box as it is. */
	function showAi(): void {
		if (inWindow) return;
		if (mode === 'side' || shell.dataset.view === 'chat') retainnote.sidePanel.show('ai');
		else home();
	}

	/** What the AI in a window of its own asks (windows/window-main.ts): what it is told here, and to come back. */
	async function answerWindow(method: string, args: unknown[]): Promise<unknown> {
		switch (method) {
			case 'ai.state':
				return { article: article(), articles: aiPanelArticles(), conversation: aiPanel.current() };
			case 'ai.insert':
				return insert(String(args[0] ?? ''), typeof args[1] === 'string' ? args[1] : retainnote.session.slug);
			case 'ai.flushArticle':
				return !retainnote.session.hasUnsavedEdits() || retainnote.session.flush();
			case 'ai.noteWritten':
				noteWritten(String(args[0] ?? ''));
				return true;
			case 'ai.openArticle':
				retainnote.showView('editor');
				await retainnote.session.open(String(args[0] ?? ''));
				return true;
			case 'ai.runInTerminal':
				runInTerminal(String(args[0] ?? ''));
				return true;
			// At work there, or its turn over: what it changed held meanwhile, then looked over all at once.
			case 'ai.working':
				workingInWindow = Boolean(args[0]);
				if (!workingInWindow) lookOverHeld();
				return true;
			case 'ai.dock': {
				inWindow = false;
				const [where, conversation] = args;
				if (typeof conversation === 'string' && conversation) await aiPanel.open(conversation);
				if (where === 'full') retainnote.showView('chat');
				else setMode(where === 'float' ? 'float' : 'side');
				return true;
			}
			default:
				throw new Error(t('RetainNote 不认识 {method}', { method }));
		}
	}

	/** The articles as the AI is told them (the same list while the pages are). */
	function aiPanelArticles() {
		const listed = retainnote.articleList.articles();
		if (aiArticles.from !== listed) aiArticles = { from: listed, named: listed.map((entry) => ({ ...entry, title: entry.title || entry.slug })) };
		return aiArticles.named;
	}
	const chatView = shell.querySelector<HTMLElement>('#chat-view')!;
	const split = createChatSplit(chatView, aiPanel, host, {
		reveal() {
			manageChats(null);
			if (shell.dataset.view !== 'chat') retainnote.showView('chat');
		},
		open: openChat,
		attach: (panel, selected) => void askNote(selected && hasSelection(), panel),
		context: updateCurrentContext,
	});
	const chatList = createChatList({
		removed(id) {
			split.removed(id);
			if (aiPanel.current() === id) void openLatestChat();
		},
		renamed(id, title) {
			aiPanel.renamed(id, title);
			split.panel()?.renamed(id, title);
		},
		toast: (message) => showToast(message),
	});
	void chatList.refresh();
	// The folders changed elsewhere (the AI that files them, another window): listed anew.
	watchChatLibrary(() => void chatList.refreshLibrary());
	// The conversations changed, here or on another device (begun, renamed, deleted): listed anew; the one shown deleted
	// elsewhere, said so and another shown in its place (not left as if it could be gone on with).
	watchConversationList(() => void chatList.refresh().then(() => lookForGone()));
	let looking = false;
	async function lookForGone(): Promise<void> {
		const shown = aiPanel.current();
		if (!shown || chatList.entry(shown) || looking) return;
		looking = true;
		try {
			// Not listed: one begun and not yet spoken in is not, and is there; asked, the server says whether it is.
			await conversationSummary(shown);
		} catch (error) {
			if (aiPanel.current() === shown && (error as { status?: number }).status === 404) {
				showToast(t('这个对话在别处删掉了'));
				if (shell.dataset.view === 'chat') await openLatestChat();
				else await aiPanel.newChat();
			}
		} finally {
			looking = false;
		}
	}

	/**
	 * The conversation shown in the address (?chat=…), to be shown again on reload; and 对话管理 while it is open
	 * (?chats=manage, at a folder &folder=<id>, or one of the lists above them &list=recent|attention|archived).
	 */
	function showChatAddress(id: string | null): void {
		const url = new URL(window.location.href);
		// `item` is an initial destination. Do not carry it along to other conversations on reload.
		if (url.searchParams.has('chat')) url.searchParams.delete('item');
		const managing = shell.dataset.view === 'chat' ? shellStore.get().chatManage : null;
		if (shell.dataset.view === 'chat') url.searchParams.set('chat', id ?? '');
		else url.searchParams.delete('chat');
		for (const key of ['chats', 'folder', 'list']) url.searchParams.delete(key);
		if (managing) {
			url.searchParams.set('chats', 'manage');
			const place = placeOfKey(managing.place);
			if (place?.kind === 'folder') url.searchParams.set('folder', place.id);
			else if (place && place.kind !== 'root') url.searchParams.set('list', place.kind);
		}
		history.replaceState(null, '', url);
	}

	/** 对话管理's place as an address gives it (null: the address does not open it). */
	function managedFromAddress(address: URLSearchParams): string | null {
		if (address.get('chats') !== 'manage') return null;
		const folder = address.get('folder');
		const list = address.get('list');
		if (folder) return placeKey({ kind: 'folder', id: folder });
		return placeOfKey(list)?.kind === list ? list : 'root';
	}

	/** Where 对话管理 was last (opened again there). */
	let lastManaged = 'root';
	const managerView = shell.querySelector<HTMLElement>('#chat-manager');
	/** AI 问答's middle: the conversation, or 对话管理 in its place. */
	function placeChatViews(): void {
		const chatting = shell.dataset.view === 'chat';
		const managing = chatting && Boolean(shellStore.get().chatManage);
		chatView.hidden = !chatting || managing;
		noteBeside.follow(chatting && !managing, aiPanel.current());
		if (managerView) managerView.hidden = !managing;
	}

	/**
	 * 对话管理 opened (in AI 问答: the conversation set aside meanwhile), at `place` (none: where it was last), finding
	 * `query`, `select` (a row's key) chosen; null: closed, the conversation back.
	 */
	function manageChats(to: { place?: string; query?: string; select?: string } | null): void {
		if (!to) {
			if (!shellStore.get().chatManage) return;
			shellStore.set({ chatManage: null });
			placeChatViews();
			showChatAddress(aiPanel.current());
			return;
		}
		const place = to.place ?? shellStore.get().chatManage?.place ?? lastManaged;
		lastManaged = place;
		shellStore.set({ chatManage: { place, ...(to.query ? { query: to.query } : {}), ...(to.select ? { select: to.select } : {}), asked: Date.now() } });
		if (shell.dataset.view !== 'chat') retainnote.showView('chat');
		placeChatViews();
		showChatAddress(aiPanel.current());
	}
	// ⌘⇧O (Ctrl+Shift+O elsewhere): 对话管理 opened, or closed again (by its key, not the letter a layout makes of it).
	document.addEventListener('keydown', (event) => {
		if (event.defaultPrevented || event.isComposing || !(event.metaKey || event.ctrlKey) || !event.shiftKey || event.altKey || event.code !== comboCode(APP_KEYS.manageChats)) return;
		event.preventDefault();
		if (shellStore.get().chatManage && shell.dataset.view === 'chat') manageChats(null);
		else manageChats({});
	});

	/** AI 问答 with the conversation `id` (`quiet`: from the address of a reload: a new one, unsaid, if it is gone). */
	function openChat(id: string, quiet = false, item?: string): void {
		manageChats(null);
		retainnote.showView('chat');
		void aiPanel.open(id, { quiet: quiet && !item, item }).then(() => aiPanel.focus());
	}

	// Written answers link back to a specific message. Keep the editor and its unsaved work alive.
	shell.addEventListener('click', (event) => {
		if (event.defaultPrevented || event.shiftKey || event.button !== 0) return;
		const link = (event.target as Element | null)?.closest?.('.ProseMirror a[href]');
		const target = link && answerDestination(link.getAttribute('href') ?? '');
		if (!target) return;
		event.preventDefault();
		openChat(target.chat, false, target.item);
	});

	/**
	 * AI 问答 with a new conversation (listed and in the address once begun: `followed`); with 对话管理 open at a folder,
	 * in that folder.
	 */
	function newChat(): void {
		const managed = shell.dataset.view === 'chat' ? placeOfKey(shellStore.get().chatManage?.place) : null;
		const folder = managed?.kind === 'folder' && shellStore.get().chatLibrary?.folders.some((each) => each.id === managed.id && !each.archived) ? managed.id : null;
		if (folder) return void newChatIn(folder);
		manageChats(null);
		retainnote.showView('chat');
		void aiPanel.newChat();
		aiPanel.focus();
	}

	/** AI 问答 with a new conversation, put in `folder` at once (listed there once something is said in it). */
	async function newChatIn(folder: string): Promise<void> {
		manageChats(null);
		retainnote.showView('chat');
		const begun = aiPanel.newChat();
		aiPanel.focus();
		const id = await begun;
		if (id) await chatList.place([id], { folder });
	}

	/**
	 * The AI panel whole in the middle (AI 问答), moved there from the side and lent by it, or back where it was; the
	 * left column lists the conversations meanwhile.
	 */
	function showChat(on: boolean): void {
		const there = chatView.contains(aiPane);
		if (!on && shellStore.get().chatManage) shellStore.set({ chatManage: null });
		placeChatViews();
		if (on && !there) {
			floatBox.hidden = true;
			aiPane.classList.remove('is-floating');
			aiPanel.setFloating(false);
			chatView.append(aiPane);
			retainnote.sidePanel.lend('ai', true);
			// Give the conversations and their tools the room. The global panel keeps its tab and saved layout.
			retainnote.sidePanel.fold(true);
			aiPanel.setFull(true);
		} else if (!on && there) {
			aiPanel.setFull(false);
			home();
			retainnote.sidePanel.fold(false);
		}
		const shown = on ? aiPanel.current() : null;
		chatList.select(shown);
		showChatAddress(shown);
		// Read anew as AI 问答 is come to; not at each conversation opened in it (the list read whole, every one of chats/).
		if (on && !there) void chatList.refresh();
	}

	/** AI 问答 with the conversation spoken in last; a new one when there is none. */
	async function openLatestChat(): Promise<void> {
		const latest = await chatList.latest();
		if (latest) openChat(latest);
		else newChat();
	}

	/**
	 * A change on disk to the article open, while the AI is at work writing it bit by bit: held, to be looked over once
	 * its turn is over (turnOver), not at each bit. Whether it was held.
	 */
	function hold(change: { slug: string; paths: string[] }): boolean {
		if (!(aiPanel.working() || workingInWindow || split.panel()?.working()) || !retainnote.session.slug) return false;
		// The author's own save, the AI at work meanwhile: not the AI's (the session sees it is what it saved).
		if (wroteJustNow()) return false;
		if (!heldChanges || heldChanges.slug !== retainnote.session.slug) {
			heldChanges = { slug: retainnote.session.slug, paths: new Set() };
			showToast(t('AI 在改这一页，做完后一起给你过目'));
		}
		for (const path of change.paths) heldChanges.paths.add(path);
		return true;
	}

	return {
		aiPanel,
		startContextTracking,
		titleChanged,
		selectionChanged,
		chatList,
		openChat,
		/** The conversation `id` read ahead, to be shown at once if it is opened (the pointer resting on it in the list). */
		prefetchChat: (id: string) => aiPanel.prefetch(id),
		openLatestChat,
		newChat,
		newChatIn,
		manageChats,
		managedFromAddress,
		showChat,
		/** A note beside the conversation (AI 问答), and whether one is. */
		noteBeside,
		/** The right corner's button, here: the page's side panel shut when it was opened from the tools, else the tools. */
		toggleTools: () => (shellStore.get().panelOpen ? retainnote.sidePanel.close() : noteBeside.toggle()),
		hold,
		showAi,
		attachText(text: string): void {
			if (inWindow && windows) {
				windows.tell('ai-paste', { text });
				return;
			}
			showAi();
			aiPanel.attach(text);
		},
		askNote,
		answerWindow,
		/** The line to the windows of their own: the AI's window shut, the AI is back here where it was. */
		windows(line: ReturnType<typeof answerWindows>, opened: (kind: string) => Promise<boolean>): void {
			windows = line;
			windowOpened = opened;
			line.heard(({ what, kind }) => {
				if (kind !== 'ai' || what !== 'bye') return;
				if (workingInWindow) {
					workingInWindow = false;
					lookOverHeld();
				}
				if (!inWindow) return;
				inWindow = false;
				if (shell.dataset.view !== 'chat') home();
			});
		},
		/** Where it was left (floating), once the right column is there to lend its tab. */
		restoreLayout: () => mode === 'float' && shell.dataset.view !== 'chat' && home(),
	};
}
