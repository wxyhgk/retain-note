import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { retainnoteRoot } from '../common/page-errors';

import { t } from '@blog/i18n/index.mjs';
import { appServer, keepNote, listMiniApps, reportAppError } from '../api/client';
import { packageFrame } from '../panels/package-frame';
import { trackAppView } from '../api/apps';
import { createAiPanel } from '../ai/ai-panel';
import type { SplitFrame } from '../wiring/chat-split';
import { useChatPreviews } from '../plugins';
import { startWindowMods } from './window-mods';
import type { ArticleRef, NoteSelection } from '../ai/panel/panel-types';
import { layoutMenu, type Layout } from '../common/layout-menu';
import { showToast } from '../common/toast';
import { ContextMenu } from '../shell/ContextMenu';
import { Dialogs } from '../shell/dialogs/Dialogs';
import { provideModels } from '../shell/dialogs/ask';
import { Toast } from '../shell/Toast';
import { bridgeError, retainnoteLine } from './retainnote-line';
import { followTheme } from '../common/theme';
import { followTextSize } from '../common/text-size';
import { followAppearance } from '../common/appearance';
import { followPrefs } from '../common/shared-prefs';
import { followDrafts } from '../common/chat-drafts';
import { desktopBridge } from '../common/desktop-bridge';

/**
 * A window of its own (page/render.tsx renderRetainNoteWindow, 显示方式 › 新窗口): a 小程序 (`?app=<id>&at=<its page>`) or the AI (`?ai`),
 * out of the RetainNote's window. What only the RetainNote can do is asked of it (retainnote-line.ts); 放回 RetainNote puts it back.
 */
const body = document.querySelector<HTMLElement>('#window-body')!;
// Menus, messages and dialogs as the RetainNote draws them.
flushSync(() =>
	retainnoteRoot(document.querySelector<HTMLElement>('#ui-layer')!, 'window #ui-layer').render(
		createElement('div', null, createElement(Dialogs), createElement(ContextMenu), createElement(Toast)),
	),
);

/** The light or dark the RetainNote was put in (kept by it in localStorage), or the system's, followed here. */
followTheme();
followTextSize();
followAppearance();
// What follows the author from device to device: the starred models, the left column, the unsent words.
followPrefs();
followDrafts();

const asked = new URLSearchParams(location.search);
const appId = asked.get('app');
if (appId) void appWindow(appId, asked.get('at') ?? '');
else if (asked.has('ai') && asked.has('split')) {
	const frame = window.frameElement as SplitFrame | null;
	frame?.connectChat?.((host, previews) => {
		useChatPreviews(previews);
		// The block styles belong to the same plugin registry as the borrowed renderers.
		void previews.ready.then(() => {
			for (const style of frame.ownerDocument.head.querySelectorAll('style[data-plugin-style], style[data-plugin-theme]')) {
				document.head.append(style.cloneNode(true));
			}
		});
		const pane = document.createElement('section');
		pane.className = 'ai-pane';
		body.append(pane);
		const panel = createAiPanel(pane, host);
		provideModels(panel.models);
		return panel;
	});
}
else if (asked.has('ai')) aiWindow();
else body.append(note(t('不知道要打开什么')));

function note(text: string): HTMLElement {
	const element = document.createElement('p');
	element.className = 'window-note';
	element.textContent = text;
	return element;
}

/**
 * This window shut (put back into the RetainNote). WebKit lets a page shut only a window it opened itself: in the Mac app,
 * whose window this is, the page asks RetainNote.app to (retainnote-action://close).
 */
function shutWindow(): void {
	// The Mac app's window (Tauri's): WebKit takes window.close() as done (window.closed turns true) without the window
	// shutting, so it is not asked so; RetainNote.app shuts it seeing this title (or, failing that, going to retainnote-action://close).
	const desktop = desktopBridge();
	if (desktop?.platform === 'electron') {
		void desktop.electron.window.close();
		return;
	}
	if (desktop?.platform === 'tauri') {
		tell('关窗：改标题请 RetainNote.app 关'); // i18n-ignore: developer log
		document.title = 'retainnote:close';
		window.setTimeout(() => {
			tell('关窗：标题没关掉，跳到 retainnote-action://close'); // i18n-ignore: developer log
			location.href = 'retainnote-action://close';
		}, 600);
		return;
	}
	// A popup the RetainNote opened (in a browser): shut at once.
	window.close();
}

/** What happened in this window, kept in the blog's .retainnote-cache/retainnote-notes.log (to find out why something did not work). */
function tell(what: string): void {
	const platform = desktopBridge()?.platform;
	void keepNote(`[独立窗口 ${location.search}] ${what}（${navigator.userAgent}${platform ? '，' + platform : ''}）`).catch(() => {}); // i18n-ignore: developer log
}

/** 显示方式 in a window of its own: back into the RetainNote, shown there so (侧栏, 悬浮, 全屏); or this window, as it is. */
function dockMenu(anchor: HTMLElement, back: (where: Exclude<Layout, 'window'>) => Promise<unknown>): void {
	layoutMenu(anchor, 'window', (where) => {
		if (where === 'window') return;
		tell(`显示方式：选了 ${where}`); // i18n-ignore: developer log
		void back(where).then(
			() => {
				tell(`显示方式：RetainNote 已经放回 ${where}`); // i18n-ignore: developer log
				shutWindow();
			},
			(error: unknown) => {
				tell(`显示方式：RetainNote 没能放回：${error instanceof Error ? error.message : String(error)}`); // i18n-ignore: developer log
				showToast(error instanceof Error ? error.message : String(error), true);
			},
		);
	});
}

function barButton(text: string, title: string, run: () => void): HTMLButtonElement {
	const button = document.createElement('button');
	button.type = 'button';
	button.textContent = text;
	button.title = title;
	button.addEventListener('click', run);
	return button;
}

/** A 小程序 in this window: its page in a frame, its `retainnote` calls asked of the RetainNote. */
async function appWindow(id: string, at: string): Promise<void> {
	const line = retainnoteLine(`app:${id}`);
	const app = (await listMiniApps().catch(() => [])).find((candidate) => candidate.id === id);
	if (!app || app.problem) {
		body.append(note(app?.problem ?? t('没有小程序「{id}」', { id })));
		return;
	}
	document.title = `${app.icon} ${app.name}`;
	const home = `/retainnote-apps/${encodeURIComponent(app.id)}/`;
	const bar = document.createElement('header');
	bar.className = 'window-bar';
	const title = document.createElement('span');
	title.className = 'window-title';
	title.textContent = `${app.icon} ${app.name}`;
	const errors: string[] = [];
	const badge = barButton('', t('出错了'), () => showToast(errors.at(-1) ?? '', true));
	badge.className = 'window-errors';
	badge.hidden = true;
	const frame = document.createElement('iframe');
	frame.className = 'window-frame';
	frame.addEventListener('load', () => frame.classList.add('is-loaded'));
	frame.title = app.name;
	if (app.kind !== 'package') frame.setAttribute('allow', 'clipboard-read; clipboard-write; fullscreen');
	let port: MessagePort | null = null;
	let packaged: ReturnType<typeof packageFrame> | null = null;
	let stopTracking: (() => void) | null = null;
	const disconnect = () => {
		packaged?.dispose();
		packaged = null;
		port?.close();
		port = null;
		stopTracking?.();
		stopTracking = null;
	};
	const isAppPage = () => {
		try {
			return frame.contentWindow?.location.pathname.startsWith(home) ?? false;
		} catch {
			return false;
		}
	};
	frame.addEventListener('load', () => {
		if (app.kind === 'package') return;
		if (!isAppPage()) disconnect();
	});
	const reload = barButton('↻', t('重新加载（改了它的代码之后）'), () => {
		errors.length = 0;
		badge.hidden = true;
		if (packaged) {
			void packaged.load();
			return;
		}
		disconnect();
		frame.src = `${home}?${Date.now()}`;
	});
	// 显示方式, as in the RetainNote: back into it, shown there as chosen, at the page it is at here.
	const layout = barButton('⧉', t('显示方式：放回 RetainNote 的侧栏、悬浮、全屏'), () =>
		dockMenu(layout, (where) => {
			let here = '';
			try {
				const shown = frame.contentWindow?.location;
				here = shown ? shown.pathname + shown.search + shown.hash : '';
			} catch {
				// Not the app's own page: back at its own.
			}
			return line.call('app.dock', id, where === 'full' ? 'page' : where, here);
		}),
	);
	layout.className = 'window-layout';
	layout.setAttribute('aria-label', t('显示方式'));
	bar.append(title, badge, reload, layout);
	body.append(bar, frame);

	const theme = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
	addEventListener('message', (event) => {
		if (app.kind === 'package') return;
		const data = event.data as { kind?: unknown; type?: unknown; message?: unknown } | null;
		if (event.source !== frame.contentWindow || data?.kind !== 'retainnote-app') return;
		if (data.type === 'error') {
			const message = String(data.message ?? '');
			reportAppError(app.id, message);
			errors.push(message);
			badge.hidden = false;
			badge.textContent = `● ${errors.length}`;
			return;
		}
		// Only to the app's own page: one it went to elsewhere gets nothing of the RetainNote.
		if (data.type !== 'ready' || !isAppPage()) return;
		disconnect();
		const channel = new MessageChannel();
		channel.port1.onmessage = (message: MessageEvent) => {
			const call = message.data as { type?: unknown; id?: unknown; method?: unknown; args?: unknown } | null;
			if (call?.type !== 'call') return;
			const reply = (more: Record<string, unknown>) => channel.port1.postMessage({ type: 'answer', id: call.id, ...more });
			line.call('app.call', id, String(call.method), Array.isArray(call.args) ? call.args : []).then(
				(result) => reply({ result }),
				(error: unknown) => reply(bridgeError(error)),
			);
		};
		frame.contentWindow?.postMessage({ kind: 'retainnote-app', type: 'port', theme: theme() }, '*', [channel.port2]);
		port = channel.port1;
		stopTracking = trackAppView(app.id, frame);
	});
	line.on((event) => {
		if (event === 'notes-changed') port?.postMessage({ type: 'notes-changed' });
	});
	new MutationObserver(() => port?.postMessage({ type: 'theme', theme: theme() })).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
	// A project app: its own development server, started if it is not.
	if (app.kind === 'project') await appServer(app.id, 'start').catch(() => null);
	if (app.kind === 'package') {
		packaged = packageFrame(frame, app.id, {
			call: (method, args) => line.call('app.call', id, method, args),
			error: (error) => {
				reportAppError(app.id, bridgeError(error).error);
				errors.push(bridgeError(error).error);
				badge.hidden = false;
				badge.textContent = `● ${errors.length}`;
			},
		});
		void packaged.load();
	} else frame.src = at.startsWith(home) ? at : home;
}

type AiState = { article: { slug: string; title: string } | null; articles: ReturnType<Parameters<typeof createAiPanel>[1]['articles']>; conversation: string | null };

/** The AI in this window: the panel as the RetainNote has it; what it knows of the article open, asked of the RetainNote. */
function aiWindow(): void {
	const line = retainnoteLine('ai');
	document.title = t('AI · RetainNote');
	const pane = document.createElement('section');
	pane.className = 'ai-pane';
	body.append(pane);
	let state: AiState = { article: null, articles: [], conversation: null };
	const said = (error: unknown) => showToast(error instanceof Error ? error.message : String(error), true);
	const panel = createAiPanel(pane, {
		article: () => state.article,
		// The article open in the RetainNote, attached here (its chip clicked); what is selected there is not known here.
		attachCurrentContext() {
			if (state.article) panel.attachArticle(state.article);
		},
		articles: () => state.articles,
		openArticle: (slug) => void line.call('ai.openArticle', slug).catch(said),
		toast: (message, action) => showToast(message, action ? { action } : false),
		runInTerminal: (command) => void line.call('ai.runInTerminal', command).catch(said),
		insert(markdown) {
			if (!state.article) return false;
			return line.call<boolean>('ai.insert', markdown, state.article.slug);
		},
		flushArticle: () => line.call<boolean>('ai.flushArticle'),
		noteWritten: (slug) => void line.call('ai.noteWritten', slug).catch(said),
		// 显示方式 here: back into the RetainNote, as it is shown there; or this window, as it is.
		layout: (anchor) => dockMenu(anchor, (where) => line.call('ai.dock', where, panel.current())),
		// Its turn over: what it changed in the article open, held in the RetainNote meanwhile, looked over there now.
		turnOver: () => void line.call('ai.working', false).catch(() => {}),
	});
	// ⚙ here: 设置 › AI in this window, telling this panel what was saved.
	provideModels(panel.models);
	// 改装 here too (window-mods.ts): the panel's slots as in the RetainNote.
	void startWindowMods({
		article: () => state.article,
		open: (slug) => void line.call('ai.openArticle', slug).catch(said),
		insert: (markdown) => void line.call('ai.insert', markdown).catch(said),
		ask: (text) => panel.attach(text),
	}).catch((error) => console.warn('[mods] 独立窗口里没能载入改装', error)); // i18n-ignore: developer log
	line.on((event, data) => {
		if (event === 'ai-file-annotation' && data.file) {
			void panel.annotateFile(data.file as import('../ai/panel/annotations').FileAnchor);
			window.focus();
			return;
		}
		if (event === 'ai-paste' && typeof data.text === 'string') {
			panel.attach(data.text);
			window.focus();
			return;
		}
		if (event !== 'ai-note' || !data.article) return;
		panel.attachArticle(data.article as ArticleRef, (data.selection as NoteSelection | null) ?? undefined);
		window.focus();
	});
	// At work: the RetainNote holds what it changes in the article open, as it does for the AI shown there.
	let working = false;
	window.setInterval(() => {
		if (panel.working() === working) return;
		working = panel.working();
		void line.call('ai.working', working).catch(() => {});
	}, 250);
	panel.setFloating(false);
	// On screen: the AIs read (a conversation begun if none is shown).
	panel.shown();
	/** Editor details for opening and inserting, and the conversation to follow when this window opens. */
	const follow = async () => {
		try {
			const now = await line.call<AiState>('ai.state');
			const before = state;
			const first = before.conversation === null && now.conversation;
			state = now;
			panel.currentContext(now.article, '');
			if (first) await panel.open(now.conversation!);
		} catch {
			// The RetainNote shut: what was known stays.
		}
	};
	void follow();
	window.setInterval(() => document.visibilityState === 'visible' && void follow(), 1500);
}
