import type { RetainNotePanel } from '@blog/kernel/ui.ts';
import { appCheckpoints, appFetch, appRun, appServer, articleFileUrl, createApp, getTask, keepAppCheckpoint, listArticleFiles, listMiniApps, notesCode, notesImages, reportAppError, repos, restoreAppCheckpoint, revealApp, uploadArticleFile, type AppStatus, type MiniApp } from '../api/client';
import { appPackageDownload, importAppPackage, readAppFile, readAppJson, reportAppBridgeCall, trackAppView, writeAppFile, writeAppJson } from '../api/apps';
import { packageFrame } from './package-frame';
import { bridgeError } from '../windows/retainnote-line';
import { showContextMenu } from '../common/context-menu';
import { fitted, floatingBox, type FloatingBox, type Place } from '../common/floating-box';
import { kept } from '../common/kept';
import { layoutMenu } from '../common/layout-menu';
import { watchApps } from '../common/disk-events';
import { openDialog } from '../shell/dialogs/Dialogs';
import { t } from '@blog/i18n/index.mjs';

/** What the 小程序 may reach of the RetainNote around them, through their bridge (server/apps/mini-apps.mjs). */
export type MiniAppsHost = {
	/** The article shown: its folder name, title and Markdown; null when none is. */
	article(): { slug: string; title: string; source: string } | null;
	/** Puts Markdown into the article where the caret is. */
	insert(markdown: string): void;
	toast(message: string): void;
	/** Opens a page, at the first block holding `find` when given. */
	openPage(slug: string, find?: string): void;
	/** Puts `prompt` in the AI panel's input (shown), for the author to send. */
	askAI(prompt: string): void;
	/** The 小程序 page shown in the middle (its list, or the app open there). */
	showApps(): void;
	/** An app shown in the right column (显示方式 › 侧栏): its tab put in and opened on; taken out. */
	addSideTab(panel: RetainNotePanel): void;
	removeSideTab(key: string): void;
	/** Whether a window of its own showing `kind` (`app:<id>`) says it is open, soon (新窗口). */
	opened(kind: string): Promise<boolean>;
};

const MESSAGE = 'retainnote-app';

/**
 * What a block of an article gives the app's page showing it (`retainnote.block`): the block's state (its fence's body) and
 * options (its info string), changed by the page, and its picture kept for the blog.
 */
export type AppBlockLink = {
	state(): string;
	meta(): string;
	set(state: string): void;
	picture(data: string, type: string): Promise<string>;
};

/** A block of an article shown by an app's page, in a frame of its own. */
type BlockFrame = { app: MiniApp; root: HTMLElement; frame: HTMLIFrameElement; port: MessagePort | null; link: AppBlockLink; errors: string[] };

let makeBlockFrame: ((id: string, entry: string, height: number, link: AppBlockLink) => HTMLElement) | null = null;

/**
 * A block of an article shown by the app `id` (apps/<id>/): its page `entry`, `height` tall, with `retainnote` and the block
 * (`link`). A project app not running yet is started when asked to, not by itself (an article shown starts nothing).
 */
export function appBlockFrame(id: string, entry: string, height: number, link: AppBlockLink): HTMLElement {
	if (makeBlockFrame) return makeBlockFrame(id, entry, height, link);
	const waiting = document.createElement('div');
	waiting.className = 'app-block';
	return waiting;
}
// Sizes kept before the windows could be sized from their edges (opened smaller) are let go.
const PLACES = 'retainnote.mini-app-windows';

/** The smallest a window is made, opened or sized by hand; the least it opens at; the room kept around it. */
const SMALLEST = { width: 280, height: 180 };
const ROOMY = { width: 420, height: 520 };
const MARGIN = 16;
/**
 * `port`: the app's line to the RetainNote, handed to the page the RetainNote put in the frame (its first `ready`) and to
 * no other: a page the frame goes to afterwards (a link clicked in it) gets none, and the line is cut. `loading`:
 * the RetainNote has just set the frame's address and waits for the app's `ready`; `loaded`: the app's page loaded.
 */
type AppWindow = {
	packageFrame?: ReturnType<typeof packageFrame>;
	app: MiniApp;
	root: HTMLElement;
	frame: HTMLIFrameElement;
	port: MessagePort | null;
	stopTracking: (() => void) | null;
	loading: boolean;
	loaded: boolean;
	/** What went wrong in its page, the last few (the red dot on its bar). */
	errors: string[];
	errorBadge: HTMLButtonElement;
	/** A project app: how its development server is (its bar says), what it wrote, and the watch on it. */
	state: HTMLElement | null;
	status: AppStatus | null;
	polling: number | null;
	/** What is shown over its page: its errors or its server's output. */
	sheet: HTMLElement;
	/** The page of it the window opens at (a command's), `''` for its own first one. */
	entry: string;
	/** Where it is shown: as the 小程序 page (全屏), floating over the RetainNote (悬浮), or in the right column (侧栏). */
	where: Where;
	/** Moved and sized while it floats, where it was left kept. */
	floating: FloatingBox;
};

type Where = 'page' | 'float' | 'side';

/** Errors kept for a window; lines of its server's output given to an AI. */
const KEPT_ERRORS = 20;
const LOG_LINES = 50;

const theme = (): 'dark' | 'light' => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');


/**
 * 小程序: the tools of apps/. The 小程序 page (`page`, in the middle as 全部文章 is) lists them all, to be found however
 * many there are; one opened from it fills that page (‹ back to the list), or floats over the RetainNote in a window to be
 * used beside an article (moved by its bar, sized from any edge or corner, as large as the RetainNote's window by a
 * double-click on its bar, where it was left the next time) — 弹出 / 整页 move it from one to the other where it was.
 * Each is in a frame of the RetainNote's own origin, not sandboxed (the author's own tools). What an app asks of the RetainNote
 * comes as messages, each answered: every app may do all it asks.
 */
export function createMiniApps(page: HTMLElement, layer: HTMLElement, host: MiniAppsHost) {
	const open = new Map<string, AppWindow>();
	let top = 70;
	/** The list of them, and where one opened as a page is. */
	const gallery = document.createElement('div');
	gallery.className = 'apps-gallery';
	const stage = document.createElement('div');
	stage.className = 'apps-stage';
	stage.hidden = true;
	page.append(gallery, stage);
	/** The app shown as the page, or null for the list. */
	let current: string | null = null;
	let query = '';

	/** The page shows `id` (an app open as a page), or the list (null); the address says which. */
	function present(id: string | null): void {
		current = id;
		for (const shown of open.values()) if (shown.where === 'page') shown.root.hidden = shown.app.id !== id;
		gallery.hidden = Boolean(id);
		stage.hidden = !id;
		const url = new URL(window.location.href);
		if (id) url.searchParams.set('app', id);
		else url.searchParams.delete('app');
		history.replaceState(null, '', url);
		if (!id) void drawGallery();
	}

	/** The list of the apps: each a card, found by a search; what is open said so. */
	async function drawGallery(): Promise<void> {
		let apps: MiniApp[];
		try {
			apps = await listMiniApps();
		} catch (error) {
			const said = document.createElement('p');
			said.className = 'apps-empty';
			said.textContent = error instanceof Error ? error.message : t('读不到小程序');
			gallery.replaceChildren(said);
			return;
		}
		const head = document.createElement('div');
		head.className = 'apps-head';
		const title = document.createElement('h1');
		title.textContent = t('小程序');
		const count = document.createElement('span');
		count.className = 'apps-count';
		count.textContent = t('{count} 个', { count: apps.length });
		const search = document.createElement('input');
		search.type = 'search';
		search.id = 'apps-search';
		search.className = 'apps-search';
		search.placeholder = t('找小程序：名字、说明');
		search.value = query;
		const make = document.createElement('button');
		make.type = 'button';
		make.id = 'apps-new';
		make.className = 'apps-new';
		make.textContent = t('新建小程序');
		make.addEventListener('click', () => openDialog('newApp', { done: (asked) => asked && void makeApp(asked.name, asked.template) }));
		const importButton = document.createElement('button');
		importButton.type = 'button';
		importButton.className = 'apps-new';
		importButton.textContent = t('导入小程序');
		const packageFile = document.createElement('input');
		packageFile.type = 'file';
		packageFile.accept = '.retainnoteapp';
		packageFile.hidden = true;
		importButton.addEventListener('click', () => packageFile.click());
		packageFile.addEventListener('change', () => {
			const file = packageFile.files?.[0];
			packageFile.value = '';
			if (!file) return;
			if (file.size > 4 * 1024 * 1024) {
				host.toast(t('小程序包超出大小或文件数量限制'));
				return;
			}
			void file.text().then(importAppPackage).then(() => drawGallery(), (error: unknown) => host.toast(bridgeError(error).error));
		});
		head.append(title, count, search, make, importButton, packageFile);
		const hint = document.createElement('p');
		hint.className = 'apps-hint';
		hint.textContent = t('点开一个，整页使用；⧉ 在浮动窗口里打开，边写边用。');
		const grid = document.createElement('div');
		grid.className = 'apps-grid';
		const fill = () => {
			const words = query.toLowerCase().split(/\s+/u).filter(Boolean);
			const found = apps.filter((app) => words.every((word) => `${app.name} ${app.id} ${app.description}`.toLowerCase().includes(word)));
			grid.replaceChildren(...found.map(card));
			if (!found.length) {
				const none = document.createElement('p');
				none.className = 'apps-empty';
				none.textContent = apps.length ? t('没有符合的小程序') : t('还没有小程序：点「新建小程序」，说出想要什么，让 AI 造一个。');
				grid.append(none);
			}
		};
		search.addEventListener('input', () => {
			query = search.value;
			fill();
		});
		fill();
		gallery.replaceChildren(head, hint, grid);
	}

	/** One app in the list: opened as the page by a click, or in a window by ⧉. */
	function card(app: MiniApp): HTMLElement {
		const root = document.createElement('article');
		root.className = 'app-card';
		root.dataset.appCard = app.id;
		const opener = document.createElement('button');
		opener.type = 'button';
		opener.className = 'app-card-open';
		const icon = document.createElement('span');
		icon.className = 'app-card-icon';
		icon.textContent = app.icon;
		const name = document.createElement('strong');
		name.className = 'app-card-name';
		name.textContent = app.name;
		const description = document.createElement('span');
		description.className = 'app-card-description';
		description.textContent = app.problem ?? app.description;
		if (app.problem) description.classList.add('is-error');
		const tags = document.createElement('span');
		tags.className = 'app-card-tags';
		tags.textContent = [app.kind === 'package' ? t('第三方包') : app.kind === 'project' ? t('项目') : t('一页网页'), ...app.blocks.map((block) => `\`\`\`${block.fence}`), open.has(app.id) ? t('打开着') : ''].filter(Boolean).join(' · ');
		opener.append(icon, name, description, tags);
		opener.addEventListener('click', () => (app.problem ? host.toast(`${app.name}：${app.problem}`) : show(app)));
		const windowed = document.createElement('button');
		windowed.type = 'button';
		windowed.className = 'app-card-window';
		windowed.textContent = '⧉';
		windowed.title = t('在浮动窗口里打开「{name}」', { name: app.name });
		windowed.setAttribute('aria-label', windowed.title);
		windowed.disabled = Boolean(app.problem);
		windowed.addEventListener('click', () => show(app, '', { floating: true }));
		root.append(opener, windowed);
		return root;
	}

	/** A window brought above the others. Not one shown as the page: above the page, it would cover the RetainNote's menus. */
	function focus(shown: AppWindow): void {
		if (shown.where !== 'float') return;
		shown.root.style.zIndex = String(++top);
	}

	function close(id: string): void {
		const shown = open.get(id);
		if (!shown) return;
		shown.packageFrame?.dispose();
		cut(shown);
		if (shown?.polling) clearInterval(shown.polling);
		shown?.root.remove();
		open.delete(id);
		if (shown?.where === 'side') host.removeSideTab(sideKey(id));
		if (current === id) present(null);
	}

	/** Its tab in the right column, when it is shown there. */
	const sideKey = (id: string) => `app-${id}`;

	/** 显示方式's button: what it is shown as now. */
	const WHERE_MARKS: Record<Where, string> = { page: '▣', float: '⧉', side: '◨' };
	function labelLayout(shown: AppWindow): void {
		const button = shown.root.querySelector<HTMLButtonElement>('.mini-app-layout');
		if (!button) return;
		button.textContent = WHERE_MARKS[shown.where];
		button.title = t('显示方式：侧栏、悬浮、全屏、新窗口');
		button.setAttribute('aria-label', t('显示方式'));
	}

	/** Where its page is now (moved, a frame is loaded again: it goes back there), or its own first page. */
	function hereOf(shown: AppWindow): string {
		try {
			const href = shown.frame.contentWindow?.location.href;
			// Still loading (about:blank meanwhile): where it is going.
			return href && href !== 'about:blank' ? href : shown.frame.src;
		} catch {
			// Not the app's own page: it starts again at its own.
			return shown.frame.src;
		}
	}

	/** 显示方式, as the AI panel's (and Notion's): 侧栏, 悬浮, 全屏, and 新窗口 (a window of the computer's own). */
	function showLayoutMenu(shown: AppWindow, anchor: HTMLElement): void {
		layoutMenu(anchor, shown.where === 'page' ? 'full' : shown.where, (layout) => {
			if (layout === 'window') void popOut(shown);
			else moveTo(shown, layout === 'full' ? 'page' : layout);
		});
	}

	/**
	 * Shown elsewhere: as the 小程序 page, floating, or in the right column. Its frame (moved, so loaded again) opened at
	 * the address it was at.
	 */
	function moveTo(shown: AppWindow, where: Where): void {
		if (shown.where === where) return;
		const here = hereOf(shown);
		const was = shown.where;
		shown.where = where;
		shown.root.classList.toggle('is-docked', where === 'page');
		shown.root.classList.toggle('is-side', where === 'side');
		labelLayout(shown);
		if (was === 'side') host.removeSideTab(sideKey(shown.app.id));
		if (was === 'page' && current === shown.app.id) present(null);
		if (where === 'page') {
			shown.root.removeAttribute('style');
			stage.append(shown.root);
			present(shown.app.id);
			host.showApps();
		} else if (where === 'float') {
			const width = Math.max(shown.app.width, ROOMY.width);
			const height = Math.max(shown.app.height, ROOMY.height);
			shown.floating.place({ left: innerWidth - width - 40, top: 80, width, height });
			shown.root.hidden = false;
			layer.append(shown.root);
			focus(shown);
		} else {
			shown.root.removeAttribute('style');
			shown.root.hidden = false;
			host.addSideTab({ key: sideKey(shown.app.id), label: shown.app.name, icon: shown.app.icon, draw: (pane) => void pane.append(shown.root) });
		}
		if (shown.packageFrame) {
			void shown.packageFrame.load();
			return;
		}
		cut(shown);
		shown.loading = true;
		shown.loaded = false;
		shown.frame.src = here;
	}

	/**
	 * 新窗口: a window of the computer's own (to another screen, beside other programs), at the page it was at; gone from
	 * here once the window says it is open (in the Mac app, RetainNote.app opens it; in a browser, a popup).
	 */
	async function popOut(shown: AppWindow): Promise<void> {
		const width = Math.max(shown.app.width, ROOMY.width);
		const height = Math.max(shown.app.height, ROOMY.height) + 34;
		const here = new URL(hereOf(shown), location.href);
		const address = `/retainnote/window?app=${encodeURIComponent(shown.app.id)}&at=${encodeURIComponent(here.pathname + here.search + here.hash)}&w=${width}&h=${height}&title=${encodeURIComponent(shown.app.name)}`;
		const opening = host.opened(`app:${shown.app.id}`);
		window.open(address, `retainnote-app-${shown.app.id}`, `popup,width=${width},height=${height}`);
		if (await opening) close(shown.app.id);
		else host.toast(t('没能打开新窗口（浏览器拦下了弹出窗口？）'));
	}

	const home = (app: MiniApp) => `/retainnote-apps/${encodeURIComponent(app.id)}/`;

	/** Puts the app's own page in its frame (again, with `query`), to be given a line when it is ready. */
	function load(shown: AppWindow, query = ''): void {
		if (shown.packageFrame) {
			void shown.packageFrame.load();
			return;
		}
		cut(shown);
		shown.loading = true;
		shown.loaded = false;
		shown.frame.src = `${home(shown.app)}${query}`;
	}

	/** Whether the frame shows a page of the app's own (its page loaded again, by its server or by a change saved). */
	function ours(shown: AppWindow): boolean {
		try {
			return (shown.frame.contentWindow?.location.pathname ?? '').startsWith(home(shown.app));
		} catch {
			return false;
		}
	}

	/** Something went wrong in the app's page: kept, and its bar says how many. */
	function failed(shown: AppWindow, message: string): void {
		reportAppError(shown.app.id, message);
		shown.errors.push(message);
		if (shown.errors.length > KEPT_ERRORS) shown.errors.splice(0, shown.errors.length - KEPT_ERRORS);
		shown.errorBadge.hidden = false;
		shown.errorBadge.textContent = `● ${shown.errors.length}`;
		shown.errorBadge.title = t('出错了：点开看，或让 AI 修');
		if (!shown.sheet.hidden && shown.sheet.dataset.showing === 'errors') showErrors(shown);
	}

	function clearErrors(shown: AppWindow): void {
		shown.errors = [];
		shown.errorBadge.hidden = true;
	}

	/** Shows `text` over the app's page, with `actions` under it. */
	function showSheet(shown: AppWindow, showing: string, heading: string, text: string, actions: Array<[string, () => void]>): void {
		const { sheet } = shown;
		sheet.replaceChildren();
		sheet.dataset.showing = showing;
		const title = document.createElement('strong');
		title.textContent = heading;
		const body = document.createElement('pre');
		body.textContent = text;
		const row = document.createElement('div');
		row.className = 'mini-app-sheet-actions';
		for (const [label, action] of [...actions, [t('关闭'), () => (sheet.hidden = true)] as [string, () => void]]) {
			const button = document.createElement('button');
			button.type = 'button';
			button.textContent = label;
			button.addEventListener('click', action);
			row.append(button);
		}
		sheet.append(title, body, row);
		sheet.hidden = false;
		body.scrollTop = body.scrollHeight;
	}

	function showErrors(shown: AppWindow): void {
		showSheet(shown, 'errors', t('「{name}」出的错', { name: shown.app.name }), shown.errors.join('\n\n'), [
			[t('让 AI 修'), () => void askToMend(shown)],
			[t('清除'), () => {
				clearErrors(shown);
				shown.sheet.hidden = true;
			}],
		]);
	}

	function showLog(shown: AppWindow): void {
		const backend = shown.status?.backend;
		const text = backend
			? [backendLabel(backend), backend.error, shown.status?.log].filter(Boolean).join('\n\n')
			: shown.status?.log;
		const actions: Array<[string, () => void]> = [[t('重启'), () => void restart(shown)]];
		if (backend) actions.push([t('重启后端'), () => void restartBackend(shown)]);
		showSheet(shown, 'log', t('「{name}」的开发服务器', { name: shown.app.name }), text || t('（还没有输出）'), actions);
	}

	async function restartBackend(shown: AppWindow): Promise<void> {
		for (const button of shown.sheet.querySelectorAll('button')) button.disabled = true;
		try {
			told(shown, await appServer(shown.app.id, 'restart-backend'));
		} catch (error) {
			host.toast(error instanceof Error ? error.message : String(error));
		} finally {
			if (open.get(shown.app.id) === shown && shown.sheet.dataset.showing === 'log') showLog(shown);
		}
	}

	async function showBridgeCalls(shown: AppWindow): Promise<void> {
		try {
			const { bridgeCalls } = await appServer(shown.app.id, 'status');
			if (open.get(shown.app.id) !== shown) return;
			const lines = bridgeCalls?.map(({ when, method, durationMs, ok }) =>
				`${new Date(when).toLocaleTimeString()}  ${method}  ${durationMs} ms  ${ok ? t('成功') : t('失败')}`);
			showSheet(shown, 'bridge', t('桥接调用'), lines?.join('\n') || t('还没有桥接调用'), [
				[t('刷新'), () => void showBridgeCalls(shown)],
			]);
		} catch (error) {
			host.toast(error instanceof Error ? error.message : String(error));
		}
	}

	/** Its code as it is now kept, before the AI is asked to change it: one click brings it back (its window's ⋯). */
	function keepBeforeAI(app: MiniApp): void {
		keepAppCheckpoint(app.id, t('让 AI 改之前')).catch((error: unknown) => host.toast(error instanceof Error ? error.message : String(error)));
	}

	/** Its checkpoints, each to go back to. */
	async function showCheckpoints(shown: AppWindow): Promise<void> {
		const kept = await appCheckpoints(shown.app.id).catch(() => []);
		const { sheet } = shown;
		showSheet(shown, 'checkpoints', t('「{name}」的检查点', { name: shown.app.name }), kept.length ? '' : t('还没有检查点：让 AI 改它之前会自动存一个，也可以在 ⋯ 里手动存'), []);
		const list = sheet.querySelector('pre')!;
		list.replaceChildren(...kept.map((checkpoint) => {
			const row = document.createElement('div');
			row.className = 'mini-app-checkpoint';
			const words = document.createElement('span');
			words.textContent = `${new Date(checkpoint.when).toLocaleString('zh-CN', { hour12: false })}　${checkpoint.why}（${t('{count} 个文件', { count: checkpoint.files })}）`;
			const back = document.createElement('button');
			back.type = 'button';
			back.textContent = t('回到这里');
			back.addEventListener('click', async () => {
				back.disabled = true;
				try {
					await restoreAppCheckpoint(shown.app.id, checkpoint.stamp);
					host.toast(t('「{name}」回到了 {when} 的样子', { name: shown.app.name, when: words.textContent?.split('　')[0] ?? '' }));
					sheet.hidden = true;
					// A page app is loaded again; a project's own server sees its files change.
					if (shown.app.kind === 'page') load(shown, `?${Date.now()}`);
				} catch (error) {
					host.toast(error instanceof Error ? error.message : String(error));
					back.disabled = false;
				}
			});
			row.append(words, back);
			return row;
		}));
	}

	/** Its menu: its code, to the AI, its checkpoints. */
	function showMenu(shown: AppWindow, button: HTMLElement): void {
		const { app } = shown;
		const exportPackage = { label: t('导出小程序包'), action: () => {
			void fetch(appPackageDownload(app.id)).then(async (response) => {
				if (!response.ok) throw new Error((await response.json()).error);
				const url = URL.createObjectURL(await response.blob());
				const download = document.createElement('a');
				download.href = url;
				download.download = app.id + '.retainnoteapp';
				download.click();
				window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
			}).catch((error: unknown) => host.toast(bridgeError(error).error));
		} };
		if (app.kind === 'package') {
			showContextMenu([exportPackage, { label: t('桥接调用'), action: () => void showBridgeCalls(shown) }], button);
			return;
		}
		showContextMenu([
			...(app.kind === 'page' ? [exportPackage] : []),
			{ label: t('看源码（在访达里显示）'), action: () => void revealApp(app.id).then(({ path }) => host.toast(t('代码在 {path}', { path })), (error: unknown) => host.toast(error instanceof Error ? error.message : String(error))) },
			{ label: t('让 AI 改这个…'), action: () => askToChange(app, shown.errors) },
			{ label: t('桥接调用'), action: () => void showBridgeCalls(shown) },
			'separator',
			{ label: t('存一个检查点'), action: () => void keepAppCheckpoint(app.id, t('手动存的')).then((kept) => host.toast(t('存好了：{count} 个文件', { count: kept.files })), (error: unknown) => host.toast(error instanceof Error ? error.message : String(error))) },
			{ label: t('回到检查点…'), action: () => void showCheckpoints(shown) },
		], button);
	}

	/**
	 * The app to be changed by the AI (its block's 「AI」, its errors): where its code is, and what went wrong, put in the
	 * AI panel's input for the author to finish.
	 */
	function askToChange(app: MiniApp, errors: string[]): void {
		keepBeforeAI(app);
		const where = app.kind === 'project'
			? `apps/${app.id}/（是一个项目：在哪个文件夹见 apps/${app.id}/app.local.json 或 app.json 的 dev.cwd，没写就是 apps/${app.id}/ 本身）` // i18n-ignore: said to the AI
			: `apps/${app.id}/`;
		const said = errors.slice(-5).map((error) => `\`\`\`\n${error}\n\`\`\``).join('\n');
		host.askAI([
			`改小程序「${app.name}」（代码在 ${where}，照技能 retainnote-mini-apps 来）：`, // i18n-ignore: said to the AI
			said ? `它在文章的块里出的错：\n${said}` : '', // i18n-ignore: said to the AI
		].filter(Boolean).join('\n\n'));
	}

	/** Its errors (and its server's last output) put in the AI panel's input, for the author to send. */
	async function askToMend(shown: AppWindow): Promise<void> {
		const { app } = shown;
		keepBeforeAI(app);
		let log = '';
		if (app.kind === 'project') {
			shown.status = await appServer(app.id, 'status').catch(() => shown.status);
			log = (shown.status?.log ?? '').split('\n').slice(-LOG_LINES).join('\n').trim();
		}
		const where = app.kind === 'project'
			? `apps/${app.id}/（是一个项目：在哪个文件夹见 apps/${app.id}/app.local.json 或 app.json 的 dev.cwd，没写就是 apps/${app.id}/ 本身）` // i18n-ignore: said to the AI
			: `apps/${app.id}/`;
		const errors = shown.errors.slice(-5).map((error) => `\`\`\`\n${error}\n\`\`\``).join('\n');
		host.askAI([
			`小程序「${app.name}」出错了，代码在 ${where}。`, // i18n-ignore: said to the AI
			errors ? `出的错：\n${errors}` : '', // i18n-ignore: said to the AI
			log ? `它的开发服务器最近的输出：\n\`\`\`\n${log}\n\`\`\`` : '', // i18n-ignore: said to the AI
			'请找出原因并修好，照技能 retainnote-mini-apps 来。修了三次还不行就停下来告诉我。', // i18n-ignore: said to the AI
		].filter(Boolean).join('\n\n'));
		shown.sheet.hidden = true;
	}

	const STATES: Record<AppStatus['state'], string> = { 'not-required': t('无须开发服务器'), stopped: t('已停止'), starting: t('启动中…'), running: t('运行中'), failed: t('出错') };

	function backendLabel(backend: NonNullable<AppStatus['backend']>): string {
		const state = backend.state === 'running' && !backend.healthy ? t('健康检查失败') : STATES[backend.state];
		return t('后端 {state}', { state });
	}

	/** What a project app's bar says of its server, and whether its page can be shown. */
	function told(shown: AppWindow, status: AppStatus): void {
		const before = shown.status?.state;
		shown.status = status;
		if (shown.state) {
			shown.state.textContent = status.backend ? `${STATES[status.state]} · ${backendLabel(status.backend)}` : STATES[status.state];
			shown.state.dataset.state = status.state;
			shown.state.title = status.error ?? status.backend?.error ?? '';
		}
		if (status.state === 'running' && before !== 'running') load(shown, shown.entry);
		if ((status.state === 'failed' || status.state === 'stopped') && before !== status.state) {
			if (status.error) showSheet(shown, 'log', status.error, status.log || t('（还没有输出）'), [[t('重启'), () => void restart(shown)], [t('让 AI 修'), () => {
				failed(shown, status.error ?? '');
				void askToMend(shown);
			}]]);
		}
	}

	/** Starts a project app's server (`restart`: again), its page shown once it answers. */
	async function start(shown: AppWindow, action: 'start' | 'restart'): Promise<void> {
		shown.sheet.hidden = true;
		told(shown, { state: 'starting', port: null, error: null, log: shown.status?.log ?? '' });
		try {
			told(shown, await appServer(shown.app.id, action));
		} catch (error) {
			told(shown, { state: 'failed', port: null, error: error instanceof Error ? error.message : String(error), log: shown.status?.log ?? '' });
		}
		// Watched while its window is open: one that stops by itself says so.
		shown.polling ??= window.setInterval(() => {
			void appServer(shown.app.id, 'status').then((status) => {
				if (open.get(shown.app.id) === shown) told(shown, status);
			}, () => {});
		}, 3000);
	}

	function restart(shown: AppWindow): Promise<void> {
		return start(shown, 'restart');
	}

	/** The frame shows a page the RetainNote did not put there: it gets nothing of the RetainNote. */
	function leave(shown: AppWindow): void {
		if (!shown.port && !shown.loaded) return;
		cut(shown);
		shown.loaded = false;
		host.toast(t('「{name}」打开了别的网页，那个网页用不了 retainnote；点 ↻ 回到小程序', { name: shown.app.name }));
	}

	function cut(shown: AppWindow): void {
		shown.port?.close();
		shown.port = null;
		shown.stopTracking?.();
		shown.stopTracking = null;
	}

	/** The app's page is ready: its line to the RetainNote, through which alone it is answered. */
	function connect(shown: AppWindow): void {
		cut(shown);
		shown.port = lineTo(shown.frame, shown.app, null);
		shown.stopTracking = trackAppView(shown.app.id, shown.frame);
	}

	/** A line to the app's page in `frame` (just ready), through which alone it is answered; `link`: the block it shows. */
	function lineTo(frame: HTMLIFrameElement, app: MiniApp, link: AppBlockLink | null): MessagePort {
		const channel = new MessageChannel();
		channel.port1.onmessage = (event: MessageEvent) => {
			const data = event.data as { type?: unknown; id?: unknown; method?: unknown; args?: unknown } | null;
			if (!data || data.type !== 'call') return;
			const reply = (message: Record<string, unknown>) => channel.port1.postMessage({ type: 'answer', id: data.id, ...message });
			observeCall(app, String(data.method), Array.isArray(data.args) ? data.args : [], link).then(
				(result) => reply({ result }),
				(error: unknown) => reply(bridgeError(error)),
			);
		};
		// The port goes to whatever page is in the frame, which is the app's (just ready).
		frame.contentWindow?.postMessage({ kind: MESSAGE, type: 'port', theme: theme() }, '*', [channel.port2]);
		return channel.port1;
	}

	/** The blocks of articles shown by apps' pages; those no longer in the page let go. */
	const blockFrames = new Set<BlockFrame>();
	function liveBlockFrames(): BlockFrame[] {
		for (const shown of blockFrames) {
			if (shown.root.isConnected) continue;
			shown.port?.close();
			blockFrames.delete(shown);
		}
		return [...blockFrames];
	}

	makeBlockFrame = (id, entry, height, link) => {
		const root = document.createElement('div');
		root.className = 'app-block';
		root.style.height = `${height}px`;
		const say = (text: string) => {
			const note = document.createElement('p');
			note.className = 'app-block-note';
			note.textContent = text;
			return note;
		};
		void listMiniApps().then(async (apps) => {
			const app = apps.find((candidate) => candidate.id === id);
			if (!app || app.problem) return root.replaceChildren(say(app?.problem ?? t('没有小程序「{id}」', { id })));
			const display = () => {
				const frame = document.createElement('iframe');
				frame.className = 'app-block-frame';
				frame.title = app.name;
				frame.setAttribute('allow', 'clipboard-read; clipboard-write; fullscreen');
				const bar = document.createElement('div');
				bar.className = 'app-block-bar';
				const by = document.createElement('span');
				by.className = 'app-block-by';
				by.textContent = t('由小程序「{name}」画', { name: app.name });
				const errors = document.createElement('button');
				errors.type = 'button';
				errors.className = 'app-block-errors';
				errors.hidden = true;
				const windowed = document.createElement('button');
				windowed.type = 'button';
				windowed.textContent = '↗';
				windowed.title = t('在窗口里打开「{name}」', { name: app.name });
				windowed.addEventListener('click', () => show(app, '', { floating: true }));
				const mend = document.createElement('button');
				mend.type = 'button';
				mend.textContent = 'AI';
				mend.title = t('让 AI 改「{name}」', { name: app.name });
				bar.append(by, errors, windowed, mend);
				const shown: BlockFrame = { app, root, frame, port: null, link, errors: [] };
				mend.addEventListener('click', () => askToChange(app, shown.errors));
				errors.addEventListener('click', () => askToChange(app, shown.errors));
				blockFrames.add(shown);
				frame.src = `${home(app)}${entry}`;
				root.replaceChildren(frame, bar);
			};
			if (app.kind !== 'project' || (await appServer(app.id, 'status')).state === 'running') return display();
			const start = document.createElement('button');
			start.type = 'button';
			start.textContent = t('启动「{name}」', { name: app.name });
			start.addEventListener('click', async () => {
				start.disabled = true;
				start.textContent = t('启动中…');
				const status = await appServer(app.id, 'start').catch((error: unknown) => ({ state: 'failed', error: error instanceof Error ? error.message : String(error) }) as const);
				if (status.state === 'running') display();
				else root.replaceChildren(say(status.error ?? t('没能启动')), start);
				start.disabled = false;
				start.textContent = t('再试一次');
			});
			root.replaceChildren(say(t('这一块由小程序「{name}」画：它还没有启动', { name: app.name })), start);
		});
		return root;
	};

	/** Opens `app` (at `entry`): as the 小程序 page, or `floating` in a window; one open already is shown where it is. */
	function show(app: MiniApp, entry = '', { floating = false, side = false }: { floating?: boolean; side?: boolean } = {}): void {
		const already = open.get(app.id);
		if (already) {
			if (already.where === 'page') {
				present(app.id);
				host.showApps();
			} else if (already.where === 'side') host.addSideTab({ key: sideKey(app.id), label: app.name, icon: app.icon, draw: (pane) => void pane.append(already.root) });
			else focus(already);
			// A command's page: gone to (its server running, for a project).
			if (entry && (app.kind === 'page' || already.status?.state === 'running')) {
				already.entry = entry;
				load(already, entry);
			}
			return;
		}
		// The size its app.json asks, but roomy enough to work in; where it was left, if it was.
		const width = Math.max(app.width, ROOMY.width);
		const height = Math.max(app.height, ROOMY.height);
		const firstPlace = { left: innerWidth - width - 40 - open.size * 24, top: 80 + open.size * 24, width, height };
		const root = document.createElement('section');
		root.className = 'mini-app-window';
		const where: Where = floating ? 'float' : side ? 'side' : 'page';
		root.classList.toggle('is-docked', where === 'page');
		root.classList.toggle('is-side', where === 'side');
		root.dataset.app = app.id;
		root.setAttribute('aria-label', app.name);
		const bar = document.createElement('header');
		bar.className = 'mini-app-bar';
		bar.title = t('拖动移动；双击放大或还原');
		// As the page: back to the list of them (it stays open, as it was).
		const back = document.createElement('button');
		back.type = 'button';
		back.className = 'mini-app-back';
		back.textContent = t('‹ 小程序');
		back.title = t('回到小程序列表（它还开着）');
		back.addEventListener('click', () => present(null));
		const title = document.createElement('span');
		title.className = 'mini-app-title';
		title.textContent = `${app.icon} ${app.name}`;
		title.title = app.description;
		const reload = document.createElement('button');
		reload.type = 'button';
		reload.textContent = '↻';
		reload.title = t('重新加载（改了它的代码之后）');
		const shut = document.createElement('button');
		shut.type = 'button';
		shut.textContent = '×';
		shut.title = t('关闭');
		shut.setAttribute('aria-label', t('关闭 {name}', { name: app.name }));
		const errorBadge = document.createElement('button');
		errorBadge.type = 'button';
		errorBadge.className = 'mini-app-errors';
		errorBadge.hidden = true;
		bar.append(back, title, errorBadge);
		let state: HTMLElement | null = null;
		if (app.kind === 'project') {
			state = document.createElement('span');
			state.className = 'mini-app-state';
			const log = document.createElement('button');
			log.type = 'button';
			log.className = 'mini-app-log';
			log.textContent = '≡';
			log.title = t('开发服务器的输出');
			log.addEventListener('click', () => showLog(shown));
			bar.append(state, log);
		}
		const more = document.createElement('button');
		more.type = 'button';
		more.className = 'mini-app-more';
		more.textContent = '⋯';
		more.title = t('看源码、让 AI 改、检查点');
		const layoutButton = document.createElement('button');
		layoutButton.type = 'button';
		layoutButton.className = 'mini-app-layout';
		bar.append(more, layoutButton, reload, shut);
		const sheet = document.createElement('div');
		sheet.className = 'mini-app-sheet';
		sheet.hidden = true;
		const frame = document.createElement('iframe');
		frame.className = 'mini-app-frame';
		frame.title = app.name;
		// Not sandboxed: the author's own tool, of the RetainNote's origin (its files load as a page's; `retainnote` does the rest).
		if (app.kind !== 'package') frame.setAttribute('allow', 'clipboard-read; clipboard-write; fullscreen');
		root.append(bar, frame, sheet);
		// Double-click on the bar: as large as the RetainNote's window allows, and back to where it was.
		let enlarged: Place | null = null;
		// Moved by its bar, kept on screen; sized from any edge or corner, the opposite sides staying where they are. The
		// frame takes no pointer meanwhile, so a quick move does not lose it.
		const box = floatingBox(root, {
			key: [PLACES, app.id],
			smallest: SMALLEST,
			margin: MARGIN,
			handle: () => bar,
			grip: 'mini-app-grip',
			stopAtWindow: true,
			active: () => shown.where === 'float',
			onStart: () => (frame.style.pointerEvents = 'none'),
			onMove: () => (enlarged = null),
			onEnd: () => (frame.style.pointerEvents = ''),
		});
		if (floating) box.place(firstPlace);
		const shown: AppWindow = { app, root, frame, port: null, stopTracking: null, loading: false, loaded: false, errors: [], errorBadge, state, status: null, polling: null, sheet, entry, where, floating: box };
		if (app.kind === 'package') {
			shown.packageFrame = packageFrame(frame, app.id, {
				call: (method, args, signal) => observeCall(app, method, args, null, signal),
				error: (error) => failed(shown, bridgeError(error).error),
			});
		}
		layoutButton.addEventListener('click', () => showLayoutMenu(shown, layoutButton));
		errorBadge.addEventListener('click', () => showErrors(shown));
		more.addEventListener('click', () => showMenu(shown, more));
		// Any page loaded after the app's own that is not of the app's is another one: the app followed a link elsewhere.
		frame.addEventListener('load', () => {
			if (app.kind === 'package') return;
			if (shown.loaded && !ours(shown)) leave(shown);
			else if (!shown.loading) shown.loaded = true;
		});
		if (app.kind === 'project') void start(shown, 'start');
		else load(shown, entry);
		labelLayout(shown);
		open.set(app.id, shown);
		if (where === 'float') {
			layer.append(root);
			focus(shown);
		} else if (where === 'side') {
			host.addSideTab({ key: sideKey(app.id), label: app.name, icon: app.icon, draw: (pane) => void pane.append(root) });
		} else {
			stage.append(root);
			present(app.id);
			host.showApps();
		}
		root.addEventListener('pointerdown', () => focus(shown));
		reload.addEventListener('click', () => {
			clearErrors(shown);
			if (app.kind === 'project' && shown.status?.state !== 'running') void restart(shown);
			else load(shown, `?${Date.now()}`);
		});
		shut.addEventListener('click', () => close(app.id));
		bar.addEventListener('dblclick', (event) => {
			if (shown.where !== 'float' || (event.target as Element).closest('button')) return;
			if (enlarged) {
				box.put(fitted(enlarged, { smallest: SMALLEST, margin: MARGIN }));
				enlarged = null;
			} else {
				enlarged = box.now();
				box.put({ left: MARGIN, top: MARGIN, width: innerWidth - 2 * MARGIN, height: innerHeight - 2 * MARGIN });
			}
			box.keep();
		});
	}

	/** What an app asks, if it may: its answer, or why not. */
	async function observeCall(app: MiniApp, method: string, args: unknown[], link: AppBlockLink | null, signal?: AbortSignal): Promise<unknown> {
		const start = performance.now();
		let ok = false;
		try {
			let target: ReturnType<MiniAppsHost['article']> | undefined;
			if (app.kind === 'package') {
				target = approvePackageCall(app, method, args);
				signal?.throwIfAborted();
				if (target && host.article()?.slug !== target.slug) throw new Error(t('当前文章已切换'));
			}
			const result = await answer(app, method, args, link, target);
			ok = method !== 'run' || (result as { state: string }).state === 'done';
			return result;
		} finally {
			reportAppBridgeCall(app.id, method, performance.now() - start, ok);
		}
	}

	function approvePackageCall(app: MiniApp, method: string, args: unknown[]): ReturnType<MiniAppsHost['article']> | undefined {
		if (method === 'toast') return undefined;
		const permission = new Map([
			['article', 'article'], ['insert', 'insert'], ['openPage', 'article'],
			['files.list', 'files'], ['files.read', 'files'], ['files.write', 'files'],
			['fetch', 'net'], ['run', 'run'], ['data.readJson', 'data'], ['data.writeJson', 'data'],
			['data.readFile', 'data'], ['data.writeFile', 'data'], ['storage.get', 'data'], ['storage.set', 'data'],
		]).get(method);
		if (!permission || !app.permissions.includes(permission)) throw new Error(t('小程序没有这项权限'));
		const inArticle = method === 'run' && Boolean((args[1] as { inArticle?: unknown } | undefined)?.inArticle);
		if (inArticle && !app.permissions.includes('article')) throw new Error(t('小程序没有读取当前文章的权限'));
		const needsArticle = ['article', 'insert', 'files'].includes(permission) || inArticle;
		const article = needsArticle ? host.article() : undefined;
		if (needsArticle && !article) throw new Error(t('还没有打开页面'));
		let operation: string;
		switch (method) {
			case 'article': operation = t('读取当前文章正文'); break;
			case 'insert': operation = t('往当前文章插入内容'); break;
			case 'files.list': operation = t('列出当前文章的文件'); break;
			case 'files.read': operation = t('读取当前文章的文件'); break;
			case 'files.write': operation = t('写入当前文章的文件'); break;
			case 'fetch': operation = t('发送网络 GET 请求'); break;
			case 'run': operation = t('在 RetainNote 主机以当前用户权限运行命令'); break;
			case 'openPage': operation = t('打开文章'); break;
			default: operation = t('访问该小程序自己的数据'); break;
		}
		const detail = [article?.title, method === 'run' && Array.isArray(args[0]) ? args[0].map(String).join(' ').slice(0, 500) : typeof args[0] === 'string' ? args[0].slice(0, 200) : ''].filter(Boolean).join('\n');
		if (!window.confirm(t('允许第三方小程序「{name}」{operation}这一次吗？', { name: app.name, operation }) + (detail ? '\n\n' + detail : ''))) {
			throw new Error(t('这次小程序调用未获批准'));
		}
		return article;
	}

	async function answer(app: MiniApp, method: string, args: unknown[], link: AppBlockLink | null, target?: ReturnType<MiniAppsHost['article']>): Promise<unknown> {
		const article = () => {
			const shown = target === undefined ? host.article() : target;
			if (!shown) throw new Error(t('还没有打开页面'));
			return shown;
		};
		const dataName = () => {
			if (typeof args[0] !== 'string') throw new Error(t('小程序数据文件名无效'));
			return args[0];
		};
		switch (method) {
			case 'article':
				return article();
			case 'insert':
				article();
				host.insert(String(args[0] ?? ''));
				return true;
			case 'files.list':
				return (await listArticleFiles(article().slug)).map((entry) => ({ path: entry.path, kind: entry.kind, size: entry.size }));
			case 'files.read': {
				const response = await fetch(articleFileUrl(article().slug, `./${String(args[0] ?? '').replace(/^\.\//u, '')}`), { cache: 'no-store' });
				if (!response.ok) throw new Error(t('读不到 {path}', { path: String(args[0]) }));
				return response.text();
			}
			case 'files.write': {
				const path = String(args[0] ?? '').replace(/^\.\//u, '');
				const slash = path.lastIndexOf('/');
				const name = path.slice(slash + 1);
				if (!name) throw new Error(t('要给出文件名'));
				return (await uploadArticleFile(article().slug, slash < 0 ? '' : path.slice(0, slash), new File([String(args[1] ?? '')], name), { replace: true })).path;
			}
			case 'fetch': {
				const init = (args[1] ?? {}) as { method?: string; headers?: Record<string, string>; body?: string };
				return appFetch(app.id, { url: String(args[0]), method: init.method, headers: init.headers, body: init.body });
			}
			case 'run': {
				const argv = Array.isArray(args[0]) ? args[0].map(String) : [];
				const options = (args[1] ?? {}) as { inArticle?: boolean };
				const id = await appRun(app.id, argv, options.inArticle ? article().slug : null);
				// Answered once it is over: what it wrote, and how it ended.
				for (;;) {
					await new Promise((resolve) => setTimeout(resolve, 400));
					const task = await getTask(id);
					if (task.state !== 'running') return { state: task.state, log: task.log, error: task.error };
				}
			}
			case 'toast':
				host.toast(String(args[0] ?? ''));
				return true;
			// A file of its own folder (data.json…), as text; it can also load it itself (`fetch('./data.json')`).
			case 'appFile': {
				const path = String(args[0] ?? '').split('/').map(encodeURIComponent).join('/');
				const url = app.kind === 'package'
					? `/api/retainnote/apps/packages/${encodeURIComponent(app.id)}/file/${path}`
					: `/retainnote-apps/${encodeURIComponent(app.id)}/${path}`;
				const response = await fetch(url);
				if (!response.ok) throw new Error(t('「{name}」的文件夹里没有 {path}', { name: app.name, path: String(args[0]) }));
				return response.text();
			}
			// Its own settings (a key it asks for…), kept in this browser (its own `localStorage` is there too now).
			case 'storage.get':
				return kept(`retainnote.app.${app.id}.${String(args[0])}`, null);
			// Not kept (storage refused or full): the app is told, its call failing.
			case 'storage.set':
				localStorage.setItem(`retainnote.app.${app.id}.${String(args[0])}`, JSON.stringify(args[1] ?? null));
				return true;
			case 'data.readJson':
				return readAppJson(app.id, dataName());
			case 'data.writeJson':
				return writeAppJson(app.id, dataName(), args[1], args[2]);
			case 'data.readFile':
				return readAppFile(app.id, dataName());
			case 'data.writeFile':
				if (!(args[1] instanceof ArrayBuffer)) throw new Error(t('小程序数据必须是二进制文件'));
				return writeAppFile(app.id, dataName(), args[1], args[2]);
			case 'openPage': {
				const options = (args[1] ?? {}) as { find?: unknown };
				host.openPage(String(args[0] ?? ''), typeof options.find === 'string' ? options.find : undefined);
				return true;
			}
			// All the notes' code and pictures, gathered by the server (notes-index.mjs).
			case 'notes.code':
				return notesCode();
			case 'notes.images':
				return notesImages();
			// 代码仓库 (server repos/repositories.mjs).
			case 'repos.list':
				return repos.list();
			case 'repos.found':
				return repos.found();
			case 'repos.add':
				return repos.add(String(args[0] ?? ''));
			case 'repos.create':
				return repos.create(String(args[0] ?? ''), String(args[1] ?? ''));
			case 'repos.remove':
				return repos.remove(String(args[0] ?? ''));
			case 'repos.tree':
				return repos.tree(String(args[0] ?? ''), String(args[1] ?? ''));
			case 'repos.file':
				return repos.file(String(args[0] ?? ''), String(args[1] ?? ''));
			// In a block of an article: its state and options; changed; its picture kept for the blog.
			case 'block.get':
				return link ? { state: link.state(), meta: link.meta() } : null;
			case 'block.set':
				if (!link) throw new Error(t('它不在页面的块里'));
				link.set(String(args[0] ?? ''));
				return true;
			case 'block.picture':
				if (!link) throw new Error(t('它不在页面的块里'));
				return link.picture(String(args[0] ?? ''), String(args[1] ?? 'image/svg+xml'));
			default:
				throw new Error(t('没有 retainnote.{method}', { method }));
		}
	}

	// Only `ready` and what went wrong come as messages to the window: everything else goes through the app's port.
	window.addEventListener('message', (event) => {
		const data = event.data as { kind?: unknown; type?: unknown; message?: unknown } | null;
		if (!data || data.kind !== MESSAGE) return;
		const shown = [...open.values()].find((candidate) => candidate.frame.contentWindow === event.source);
		if (!shown) {
			// A block's page: given its line when ready (again, as its own page loads again); what goes wrong on its bar.
			const block = liveBlockFrames().find((candidate) => candidate.frame.contentWindow === event.source);
			if (!block) return;
			if (data.type === 'error') {
				reportAppError(block.app.id, String(data.message ?? ''));
				block.errors.push(String(data.message ?? ''));
				const badge = block.root.querySelector<HTMLButtonElement>('.app-block-errors');
				if (badge) {
					badge.hidden = false;
					badge.textContent = `● ${block.errors.length}`;
					badge.title = t('出错了：让 AI 修');
				}
			} else if (data.type === 'ready') {
				let path = '';
				try {
					path = block.frame.contentWindow?.location.pathname ?? '';
				} catch {
					// Another site's page: not the app's.
				}
				if (!path.startsWith(home(block.app))) return;
				block.port?.close();
				block.port = lineTo(block.frame, block.app, block.link);
			}
			return;
		}
		if (shown.app.kind === 'package') return;
		if (data.type === 'error') return failed(shown, String(data.message ?? ''));
		if (data.type !== 'ready') return;
		// Its own page loaded again (its server's reload, a change saved): a new line for it.
		if (!shown.loading && !ours(shown)) return leave(shown);
		shown.loading = false;
		connect(shown);
	});
	// A page app's files changed: its window loads it again.
	watchApps((id) => {
		const shown = open.get(id);
		if (shown && shown.app.kind === 'page') {
			clearErrors(shown);
			load(shown, `?${Date.now()}`);
		}
	});
	new MutationObserver(() => {
		for (const shown of [...open.values(), ...liveBlockFrames()]) shown.port?.postMessage({ type: 'theme', theme: theme() });
	}).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

	/** 新建小程序: made from its template, opened, and the AI asked (in its panel, for the author to finish) to write it. */
	async function makeApp(name: string, template: 'page' | 'react'): Promise<void> {
		try {
			const app = await createApp(name, template);
			show(app);
			const kind = template === 'react' ? '一个 Vite + React + TypeScript 项目（RetainNote 用它自己的开发服务器跑，改了热更新）' : '一页网页（app.html，改了保存窗口自己重新加载）'; // i18n-ignore: said to the AI
			host.askAI(`做小程序「${app.name}」：已经从模板建好了，在 ${app.folder}/，是${kind}。照技能 retainnote-mini-apps 写。我想要：`); // i18n-ignore: said to the AI
		} catch (error) {
			host.toast(error instanceof Error ? error.message : String(error));
		}
	}

	/** A note or its files changed: the apps are told, once for a burst of changes. */
	let notesTimer = 0;
	function notesChanged(): void {
		window.clearTimeout(notesTimer);
		notesTimer = window.setTimeout(() => {
			for (const shown of [...open.values(), ...liveBlockFrames()]) shown.port?.postMessage({ type: 'notes-changed' });
		}, 400);
	}

	return {
		notesChanged,
		/** A 小程序 put back from a window of its own: shown here as asked (侧栏, 悬浮, 全屏), at the page it was at there. */
		async openIn(id: string, where: Where, at = ''): Promise<void> {
			const app = (await listMiniApps()).find((candidate) => candidate.id === id);
			if (!app || app.problem) throw new Error(t('没有小程序「{id}」', { id }));
			const entry = at.startsWith(home(app)) ? at.slice(home(app).length) : '';
			const shown = open.get(id);
			if (shown) moveTo(shown, where);
			else show(app, entry, { floating: where === 'float', side: where === 'side' });
		},
		/** What a 小程序 in a window of its own asks (windows/window-main.ts), answered as one here would be. */
		async answerFor(id: string, method: string, args: unknown[]): Promise<unknown> {
			const app = (await listMiniApps()).find((candidate) => candidate.id === id);
			if (!app || app.problem) throw new Error(t('没有小程序「{id}」', { id }));
			return observeCall(app, method, args, null);
		},
		/** 新建小程序…: its name and template asked, then made. */
		create(): void {
			openDialog('newApp', { done: (asked) => asked && void makeApp(asked.name, asked.template) });
		},
		/** The 小程序 page come to: the app left open there, or their list. */
		shown(): void {
			present(current && open.get(current)?.where === 'page' ? current : null);
		},
		/** Their list, on the 小程序 page (what is open there stays open). */
		list(): void {
			present(null);
		},
		/** Opens an app by its folder name (apps/<id>), at a page of its (`entry`: a command's), as the 小程序 page. */
		async open(id: string, entry = ''): Promise<void> {
			const app = (await listMiniApps()).find((candidate) => candidate.id === id);
			if (app && !app.problem) show(app, entry);
		},
	};
}
