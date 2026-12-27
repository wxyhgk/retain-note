import { app, BaseWindow, clipboard, dialog, Menu, Notification, Tray, WebContentsView, webContents, ipcMain, screen, shell, session } from 'electron';

// The shell's own files live where the Tauri app kept its config (blog.retainnote.app), so window
// places and zoom carry over from it untouched.
try {
	app.setPath('userData', join(app.getPath('appData'), 'blog.retainnote.app'));
} catch {
	// userData is already set (a harness): the default stands.
}
// The menu bar, taskbar and dialogs say RetainNote, not the package's internal name.
app.setName('RetainNote');
// One instance at a time: a second launch (a double-click while the first is still starting) used to
// spawn its own server behind the first, and the servers then fought over the notes' AI process.
// Now it only brings this window forward.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) app.quit();
app.on('second-instance', () => revealMainWindow());
import type { IpcMainInvokeEvent } from 'electron';
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { appendFileSync, closeSync, createWriteStream, existsSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createCdpHttpBridge } from './cdp-http.js';
import { textMenu } from './text-menu.js';
import { createTray, revealSteps, type DesktopTray } from './tray.js';
import { createQuitSave } from './quit-save.js';
import { listenForUpgrade } from './windows-upgrade.js';
import { configuredNotes, fastEnvironment as makeFastEnvironment, readLoginPath, resolveNodeExecutable, startupNavigation, waitForReadyLine } from './startup.js';
import type { Server } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import type { BrowserAction, BrowserBounds, BrowserTab } from './preload-app.cjs';

type Place = { x: number; y: number; width: number; height: number };
type ServerLock = { pid: number; url: string };
type BrowserTabsPort = {
	list(): BrowserTab[];
	create(url?: string): Promise<BrowserTab>;
	select(id: string): Promise<void>;
	navigate(id: string, url: string): void;
	setBounds(id: string, bounds: BrowserBounds | null): void;
	active(): WebContentsView | null;
	close(id: string): void;
	dispose(): void;
};
type CdpBridgePort = {
	tabs(): BrowserTab[];
	handle(input: unknown): Promise<unknown>;
	snapshot(id: string): Promise<{ snapshot: string; refs: number; revision: number }>;
	screenshot(id: string): Promise<{ mediaType: 'image/png'; data: string }>;
	selection(id: string): Promise<string>;
	action(id: string, action: BrowserAction): Promise<unknown>;
};

const here = dirname(fileURLToPath(import.meta.url));
const SERVER_LOCK = '.retainnote-cache/server.json';
const SERVER_LOG = '.retainnote-cache/server.log';
const PREVIOUS_LOG = '.retainnote-cache/server.previous.log';
const EXIT_LOG = '.retainnote-cache/server-exits.log';
const SERVE = 'src/retainnote/serve.mjs';
const LIFELINE = "data:text/javascript,import{readFileSync,rmSync}from'node:fs';import{isMainThread}from'node:worker_threads';if(isMainThread)process.stdin.on('end',()=>{for(const f of[(process.env.RETAINNOTE_RUNTIME_ROOT||'.')+'/.retainnote-cache/server.json','.astro/dev.json'])try{if(JSON.parse(readFileSync(f,'utf8')).pid===process.pid)rmSync(f)}catch{}process.kill(process.pid,'SIGTERM')}).resume()";
const ZOOMS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
const REVIEW_TOKEN = randomBytes(32).toString('hex');
const BROWSER_BRIDGE_TOKEN = randomBytes(32).toString('hex');
const trustedContents = new Set<number>();
const viewOwners = new Map<number, () => BaseWindow | null>();

/** The window a trusted view lives in (its close/toggleMaximize asks go there, not always to the main window). */
function ownerWindowOf(contentsId: number): BaseWindow | null {
	return viewOwners.get(contentsId)?.() ?? baseWindow;
}
let reviewContentsId: number | null = null;
const childWindows = new Set<BaseWindow>();
const recentExits: number[] = [];
let baseWindow: BaseWindow | null = null;
let retainnoteView: WebContentsView | null = null;
let tabs: BrowserTabsPort | null = null;
let cdp: CdpBridgePort | null = null;
let browserBridge: Server | null = null;
let browserBridgeUrl: string | null = null;
let child: ChildProcess | null = null;
let currentUrl: URL | null = null;
let ownedReviewToken: string | null = null;
let appIsQuitting = false;
let mainWindowStarted = false;
// Held here for as long as the app runs: a Tray nothing refers to is collected, and its icon goes with it.
let tray: DesktopTray | null = null;

/** The RetainNote bundled into this app (`Contents/Resources/retainnote`, staged by retainnote-app/build.sh
 *  --bundled): its server and built pages, so the app runs on a machine with neither the repository nor node. */
function bundledRepo(): string | null {
	// macOS: Contents/Resources/retainnote (the executable is in Contents/MacOS); Windows/Linux
	// (the portable dir): resources/retainnote beside the executable, or ../resources beside it.
	const exeDir = dirname(process.execPath);
	for (const repo of [
		join(exeDir, '..', 'Resources', 'retainnote'),
		join(exeDir, 'resources', 'retainnote'),
		join(exeDir, '..', 'resources', 'retainnote'),
	]) {
		if (existsSync(join(repo, SERVE))) return repo;
	}
	return null;
}

function isBundledRepo(repo: string): boolean {
	const bundled = bundledRepo();
	return bundled !== null && resolve(bundled) === resolve(repo);
}

function repository(): string | null {
	if (process.env.RETAINNOTE_REPO) return resolve(process.env.RETAINNOTE_REPO);
	const bundled = bundledRepo();
	if (bundled) return bundled;
	try {
		const metadata = JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')) as { retainnoteRepo?: string };
		if (metadata.retainnoteRepo) return resolve(metadata.retainnoteRepo);
	} catch {}
	const candidate = resolve(here, '../../..');
	return existsSync(join(candidate, SERVE)) ? candidate : null;
}

/** The bundled server's node (beside retainnote/, in Resources) or the PATH one. */
function nodeFor(repo: string, environment: NodeJS.ProcessEnv): string | null {
	if (isBundledRepo(repo)) {
		// Beside retainnote/ in the app's resources: `node` (macOS/Linux) or `node.exe` (Windows).
		for (const name of ['node', 'node.exe']) {
			const bundledNode = join(dirname(repo), name);
			if (existsSync(bundledNode)) return bundledNode;
		}
	}
	return resolveNodeExecutable(environment);
}

// Let bundled Node reuse compiled modules across starts. A desktop quit sends SIGTERM,
// so flush the cache while running. Nothing is exported to terminals or other tools.
const COMPILE_CACHE = "data:text/javascript,import m from'node:module';import{isMainThread}from'node:worker_threads';if(isMainThread){m.enableCompileCache?.();setTimeout(()=>m.flushCompileCache?.(),1000).unref()}";

/** What runs in `repo`: the bundled production server (with built pages beside it) or the dev server. */
function serverProgram(repo: string): string[] {
	if (isBundledRepo(repo) && existsSync(join(repo, 'server.mjs'))) return ['--import', COMPILE_CACHE, 'server.mjs', '--desktop-review'];
	return [SERVE, '--desktop-review'];
}

/** What a bundled server needs in its environment that a repository one does not (RETAINNOTE_CLIENT etc.). */
function bundledEnvironment(repo: string, environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
	if (!isBundledRepo(repo)) return {};
	const extra: NodeJS.ProcessEnv = {
		RETAINNOTE_RUNTIME_ROOT: runtimeRoot(repo),
		RETAINNOTE_CLIENT: 'built',
		RETAINNOTE_CLIENT_DIR: join(repo, 'client'),
		RETAINNOTE_MILKDOWN_BUNDLED: '1',
		RETAINNOTE_UPDATE_DIR: environment.RETAINNOTE_UPDATE_DIR || join(app.getPath('userData'), 'module-updates'),
	};
	if (!environment.RETAINNOTE_NOTES_DIR) {
		// The Windows installer looks for the notes' AI process in the default folder only (WindowsUpgrade.cs).
		const chosen = process.platform === 'win32' ? null : configuredNotes(app.getPath('userData'));
		const notes = chosen ?? join(app.getPath('documents'), 'RetainNote');
		if (!chosen) mkdirSync(notes, { recursive: true });
		extra.RETAINNOTE_NOTES_DIR = notes;
	}
	return extra;
}

function configPath(name: string): string {
	return join(app.getPath('userData'), name);
}

function readPlace(): Place | null {
	try {
		const parsed = JSON.parse(readFileSync(configPath('windows.json'), 'utf8')) as Place & { main?: Place };
		// The Tauri app kept a map by label there; take its main window's place when that is what is found.
		const place = (parsed.main && typeof parsed.main === 'object' && Number.isFinite(parsed.main.x) ? parsed.main : parsed) as Place;
		if (![place.x, place.y, place.width, place.height].every(Number.isFinite) || place.width < 820 || place.height < 560) return null;
		const display = screen.getAllDisplays().map(({ workArea }) => {
			const overlapWidth = Math.min(place.x + place.width, workArea.x + workArea.width) - Math.max(place.x, workArea.x);
			const overlapHeight = Math.min(place.y + place.height, workArea.y + workArea.height) - Math.max(place.y, workArea.y);
			return { workArea, overlap: Math.max(0, overlapWidth) * Math.max(0, overlapHeight) };
		}).filter(({ overlap }) => overlap >= 120 * 80).sort((a, b) => b.overlap - a.overlap)[0];
		if (!display) return null;
		const { workArea } = display;
		const width = Math.min(place.width, workArea.width);
		const height = Math.min(place.height, workArea.height);
		return {
			x: Math.min(Math.max(place.x, workArea.x), workArea.x + workArea.width - width),
			y: Math.min(Math.max(place.y, workArea.y), workArea.y + workArea.height - height),
			width,
			height,
		};
	} catch {}
	return null;
}

function savePlace(): void {
	if (!baseWindow || baseWindow.isDestroyed()) return;
	mkdirSync(app.getPath('userData'), { recursive: true });
	writeFileSync(configPath('windows.json'), JSON.stringify(baseWindow.getBounds()));
}

function zoomValue(): number {
	try {
		const value = Number(readFileSync(configPath('zoom.txt'), 'utf8'));
		if (ZOOMS.includes(value)) return value;
	} catch {}
	return 1;
}

function setZoom(value: 'in' | 'out' | 'reset' | number): number {
	const now = retainnoteView?.webContents.getZoomFactor() ?? zoomValue();
	const next = typeof value === 'number' && Number.isFinite(value)
		? ZOOMS.reduce((best, size) => Math.abs(size - value) < Math.abs(best - value) ? size : best, ZOOMS[0])
		: value === 'reset' ? 1
			: value === 'in' ? ZOOMS.find((size) => size > now + 0.001) ?? now
				: [...ZOOMS].reverse().find((size) => size < now - 0.001) ?? now;
	retainnoteView?.webContents.setZoomFactor(next);
	mkdirSync(app.getPath('userData'), { recursive: true });
	writeFileSync(configPath('zoom.txt'), String(next));
	return next;
}

/** `name` in `dir`, or `name (2)` and so on when that is taken (the Tauri shell's free_name). */
function freeDownloadName(dir: string, name: string): string {
	const dot = name.lastIndexOf('.');
	const stem = dot > 0 ? name.slice(0, dot) : name;
	const ext = dot > 0 ? name.slice(dot) : '';
	for (let n = 1; ; n += 1) {
		const candidate = join(dir, n === 1 ? name : `${stem} (${n})${ext}`);
		if (!existsSync(candidate)) return candidate;
	}
}

/** Downloads from the RetainNote's page land in ~/Downloads (revealed in the Finder when done), as the Tauri shell's did. */
function wireDownloads(): void {
	session.defaultSession.on('will-download', (_event, item) => {
		const name = item.getFilename() || 'download';
		const place = freeDownloadName(app.getPath('downloads'), name);
		item.setSavePath(place);
		item.once('done', (_e, state) => {
			if (state === 'completed') shell.showItemInFolder(place);
		});
	});
}

/** The smoke test (RETAINNOTE_SMOKE_OUT=path): once the RetainNote page has loaded, record what loaded and quit. */
async function smokeFinish(): Promise<void> {
	const view = retainnoteView;
	try {
		const info = view && !view.webContents.isDestroyed()
			? await view.webContents.executeJavaScript('({ url: location.href, title: document.title, ua: navigator.userAgent, retains: Boolean(window.retainNoteDesktop) })', true)
			: null;
		if (process.env.RETAINNOTE_SMOKE_PNG && view && !view.webContents.isDestroyed()) {
			// Best effort only: a hidden window may have nothing to capture, and that must not mask the report.
			try {
				const image = await view.webContents.capturePage();
				if (!image.isEmpty()) writeFileSync(process.env.RETAINNOTE_SMOKE_PNG, image.toPNG());
			} catch {
				// No picture this run.
			}
		}
		writeFileSync(SMOKE_OUT, JSON.stringify({ ok: Boolean(info), ...(info ?? {}) }, null, '\t'));
	} catch {
		try {
			writeFileSync(SMOKE_OUT, JSON.stringify({ ok: false }, null, '\t'));
		} catch {
			// No smoke report: the run itself is the failure.
		}
	}
	appIsQuitting = true;
	stopOwnedServer();
	app.quit();
}

function trusted(event: IpcMainInvokeEvent): void {
	if (!trustedContents.has(event.sender.id)) throw new Error('unauthorized desktop IPC');
}

/** Brings the main window to the front, made again if it is gone (a second launch, the Dock, the tray). */
function revealMainWindow(): void {
	const window = baseWindow && !baseWindow.isDestroyed() ? baseWindow : null;
	const steps = revealSteps({
		platform: process.platform,
		started: mainWindowStarted,
		quitting: appIsQuitting,
		window: !window ? 'none' : window.isMinimized() ? 'minimized' : 'other',
	});
	for (const step of steps) {
		if (step === 'create') createMainWindow();
		else if (step === 'activate') {
			app.show();
			app.focus({ steal: true });
		} else window?.[step]();
	}
}

/** The tray's 新建页面: the page makes it, as its own button does. Its menu item is off while no page is there. */
function newPageFromTray(): void {
	revealMainWindow();
	const contents = retainnoteView?.webContents;
	// Disabled: the installer has had the page save and is about to quit the app (prepareUpgrade).
	if (appIsQuitting || !contents || contents.isDestroyed() || !baseWindow?.isEnabled()) return;
	contents.focus();
	contents.send('desktop:new-page');
}

function setupTray(): void {
	tray = createTray(process.platform, {
		make: (icon) => new Tray(join(app.getAppPath(), 'static', icon)),
		menu: (template) => Menu.buildFromTemplate(template),
		// app.quit() is the app menu's own 退出: before-quit below does the rest.
		act: { open: revealMainWindow, newPage: newPageFromTray, quit: () => app.quit() },
		warn: (error) => console.warn('[retainnote-electron] no tray:', error instanceof Error ? error.message : String(error)),
	});
}

function installIpc(): void {
	ipcMain.on('desktop:unsaved', (event, unsaved: unknown) => {
		if (trustedContents.has(event.sender.id)) quitSave.said(event.sender.id, unsaved === true);
	});
	ipcMain.on('desktop:tray', (event, words: unknown) => {
		if (event.sender === retainnoteView?.webContents) tray?.connected(words);
	});
	ipcMain.on('desktop:review-token', (event) => {
		event.returnValue = trustedContents.has(event.sender.id) && event.sender.id === reviewContentsId ? ownedReviewToken : null;
	});
	ipcMain.handle('desktop:window:close', (event) => {
		trusted(event);
		// The main view's close hides the main window (as its close button does); an own window's close shuts it.
		const owner = ownerWindowOf(event.sender.id);
		if (owner && owner !== baseWindow) owner.destroy();
		else baseWindow?.hide();
	});
	ipcMain.handle('desktop:window:toggle-maximize', (event) => {
		trusted(event);
		const owner = ownerWindowOf(event.sender.id);
		if (!owner || owner.isDestroyed()) return;
		if (owner.isMaximized()) owner.unmaximize();
		else owner.maximize();
	});
	ipcMain.handle('desktop:window:zoom', (event, value: 'in' | 'out' | 'reset' | number) => {
		trusted(event);
		return setZoom(value);
	});
	ipcMain.handle('desktop:window:notify', (event, input: { title?: unknown; body?: unknown }) => {
		trusted(event);
		if (!Notification.isSupported()) return;
		new Notification({ title: String(input?.title ?? '').slice(0, 160), body: String(input?.body ?? '').slice(0, 1200) }).show();
	});
	ipcMain.handle('desktop:window:choose', async (event, action: 'rescue' | 'wait') => {
		trusted(event);
		if (action === 'rescue') return rescue();
		return startOrReuse();
	});
	ipcMain.handle('desktop:browser:list', (event) => { trusted(event); return cdp?.tabs() ?? tabs?.list() ?? []; });
	ipcMain.handle('desktop:browser:create', async (event, url?: string) => { trusted(event); return (await requireTabs().create(url)).id; });
	ipcMain.handle('desktop:browser:select', (event, id: string) => { trusted(event); return requireTabs().select(validId(id)); });
	ipcMain.handle('desktop:browser:navigate', (event, id: string, url: string) => { trusted(event); requireTabs().navigate(validId(id), String(url)); });
	ipcMain.handle('desktop:browser:bounds', (event, id: string, bounds: BrowserBounds | null) => {
		trusted(event);
		if (bounds && ![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)) throw new Error('invalid bounds');
		requireTabs().setBounds(validId(id), bounds);
	});
	ipcMain.handle('desktop:browser:close', (event, id: string) => { trusted(event); requireTabs().close(validId(id)); });
	ipcMain.handle('desktop:browser:history', async (event, id: string, action: 'back' | 'forward' | 'reload') => {
		trusted(event);
		const manager = requireTabs();
		await manager.select(validId(id));
		const view = manager.active();
		if (!view) throw new Error('tab not found');
		if (action === 'back' && view.webContents.canGoBack()) view.webContents.goBack();
		else if (action === 'forward' && view.webContents.canGoForward()) view.webContents.goForward();
		else if (action === 'reload') view.webContents.reload();
		else if (action !== 'back' && action !== 'forward') throw new Error('invalid history action');
	});
	ipcMain.handle('desktop:browser:action', (event, id: string, action: BrowserAction) => { trusted(event); return requireCdp().action(validId(id), action); });
	ipcMain.handle('desktop:browser:snapshot', async (event, id: string) => {
		trusted(event);
		const tab = requireCdp().tabs().find((entry) => entry.id === validId(id));
		if (!tab) throw new Error('tab not found');
		return { ...await requireCdp().snapshot(tab.id), url: tab.url, title: tab.title };
	});
	ipcMain.handle('desktop:browser:screenshot', (event, id: string) => { trusted(event); return requireCdp().screenshot(validId(id)); });
	ipcMain.handle('desktop:browser:selection', (event, id: string) => { trusted(event); return requireCdp().selection(validId(id)); });
}

async function startBrowserBridge(): Promise<void> {
	if (browserBridgeUrl) return;
	const server = createCdpHttpBridge(BROWSER_BRIDGE_TOKEN, (input) => requireCdp().handle(input));
	await new Promise<void>((resolveListen, reject) => {
		server.once('error', reject);
		server.listen(0, '127.0.0.1', () => {
			server.removeListener('error', reject);
			resolveListen();
		});
	});
	const address = server.address();
	if (!address || typeof address === 'string') {
		server.close();
		throw new Error('Browser bridge failed to bind to loopback');
	}
	browserBridge = server;
	browserBridgeUrl = 'http://127.0.0.1:' + address.port + '/';
}

function browserBridgeEnvironment(): NodeJS.ProcessEnv {
	return browserBridgeUrl ? {
		RETAINNOTE_BROWSER_BRIDGE_URL: browserBridgeUrl,
		RETAINNOTE_BROWSER_BRIDGE_TOKEN: BROWSER_BRIDGE_TOKEN,
	} : {};
}

function validId(id: string): string {
	if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/u.test(id)) throw new Error('invalid tab id');
	return id;
}

function requireTabs(): BrowserTabsPort {
	if (!tabs) throw new Error('Browser tabs are not ready');
	return tabs;
}

function requireCdp(): CdpBridgePort {
	if (!cdp) throw new Error('Browser CDP is not ready');
	return cdp;
}

function trustedView(owner?: () => BaseWindow | null): WebContentsView {
	const view = new WebContentsView({
		webPreferences: {
			preload: resolve(here, 'preload-app.cjs'),
			contextIsolation: true,
			sandbox: true,
			nodeIntegration: false,
			// Frames are drawn and swapped for the whole window even while a view is backgrounded (Electron docs): a view's page must not sit at visibilityState "hidden" unpresented.
			backgroundThrottling: false,
		},
	});
	const { id } = view.webContents;
	trustedContents.add(id);
	view.webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => { if (isMainFrame && !isSameDocument) quitSave.gone(id); });
	view.webContents.on('render-process-gone', () => quitSave.gone(id));
	if (owner) viewOwners.set(view.webContents.id, owner);
	view.webContents.once('destroyed', () => {
		trustedContents.delete(id);
		viewOwners.delete(id);
		quitSave.gone(id);
	});
	const contents = view.webContents;
	contents.on('context-menu', (_event, asked) => {
		const items = textMenu(asked, {
			replace: (word) => contents.replaceMisspelling(word),
			learn: (word) => { contents.session.addWordToSpellCheckerDictionary(word); },
			copyImage: (x, y) => contents.copyImageAt(x, y),
			copyText: (text) => clipboard.writeText(text),
			open: (url) => { void shell.openExternal(url); },
		});
		if (items.length) Menu.buildFromTemplate(items).popup();
	});
	view.webContents.setWindowOpenHandler(({ url }) => {
		const parsed = new URL(url);
		if (isOwnWindowUrl(parsed)) {
			void openOwnWindow(url);
		} else if (['http:', 'https:'].includes(parsed.protocol)) {
			void shell.openExternal(url);
		}
		return { action: 'deny' };
	});
	view.webContents.on('will-navigate', (event, target) => {
		if (allowedRetainNoteUrl(target)) return;
		event.preventDefault();
		// The page's own asks to the shell (notify / close), as retainnote-action:// URLs.
		let parsed: URL | null = null;
		try {
			parsed = new URL(target);
		} catch {
			// Not a URL the shell answers: nothing.
		}
		if (parsed?.protocol === 'retainnote-action:') {
			if (parsed.hostname === 'notify') {
				if (!Notification.isSupported()) return;
				if (baseWindow?.isFocused()) return;
				const notice = new Notification({
					title: (parsed.searchParams.get('title') || 'RetainNote').slice(0, 160),
					body: (parsed.searchParams.get('body') || '').slice(0, 1200),
				});
				notice.once('click', () => {
					const win = owner?.() ?? baseWindow;
					win?.show();
					win?.focus();
				});
				notice.show();
			} else if (parsed.hostname === 'close') {
				const win = owner?.();
				if (win && win !== baseWindow) win.destroy();
				else baseWindow?.hide();
			}
			return;
		}
		// A link out of the RetainNote goes to the system browser, as the Tauri shell did.
		if (parsed && ['http:', 'https:'].includes(parsed.protocol)) void shell.openExternal(target);
	});
	return view;
}

/**
 * Windows: the first page can sit loaded-but-unpainted (blank) until the window is resized while active.
 * A focused maximize/restore cycle after the page has mounted forces a fresh native surface for its view.
 */
function repaintRetainnoteWindow(): void {
	if (!baseWindow || baseWindow.isDestroyed() || !retainnoteView || retainnoteView.webContents.isDestroyed()) return;
	if (!baseWindow.isVisible()) baseWindow.show();
	baseWindow.focus();
	retainnoteView.setVisible(true);
	retainnoteView.webContents.focus();
	const wasMaximized = baseWindow.isMaximized();
	baseWindow.maximize();
	setTimeout(() => {
		if (!baseWindow || baseWindow.isDestroyed()) return;
		if (!wasMaximized) baseWindow.unmaximize();
		if (!retainnoteView || retainnoteView.webContents.isDestroyed()) return;
		const bounds = baseWindow.contentView.getBounds();
		if (bounds.width > 0 && bounds.height > 0) retainnoteView.setBounds(bounds);
		retainnoteView.webContents.invalidate();
	}, 1000);
}

function allowedRetainNoteUrl(value: string): boolean {
	if (value === pathToFileURL(startPagePath()).href) return true;
	if (!currentUrl) return false;
	try {
		const target = new URL(value);
		return target.origin === currentUrl.origin && (target.pathname === '/retainnote' || target.pathname === '/retainnote/window');
	} catch { return false; }
}

function isOwnWindowUrl(target: URL): boolean {
	return Boolean(currentUrl && target.origin === currentUrl.origin && target.pathname === '/retainnote/window');
}

async function openOwnWindow(value: string): Promise<void> {
	const url = new URL(value);
	if (!isOwnWindowUrl(url)) return;
	const width = Math.max(280, Math.min(2400, Number(url.searchParams.get('w')) || 460));
	const height = Math.max(220, Math.min(1800, Number(url.searchParams.get('h')) || 760));
	const window = new BaseWindow({ title: url.searchParams.get('title') || 'RetainNote', icon: windowIcon(), width, height, show: false });
	hideMenuBar(window);
	childWindows.add(window);
	window.on('closed', () => { childWindows.delete(window); savePlace(); });
	const view = trustedView(() => window);
	window.contentView.addChildView(view);
	view.setBounds({ x: 0, y: 0, width, height });
	view.webContents.once('did-finish-load', () => { if (!window.isDestroyed()) window.show(); });
	const closeFromPage = () => window.close();
	view.webContents.on('page-title-updated', (_event, title) => { if (title === 'retainnote:close') closeFromPage(); });
	await view.webContents.loadURL(url.href);
	view.webContents.setZoomFactor(zoomValue());
}

function windowIcon(): string {
	return join(app.getAppPath(), 'static', 'icon.png');
}

function startPagePath(): string {
	return join(app.getAppPath(), 'static', 'start.html');
}

const navigateMain = startupNavigation();

function showStartPage(message: string, canRescue: boolean): void {
	const contents = retainnoteView?.webContents;
	if (!contents || contents.isDestroyed()) return;
	void navigateMain(async () => {
		if (contents.isDestroyed()) return;
		await contents.loadFile(startPagePath());
		if (!contents.isDestroyed()) await contents.executeJavaScript('window.retainnoteStatus?.(' + JSON.stringify(message) + ',' + JSON.stringify(canRescue) + ')');
	}).catch((error) => console.warn('RetainNote start page:', error));
}

function showWorkspace(url: URL): Promise<void> {
	const contents = retainnoteView?.webContents;
	return navigateMain(async () => {
		if (contents && !contents.isDestroyed()) await contents.loadURL(url.href);
	});
}

// /Applications and /opt are not writable by ordinary users. The Windows
// installer is per-user, so its existing service discovery path can stay.
function runtimeRoot(repo: string): string {
	return process.platform !== 'win32' && isBundledRepo(repo) ? app.getPath('userData') : repo;
}

function readLock(repo: string): ServerLock | null {
	try {
		const lock = JSON.parse(readFileSync(join(runtimeRoot(repo), SERVER_LOCK), 'utf8')) as ServerLock;
		if (!Number.isSafeInteger(lock.pid) || lock.pid < 1 || typeof lock.url !== 'string') return null;
		const url = new URL(lock.url);
		if (!['http:', 'https:'].includes(url.protocol) || !['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname)) return null;
		return lock;
	} catch { return null; }
}

function processAlive(pid: number): boolean {
	try { process.kill(pid, 0); return true; }
	catch (error) { return (error as NodeJS.ErrnoException).code === 'EPERM'; }
}

function running(repo: string): ServerLock | null {
	const lock = readLock(repo);
	return lock && processAlive(lock.pid) ? lock : null;
}

function cachedLoginPath(): string | null {
	try {
		const value = readFileSync(configPath('login-path.txt'), 'utf8').trim();
		return value && value.length < 64_000 && !value.includes('\0') ? value : null;
	} catch {
		return null;
}
}

function rememberLoginPath(value: string | null): void {
	if (!value || value.length >= 64_000 || value.includes('\0')) return;
	try {
		const path = configPath('login-path.txt');
		writeFileSync(path + '.tmp', value, { mode: 0o600 });
		renameSync(path + '.tmp', path);
	} catch {
		// A missing cache only makes future starts use the fast fallback again.
	}
}

function fastEnvironment(): NodeJS.ProcessEnv {
	return makeFastEnvironment(process.env, cachedLoginPath());
}

function refreshLoginPath(environment: NodeJS.ProcessEnv): void {
	if (process.platform === 'win32') return;
	const shell = process.env.SHELL || '/bin/zsh';
	void readLoginPath(shell, environment).then(rememberLoginPath);
}

function localUrl(value: string): URL {
	const url = new URL(value);
	if (!['http:', 'https:'].includes(url.protocol) || !['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname)) throw new Error('RetainNote 服务器必须监听本机地址');
	return url;
}

async function waitFor(url: URL, milliseconds: number): Promise<void> {
	const deadline = Date.now() + milliseconds;
	const hosts = url.hostname === 'localhost'
		? ['localhost', '[::1]', '127.0.0.1']
		: url.hostname === '127.0.0.1'
			? ['127.0.0.1', '[::1]', 'localhost']
			: ['[::1]', 'localhost', '127.0.0.1'];
	const candidates = hosts.map((host) => {
		const candidate = new URL(url.href);
		candidate.hostname = host;
		return candidate;
	});
	let lastError: unknown;
	while (Date.now() < deadline) {
		const checks = await Promise.allSettled(candidates.map(async (candidate) => {
			const result = await fetch(new URL('/api/retainnote/started', candidate), { signal: AbortSignal.timeout(1200) });
			return result.ok;
		}));
		if (checks.some((check) => check.status === 'fulfilled' && check.value)) return;
		const failed = checks.find((check): check is PromiseRejectedResult => check.status === 'rejected');
		if (failed) lastError = failed.reason;
		await new Promise((resolve) => setTimeout(resolve, 400));
	}
	throw new Error('RetainNote 服务器一直没有完成启动' + (lastError instanceof Error ? '：' + lastError.message : ''));
}

async function startServer(repo: string): Promise<URL> {
	const folder = join(runtimeRoot(repo), '.retainnote-cache');
	mkdirSync(folder, { recursive: true });
	try { renameSync(join(runtimeRoot(repo), SERVER_LOG), join(runtimeRoot(repo), PREVIOUS_LOG)); } catch {}
	let environment = fastEnvironment();
	const node = nodeFor(repo, environment);
	if (!node) throw new Error('找不到 node。在终端里安装 Node.js 后再打开 RetainNote。');
	const log = openSync(join(runtimeRoot(repo), SERVER_LOG), 'w');
	const processChild = spawn(node, ['--import', LIFELINE, ...serverProgram(repo)], {
		cwd: repo,
		env: { ...environment, ...bundledEnvironment(repo, environment), ...browserBridgeEnvironment(), ASTRO_DEV_BACKGROUND: '1' },
		stdio: ['pipe', 'pipe', log],
		windowsHide: true,
	});
	closeSync(log);
	const stdoutLog = createWriteStream(join(runtimeRoot(repo), SERVER_LOG), { flags: 'a' });
	processChild.stdout?.pipe(stdoutLog, { end: false });
	processChild.once('close', () => stdoutLog.end());
	child = processChild;
	ownedReviewToken = REVIEW_TOKEN;
	processChild.stdin?.write('retainnote-review ' + REVIEW_TOKEN + '\n');
	refreshLoginPath(environment);
	let readyUrl: URL;
	try {
		readyUrl = await waitForReadyLine(processChild, processChild.stdout!, 90_000);
		const lock = running(repo);
		if (!lock || lock.pid !== processChild.pid) throw new Error('RetainNote 服务器就绪信号与本机进程记录不一致');
		currentUrl = localUrl(lock.url);
		if (readyUrl.origin !== currentUrl.origin) throw new Error('RetainNote 服务器就绪地址与进程记录不一致');
	} catch (error) {
		processChild.kill();
		ownedReviewToken = null;
		if (child === processChild) child = null;
		throw new Error(`${error instanceof Error ? error.message : 'RetainNote 服务器未能启动'}。查看 .retainnote-cache/server.log`);
	}
	monitorServer(processChild, repo);
	return new URL('retainnote', currentUrl);
}

/** The start in flight, shared: every caller (the window made, the start page's retry, the monitor's
 * restart) awaits the same one instead of spawning another server behind it while it starts. */
let startingServer: Promise<void> | null = null;
function startOrReuse(): Promise<void> {
	startingServer ??= startOrReuseOnce().finally(() => {
		startingServer = null;
	});
	return startingServer;
}

async function startOrReuseOnce(): Promise<void> {
	const repo = repository();
	if (!repo || !existsSync(join(repo, SERVE))) {
		showStartPage('找不到 RetainNote 仓库。请在 RetainNote 仓库中运行 tools/retainnote-electron/build.sh，或设置 RETAINNOTE_REPO。', false);
		return;
	}
	try {
		let url: URL;
		const lock = running(repo);
		if (lock) {
			ownedReviewToken = null;
			const base = localUrl(lock.url);
			url = new URL('retainnote', base);
			await waitFor(url, 60_000);
		} else {
			url = await startServer(repo);
		}
		await firstWindow;
		currentUrl = new URL(url.origin);
		await showWorkspace(url);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		await firstWindow;
		showStartPage(message, lastGoodCommit(repo) !== null);
	}
}

function lastGoodCommit(repo: string): string | null {
	try {
		const value = JSON.parse(readFileSync(join(repo, '.retainnote-cache/last-good.json'), 'utf8')) as { commit?: string };
		return typeof value.commit === 'string' && /^[a-f0-9]{7,64}$/iu.test(value.commit) ? value.commit : null;
	} catch { return null; }
}

function git(repo: string, args: string[]): Buffer {
	const result = spawnSync('git', ['-C', repo, ...args], { encoding: 'buffer', timeout: 30_000, windowsHide: true });
	if (result.status !== 0) throw new Error((result.stderr ?? Buffer.alloc(0)).toString('utf8').trim() || 'git command failed');
	return result.stdout ?? Buffer.alloc(0);
}

async function prepareRescue(repo: string, commit: string): Promise<string> {
	const rescuePath = join(repo, '.retainnote-cache/rescue');
	const top = git(repo, ['rev-parse', '--show-toplevel']).toString('utf8').trim();
	const prefix = git(repo, ['rev-parse', '--show-prefix']).toString('utf8').trim();
	const tree = commit + ':' + prefix;
	const archive = git(top, ['archive', '--format=tar', tree]);
	mkdirSync(rescuePath, { recursive: true });
	const extractor = spawn('tar', ['-x', '-C', rescuePath], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
	const errors: Buffer[] = [];
	extractor.stderr?.on('data', (chunk: Buffer) => errors.push(chunk));
	extractor.stdin?.end(archive);
	const code = await new Promise<number>((resolve, reject) => {
		extractor.once('error', reject);
		extractor.once('close', (status) => resolve(status ?? 1));
	});
	if (code !== 0) throw new Error(Buffer.concat(errors).toString('utf8') || '恢复目录解包失败');
	for (const path of ['blog', 'apps', 'chats', '.retainnote-settings.json', '.retainnote-trash', '.retainnote-local.json', 'node_modules', 'third_party/milkdown']) {
		const source = join(repo, path);
		const destination = join(rescuePath, path);
		if (!existsSync(source)) continue;
		const { lstatSync, rmSync, symlinkSync } = await import('node:fs');
		try { rmSync(destination, { recursive: true, force: true }); } catch {}
		mkdirSync(dirname(destination), { recursive: true });
		symlinkSync(source, destination, lstatSync(source).isDirectory() ? 'dir' : 'file');
	}
	return rescuePath;
}

async function rescue(): Promise<void> {
	const repo = repository();
	const commit = repo && lastGoodCommit(repo);
	if (!repo || !commit) return showStartPage('还没有记下能正常启动的版本，没法自动退回。', false);
	showStartPage('正在准备上次能正常启动的版本…', false);
	try {
		stopOwnedServer();
		const rescueRepo = await prepareRescue(repo, commit);
		process.env.RETAINNOTE_RESCUE = '1';
		const environment = fastEnvironment();
		const node = nodeFor(rescueRepo, environment);
		if (!node) throw new Error('找不到 node。在终端里安装 Node.js 后再打开 RetainNote。');
		const processChild = spawn(node, ['--import', LIFELINE, ...serverProgram(rescueRepo)], {
			cwd: rescueRepo,
			env: { ...environment, ...bundledEnvironment(rescueRepo, environment), ...browserBridgeEnvironment(), RETAINNOTE_RESCUE: '1', ASTRO_DEV_BACKGROUND: '1' },
			stdio: ['pipe', 'pipe', 'ignore'],
			windowsHide: true,
		});
		child = processChild;
		ownedReviewToken = REVIEW_TOKEN;
		processChild.stdin?.write('retainnote-review ' + REVIEW_TOKEN + '\n');
		const stdoutLog = createWriteStream(join(rescueRepo, '.retainnote-cache/server.log'), { flags: 'a' });
		processChild.stdout?.pipe(stdoutLog, { end: false });
		processChild.once('close', () => stdoutLog.end());
		refreshLoginPath(environment);
		let url: URL;
		try {
			const ready = await waitForReadyLine(processChild, processChild.stdout!, 90_000);
			const lock = running(rescueRepo);
			if (!lock || lock.pid !== processChild.pid) throw new Error('安全模式服务器没有启动');
			url = new URL('retainnote?safe=rescue', localUrl(lock.url));
			if (ready.origin !== url.origin) throw new Error('安全模式服务器就绪地址与进程记录不一致');
		} catch (error) {
			processChild.kill();
			if (child === processChild) child = null;
			ownedReviewToken = null;
			throw error;
		}
		currentUrl = new URL(url.origin);
		await showWorkspace(url);
		monitorServer(processChild, rescueRepo);
	} catch (error) {
		showStartPage(error instanceof Error ? error.message : String(error), false);
	}
}

function monitorServer(processChild: ChildProcess, repo: string): void {
	processChild.once('close', (code, signal) => {
		if (child !== processChild || appIsQuitting) return;
		child = null;
		recentExits.splice(0, recentExits.length, ...recentExits.filter((time) => Date.now() - time < 120_000), Date.now());
		appendFileSync(join(runtimeRoot(repo), EXIT_LOG), 'RetainNote 服务器退出：' + (signal ?? code ?? 'unknown') + '\n');
		if (recentExits.length > 3) {
			showStartPage('服务器两分钟内多次退出，停止自动重启。查看 .retainnote-cache/server-exits.log。', false);
			return;
		}
		setTimeout(() => void startOrReuse(), 800).unref();
	});
}

function stopOwnedServer(): void {
	const owned = child;
	child = null;
	if (!owned || owned.exitCode !== null || owned.signalCode !== null) return;
	owned.stdin?.end();
	const timer = setTimeout(() => {
		if (owned.exitCode === null && owned.signalCode === null) owned.kill('SIGTERM');
	}, 5000);
	owned.once('close', () => clearTimeout(timer));
}

function prepareUpgrade(): Promise<boolean> {
	const view = retainnoteView?.webContents;
	const win = baseWindow;
	// A detached view could have edits of its own. Do not silently discard it.
	if (!view || !win || view.isDestroyed() || childWindows.size || appIsQuitting || view.isLoadingMainFrame()) {
		return Promise.resolve(false);
	}
	win.setEnabled(false);
	return askToSave(view).then((saved) => saved && !childWindows.size);
}

/** Has a page save what is written on it; false when it could not, or said nothing in time. */
function askToSave(view: Electron.WebContents): Promise<boolean> {
	const request = randomBytes(16).toString('hex');
	return new Promise(resolveSave => {
		const finish = (ok: boolean) => {
			clearTimeout(timeout);
			ipcMain.off('desktop:upgrade-ready', replied);
			resolveSave(ok);
		};
		const replied = (event: Electron.IpcMainEvent, id: string, saved: boolean) => {
			if (event.sender === view && id === request) finish(saved === true);
		};
		const timeout = setTimeout(() => finish(false), 8000);
		ipcMain.on('desktop:upgrade-ready', replied);
		view.send('desktop:prepare-upgrade', request);
	});
}

const quitSave = createQuitSave({
	save: (id) => {
		const contents = webContents.fromId(id);
		return contents && !contents.isDestroyed() ? askToSave(contents) : Promise.resolve(false);
	},
	quitAnyway: async () => {
		revealMainWindow();
		const options: Electron.MessageBoxOptions = {
			type: 'warning',
			message: '还有内容没保存，先不退出',
			detail: '刚写的内容没能保存。回到页面看看保存状态，处理好再退出。仍要退出的话，没保存的内容会丢失。',
			buttons: ['返回', '仍要退出'],
			defaultId: 0,
			cancelId: 0,
			noLink: true,
		};
		const { response } = await (baseWindow && !baseWindow.isDestroyed() ? dialog.showMessageBox(baseWindow, options) : dialog.showMessageBox(options));
		return response === 1;
	},
	quit: () => app.quit(),
});

function setupMenu(): void {
	const template: Electron.MenuItemConstructorOptions[] = [
		{ role: 'appMenu' },
		{ role: 'editMenu' },
		{ label: '视图', submenu: [
			{ label: '放大', accelerator: 'CmdOrCtrl+=', click: () => { setZoom('in'); } },
			{ label: '缩小', accelerator: 'CmdOrCtrl+-', click: () => { setZoom('out'); } },
			{ label: '实际大小', accelerator: 'CmdOrCtrl+0', click: () => { setZoom('reset'); } },
		] },
		{ role: 'windowMenu' },
	];
	Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/** Windows only: the menu bar is not shown (the page's own bar is the interface); the menu stays for its
 * shortcuts (zoom), and Alt brings it back for a moment. macOS keeps the system menu as it is. */
function hideMenuBar(window: BaseWindow): void {
	if (process.platform !== 'win32') return;
	window.setMenuBarVisibility(false);
	window.setAutoHideMenuBar(true);
}

async function attachBrowserServices(window: BaseWindow): Promise<void> {
	try {
		const tabsModule = await import(new URL('./browser-tabs.js', import.meta.url).href) as { BrowserTabs: new (window: BaseWindow, options: { WebContentsView: typeof WebContentsView; session: typeof session }) => BrowserTabsPort };
		const cdpModule = await import(new URL('./cdp-bridge.js', import.meta.url).href) as { CdpBridge: new (tabs: BrowserTabsPort) => CdpBridgePort };
		tabs = new tabsModule.BrowserTabs(window, { WebContentsView, session });
		cdp = new cdpModule.CdpBridge(tabs);
	} catch (error) {
		console.warn('[retainnote-electron] browser tabs are unavailable:', error instanceof Error ? error.message : String(error));
	}
}

const SMOKE_OUT = process.env.RETAINNOTE_SMOKE_OUT || '';
const smokeMode = Boolean(SMOKE_OUT || process.env.RETAINNOTE_SMOKE);

function createMainWindow(): void {
	mainWindowStarted = true;
	const saved = readPlace();
	// No native title bar (macOS only; Windows/Linux keep their native frame and caption buttons): the page's
	// own bar is the title bar, and the traffic lights sit over its left end, where the page leaves them room
	// (html.is-electron-mac's padding-left, -webkit-app-region drag on the bar).
	baseWindow = new BaseWindow({
		title: 'RetainNote',
		icon: windowIcon(),
		width: saved?.width ?? 1440,
		height: saved?.height ?? 900,
		minWidth: 820,
		minHeight: 560,
		// Shown at creation, before any loadURL: a page loaded while hidden can sit unpresented (blank) on Windows; the start page shows meanwhile.
		show: !smokeMode || Boolean(process.env.RETAINNOTE_SMOKE_PNG),
		...(process.platform === 'darwin' ? { titleBarStyle: 'hidden' as const, trafficLightPosition: { x: 13, y: 11 } } : {}),
		...(saved ? { x: saved.x, y: saved.y } : {}),
	});
	hideMenuBar(baseWindow);
	retainnoteView = trustedView(() => baseWindow);
	reviewContentsId = retainnoteView.webContents.id;
	baseWindow.contentView.addChildView(retainnoteView);
	retainnoteView.webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
		if (isMainFrame && !isSameDocument) tray?.disconnected();
	});
	retainnoteView.webContents.on('render-process-gone', () => tray?.disconnected());
	retainnoteView.webContents.once('destroyed', () => tray?.disconnected());
	// At creation on Windows the content view may not be laid out yet (0x0); sizing the view then leaves it blank until the next resize.
	const syncView = () => {
		if (!baseWindow || baseWindow.isDestroyed() || !retainnoteView || retainnoteView.webContents.isDestroyed()) return;
		const bounds = baseWindow.contentView.getBounds();
		if (bounds.width > 0 && bounds.height > 0) retainnoteView.setBounds(bounds);
		retainnoteView.setVisible(true);
	};
	syncView();
	baseWindow.on('show', syncView);
	baseWindow.on('restore', syncView);
	baseWindow.on('maximize', syncView);
	baseWindow.on('focus', syncView);
	let repainted = false;
	const repaintWindow = repaintRetainnoteWindow;
	retainnoteView.webContents.on('did-finish-load', () => {
		syncView();
		if (baseWindow && !baseWindow.isDestroyed() && !baseWindow.isVisible()) baseWindow.show();
		// Windows: the first page can sit loaded-but-unpainted (blank) until the window is resized while active; a focused maximize/restore cycle forces the surface.
		if (!repainted && baseWindow && !baseWindow.isDestroyed()) {
			try {
				if (new URL(retainnoteView!.webContents.getURL()).pathname === '/retainnote') {
					// The page can sit at visibilityState "hidden" (its frames unpresented) long after load, until a resize while active:
					// repaint once it first reports visible, with timed fallbacks if it never does.
					let tries = 0;
					const poll = setInterval(async () => {
						tries += 1;
						const view = retainnoteView;
						if (!baseWindow || baseWindow.isDestroyed() || !view || view.webContents.isDestroyed() || tries > 24) {
							clearInterval(poll);
							if (baseWindow && !baseWindow.isDestroyed() && process.platform === 'win32') baseWindow.setAlwaysOnTop(false);
							if (!repainted) { repainted = true; repaintWindow(); }
							return;
						}
						let visible = false;
						try {
							visible = await view.webContents.executeJavaScript('document.visibilityState') === 'visible';
						} catch {}
						if (visible) {
							clearInterval(poll);
							if (process.platform === 'win32') baseWindow.setAlwaysOnTop(false);
						} else {
							// Still judged hidden/occluded: raise z-order (the occlusion tracker recomputes) until it flips.
							baseWindow.moveTop();
							if (process.platform === 'win32') baseWindow.setAlwaysOnTop(true);
							view.setVisible(true);
							if (tries === 12 || tries === 24) repaintWindow();
						}
					}, 5000);
					poll.unref?.();
				}
			} catch {
				// Still on the start page (the server is starting): the next load is the one.
			}
		}
		// Windows: a view sized before the window's first frame can stay unpainted (blank) until a resize; nudge it by a pixel to force a fresh surface.
		{
			const contents = retainnoteView?.webContents;
			if (contents && !contents.isDestroyed()) {
				contents.invalidate();
				const bounds = baseWindow?.contentView.getBounds();
				if (bounds && bounds.width > 1 && bounds.height > 0) {
					retainnoteView?.setBounds({ ...bounds, width: bounds.width - 1 });
					setTimeout(syncView, 60);
				}
			}
		}
		retainnoteView?.webContents.setZoomFactor(zoomValue());
		if (smokeMode && currentUrl && retainnoteView && !retainnoteView.webContents.isDestroyed()) {
			try {
				if (new URL(retainnoteView.webContents.getURL()).pathname === '/retainnote') void smokeFinish();
			} catch {
				// Still on the start page (the server is starting): the next load is the one.
			}
		}
	});
	baseWindow.on('resize', () => {
		syncView();
		savePlace();
	});
	baseWindow.on('move', savePlace);
	baseWindow.on('close', (event) => {
		if (appIsQuitting) return;
		event.preventDefault();
		savePlace();
		baseWindow?.hide();
	});
	baseWindow.on('closed', () => { baseWindow = null; retainnoteView = null; });
	// The start page shows (and the page loads) while the window is already displayed, never while hidden.
	showStartPage('正在启动 RetainNote 服务器…', false);
	// 内置浏览器先下线：不装标签宿主、不开桥接（服务器也就不注册 AI 的浏览器工具）；
	// attachBrowserServices/startBrowserBridge 保留，恢复时把这段换回去即可。
	void startOrReuse().catch((error) => showStartPage(error instanceof Error ? error.message : String(error), false));
}

installIpc();
setupMenu();
// Windows: a BaseWindow's content views are not force-shown like a BrowserWindow's own webContents, so Chromium's
// native occlusion tracker decides their visibility - and under a remote/virtual display it falsely reports the
// (actually visible) window as occluded, leaving the first page loaded but never presented (blank until a resize).
if (process.platform === 'win32') {
	app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
	app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
}
const firstWindow = app.whenReady().then(() => {
	if (!gotSingleInstanceLock) return;
	wireDownloads();
	createMainWindow();
	setupTray();
	if (process.platform === 'win32' && app.isPackaged && !process.env.RETAINNOTE_REPO) {
		const repo = bundledRepo();
		if (repo) {
			const dispose = listenForUpgrade(join(repo, '.retainnote-cache'), prepareUpgrade,
				() => baseWindow?.setEnabled(true), () => app.quit());
			// Not at before-quit: a quit put off (quitSave) goes on answering the installer.
			app.once('will-quit', dispose);
		}
	}
	app.on('activate', revealMainWindow);
});
// Only the lock owner may start the packaged server. Overlap Node startup with
// Electron initialization. createMainWindow joins this same in-flight start.
if (gotSingleInstanceLock && !process.env.RETAINNOTE_REPO && bundledRepo()) void startOrReuse();
app.on('before-quit', (event) => {
	// First what is not saved: the server that saves it is stopped below.
	if (!appIsQuitting && quitSave.putOff()) {
		event.preventDefault();
		return;
	}
	appIsQuitting = true;
	savePlace();
	for (const window of childWindows) if (!window.isDestroyed()) window.destroy();
	tabs?.dispose();
	browserBridge?.close();
	browserBridge = null;
	browserBridgeUrl = null;
	stopOwnedServer();
});
// Not in before-quit: what stops a quit after it would leave the app running without its icon.
app.on('will-quit', () => {
	tray?.dispose();
	tray = null;
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
