import { renderToString } from 'react-dom/server';
import { ChevronDown, ChevronUp, RotateCw, Search, X } from 'lucide-react';
import type { ReactElement } from 'react';

import { SITE_TITLE } from '../../consts';
import { PAGES } from './page-styles.mjs';
import { earlyWatch } from './early-watch.mjs';
import { ArticleRepository } from '../server/articles/article-repository.mjs';
import { initialPageVersion, retainnoteBlogRoot } from '../server/articles/page-version.mjs';
import { LocaleSettings, retainnoteSettingsFile } from '../server/locale-settings.mjs';
import { setLocale, t } from '@blog/i18n/index.mjs';
import { askedLocales } from '@blog/i18n/server.mjs';
import { SideTabs } from '../shell/SideTabs';
import { Sidebar } from '../shell/Sidebar';
import { TopBar } from '../shell/TopBar';
import { createHeaderState } from '../pages/header/header-state';
import { PageHeader } from '../pages/header/PageHeader';
import { createFilePanelState } from '../files/panel/file-panel-state';
import { FilePanel } from '../files/panel/FilePanel';
import { STORED } from '../common/kept';
import { SIDEBAR_WIDTH } from '../shell/sidebar-sizes';
// KaTeX draws nothing until its fonts are in: the ones most formulas use, asked for with the page.
import katexMain from 'katex/dist/fonts/KaTeX_Main-Regular.woff2?url';
import katexMath from 'katex/dist/fonts/KaTeX_Math-Italic.woff2?url';
import katexSize1 from 'katex/dist/fonts/KaTeX_Size1-Regular.woff2?url';
import katexSize2 from 'katex/dist/fonts/KaTeX_Size2-Regular.woff2?url';
import katexAms from 'katex/dist/fonts/KaTeX_AMS-Regular.woff2?url';

/**
 * The RetainNote's pages, drawn on its own server (serve.mjs): /retainnote, and /retainnote/window (a 小程序 or the AI in a window
 * of its own). What React draws of the shell is drawn here first (its first picture), then by the page's script
 * (mount.tsx) from then on.
 */

const escape = (text: string) => text.replace(/[&<>"]/gu, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[character]!);
const html = (element: ReactElement) => renderToString(element);
/** A key of what the RetainNote keeps in the browser (common/kept.ts), as the page's scripts write it. */
const stored = (key: keyof typeof STORED) => JSON.stringify(STORED[key]);
/** Where the server puts the page's stylesheets (serve.mjs: each in the page, as Vite keeps it, its order kept). */
export const STYLES = '<!--retainnote:styles-->';

/**
 * The AI panel's card asking the author's leave (允许/拒绝) kept seen and pressable whatever a plugin's or 改装's CSS
 * says (they may restyle it, not hide it: a 改装 is written by an AI): the first cascade layer of the page, before any
 * stylesheet, its declarations important. An important declaration of an earlier layer wins over one of any later
 * layer and over any outside layers (unlayered), whatever its selector: `ctx.styles`' CSS, layered or not, cannot undo these.
 */
export const LEAVE_GUARD = `<style data-retainnote-guard>@layer retainnote-guard {
	.ai-permission { display: block !important; visibility: visible !important; opacity: 1 !important; pointer-events: auto !important; filter: none !important; clip-path: none !important; mask: none !important; transform: none !important; position: relative !important; z-index: 2 !important; min-height: 40px !important; overflow: visible !important; }
	.ai-permission .ai-permission-ask, .ai-permission .ai-permission-what { display: block !important; visibility: visible !important; opacity: 1 !important; }
	.ai-permission .ai-permission-choices { display: flex !important; visibility: visible !important; opacity: 1 !important; pointer-events: auto !important; transform: none !important; clip-path: none !important; }
	.ai-permission .ai-permission-choices button { display: inline-flex !important; align-items: center !important; visibility: visible !important; pointer-events: auto !important; filter: none !important; transform: none !important; clip-path: none !important; position: static !important; min-width: 40px !important; min-height: 24px !important; font-size: 12px !important; }
	.ai-permission .ai-permission-choices button:not(:disabled) { opacity: 1 !important; }
}</style>`;
/** A page drawn: its HTML, and the stylesheets that go where it says STYLES, in order. */
export type DrawnPage = { html: string; styles: string[] };

/** The language the RetainNote speaks (its setting, or the browser's): what is drawn here is in it, and the page goes on in it. */
async function speak(root: string, acceptLanguage: string | null): Promise<string> {
	const spoken = await new LocaleSettings(retainnoteSettingsFile(root)).spoken(askedLocales(acceptLanguage));
	setLocale(spoken);
	return spoken;
}

/**
 * What runs first in a page (early-watch.mjs, put in as text): errors nothing caught told to the server (出错记录); for
 * the RetainNote's page, a screen to load it again should its code not run.
 */
function watch(where: 'retainnote' | 'window'): string {
	const options = {
		endpoint: '/api/retainnote/page-errors',
		where,
		recover: where === 'retainnote',
		grace: 6000,
		slow: 45000,
		words: {
			failedTitle: t('RetainNote 没能启动完'),
			slowTitle: t('RetainNote 还没启动完'),
			explain: t('页面的代码出错了，或者一直没载入完。笔记都在磁盘上，不会丢。可以重新加载；还不行就用最小启动（不载入插件）。'),
			hint: t('最小启动也不行：关掉 RetainNote 再打开，它会提出用上次能正常启动的版本。出了什么错记在「设置 › 诊断 › 出错记录」里。'),
			reload: t('重新加载'),
			safe: t('最小启动'),
			wait: t('继续等'),
			notLoaded: t('没能载入'),
			slowTold: t('页面 45 秒还没启动完'),
		},
	};
	return `<script>(${earlyWatch.toString()})(${JSON.stringify(options).replace(/</gu, '\\u003c')});</script>`;
}

/**
 * Added to the home screen of an iPad or a phone (其他设备访问): its name and icon (public/retainnote.webmanifest, the
 * Mac app's icon), opened as an app of its own. No service worker: the pages and scripts always come from the
 * RetainNote, never a copy kept on the device, so none can be older than the RetainNote that serves it. The manifest is
 * asked for with the cookie (`use-credentials`): through 其他设备访问 only paired devices get anything.
 */
const HOME_SCREEN = `<link rel="manifest" href="/retainnote.webmanifest" crossorigin="use-credentials" />
		<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
		<meta name="apple-mobile-web-app-title" content="RetainNote" />`;

/** What every page of the RetainNote has in its head: as the blog's (BaseHead.astro), light or dark chosen before it draws. */
function head(title: string, description: string, where: 'retainnote' | 'window'): string {
	return `<meta charset="utf-8" />
		<meta name="viewport" content="width=device-width,initial-scale=1" />
		<link rel="icon" type="image/svg+xml" href="/favicon.svg" />
		<link rel="icon" href="/favicon.ico" />
		${where === 'retainnote' ? HOME_SCREEN : ''}
		<meta name="color-scheme" content="light dark" />
		<title>${escape(title)}</title>
		<meta name="description" content="${escape(description)}" />
		<script>
			(() => {
				const saved = localStorage.getItem(${stored('theme')});
				const theme = saved || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
				document.documentElement.dataset.theme = theme;
			})();
		</script>
		${watch(where)}`;
}

export async function renderRetainNotePage({ root, acceptLanguage }: { root: string; acceptLanguage: string | null }): Promise<DrawnPage> {
	const spoken = await speak(root, acceptLanguage);
	const blogRoot = retainnoteBlogRoot(root);
	const articles = await new ArticleRepository(blogRoot).list().catch(() => []);
	// The page header as it is before an article is shown (its fields waiting); the page's script draws it from then on.
	const header = createHeaderState({ changed: () => null, mayPublish: async () => false, publish() {}, leaveTitle() {}, fileUrl: (src) => src, pictures: async () => [], upload: async () => '', webPicture: async () => '' });
	// The 文件 tab as it is with no article open; the page's script draws it from then on.
	const files = createFilePanelState({ source: () => '', revision: () => '', settle: async () => {}, moved: async () => {}, insertMarkdown() {}, viewOffice() {}, editFile() {}, openFile() {}, fileHistory() {}, sheetRows: async () => [], ocr() {} });
	// The mark of what the page shows with each article open (page-snapshot.ts); the address, which picks the article, is the browser's to read.
	const slugs = articles.map(({ slug }: { slug: string }) => slug);
	// The initial page is the only one the server can know without browser storage. Keep its snapshot mark for
	// the common first-page path; the browser asks the existing single-page endpoint for a remembered or linked page.
	const pages = { ...(await initialPageVersion(blogRoot, slugs)), slugs };
	const [current, dropFiles, empty] = [t('当前'), t('拖入文件即可上传 · 右键查看更多操作'), t('空')].map((word) => JSON.stringify(word));
	const words = `--word-current: ${current}; --word-drop-files: ${dropFiles}; --word-empty: ${empty}`;
	const { styles } = PAGES.retainnote;
	// The page's words, in the language it speaks (escaped for the page).
	const say = Object.fromEntries(Object.entries({
		editor: t('页面编辑器'),
		chooseArticle: t('选择一个页面'),
		waiting: t('等待载入'),
		reviewHint: t('已经保存在磁盘上；拒绝的会改回去'),
		retry: t('重试'),
		rejectAll: t('全部拒绝'),
		acceptAll: t('全部接受'),
		outline: t('页面目录'),
		drive: t('资料库'),
		allArticles: t('全部页面'),
		apps: t('小程序'),
		chats: t('AI 问答'),
		chatManager: t('对话管理'),
		sidePanel: t('AI、文件与终端'),
		resize: t('调整面板宽度'),
		resizeHint: t('拖动调整宽度，双击恢复'),
		resizeSidebar: t('调整侧边栏宽度'),
		sideTabs: t('右侧面板'),
		terminalFolder: t('终端启动目录'),
		repoRoot: t('仓库根目录'),
		thisArticle: t('当前页面'),
		driveFirst: t('先在左侧「资料库」里选好文件夹'),
		restartTerminal: t('重新打开终端'),
		findTerminal: t('查找终端输出'),
		prevCommand: t('上一条命令'),
		nextCommand: t('下一条命令'),
		prevMatch: t('上一个匹配项'),
		nextMatch: t('下一个匹配项'),
		closeFind: t('关闭查找'),
		terminal: t('终端'),
	}).map(([key, text]) => [key, escape(text)])) as Record<string, string>;
	const title = t('本地页面工作台');
	const page = `<!doctype html>
<html lang="${escape(spoken)}" data-retainnote-locale="${escape(spoken)}">
	<head>
		${LEAVE_GUARD}
		${head(`RetainNote · ${SITE_TITLE}`, title, 'retainnote')}
		<script>try { const size = JSON.parse(localStorage.getItem(${stored('textSize')})); if ([14, 15, 16, 17, 18, 20].includes(size) && size !== 16) document.documentElement.style.setProperty('--retainnote-editor-font-size', size + 'px'); } catch {}</script>
		<script>try { if ('__TAURI_INTERNALS__' in window) document.documentElement.classList.add('is-tauri'); if (window.retainNoteDesktop) { document.documentElement.classList.add('is-electron'); if (/^Mac/u.test(navigator.platform)) document.documentElement.classList.add('is-electron-mac'); } } catch {}</script>
		${[katexMain, katexMath, katexSize1, katexSize2, katexAms].map((font) => `<link rel="preload" href="${escape(font)}" as="font" type="font/woff2" crossorigin />`).join('\n\t\t')}
		${STYLES}
	</head>
	<body class="retainnote-body" style="${escape(words)}">
		<main class="retainnote-shell">
			<!-- The shell, drawn by React (shell/): here as the server draws it, then by the page's script (mount.tsx).
			     The bar first, across the whole window (retainnote-page.css: the shell's first grid row); the columns under it. -->
			<header class="retainnote-bar" data-ui>${html(<TopBar siteTitle={SITE_TITLE} />)}</header>
			<aside class="article-sidebar" data-ui>${html(<Sidebar siteTitle={SITE_TITLE} />)}</aside>
			<!-- The left column's edge, to drag it wider; folded, the window's left edge, to slide it out (shell/sidebar-edge.ts). -->
			<div class="sidebar-resizer" role="separator" aria-orientation="vertical" aria-label="${say.resizeSidebar}" tabindex="0" title="${say.resizeHint}"></div>
			<div class="sidebar-zone" aria-hidden="true"></div>

			<section class="workspace-main">

				<!-- The article open, and another beside it (在旁边打开, wiring/side-article.ts adds its column). -->
				<div class="article-columns">
				<section class="editor-panel" aria-label="${say.editor}">
					<div class="panel-label">
						<span id="editor-path">${say.chooseArticle}</span>
						<span id="roundtrip-status">${say.waiting}</span>
					</div>
					<div id="review-bar" class="review-bar" role="status" hidden>
						<span id="review-count"></span>
						<span id="review-hint" class="review-hint">${say.reviewHint}</span>
						<button id="review-retry" type="button" hidden>${say.retry}</button>
						<button id="review-reject-all" type="button">${say.rejectAll}</button>
						<button id="review-accept-all" type="button" class="review-accept">${say.acceptAll}</button>
					</div>
					<div class="editor-scroll">
					<!-- The open page's path, stuck to the pane's top (shell/PageBreadcrumb.tsx draws it). -->
					<div class="page-breadcrumb-host"></div>
					<!-- The cover, the icon, the title, the properties: drawn by React (pages/header/), here as the server draws it. -->
					<header class="document-header">${html(<PageHeader store={header.store} actions={header.actions} />)}</header>
					<div id="crepe-editor" class="crepe-host math-editor block-editor" aria-label="${say.editor}"></div>
					</div>
					<nav id="editor-outline" class="outline-rail" aria-label="${say.outline}" hidden>
						<div class="outline-pop"><div class="outline-list"></div></div>
						<div class="outline-marks" aria-hidden="true"></div>
					</nav>
				</section>
				</div>
				<section id="drive-view" class="drive-page" aria-label="${say.drive}" hidden></section>
				<section id="table-view" class="table-page" aria-label="${say.allArticles}" hidden></section>
				<!-- 小程序: their list, or the one open as the page (mini-apps.ts draws it). -->
				<section id="apps-view" class="apps-page" aria-label="${say.apps}" hidden></section>
				<!-- AI 问答: the AI tab's panel, moved here whole (main.ts showChat). -->
				<section id="chat-view" class="chat-view" aria-label="${say.chats}" hidden></section>
				<!-- 对话管理: the conversations and their folders as a Finder window, in place of the conversation (shell/ChatManager.tsx). -->
				<section id="chat-manager" class="chat-manager" aria-label="${say.chatManager}" data-ui hidden></section>
			</section>

			<aside id="side-panel" class="side-panel" aria-label="${say.sidePanel}">
				<div class="side-panel-resizer" role="separator" aria-orientation="vertical" aria-label="${say.resize}" tabindex="0" title="${say.resizeHint}"></div>
				<div class="side-tabs" role="tablist" aria-label="${say.sideTabs}" data-ui>${html(<SideTabs />)}</div>
				<!-- The AI (ai-panel.ts draws it). -->
				<section id="side-ai" class="side-pane ai-pane" role="tabpanel" aria-labelledby="side-tab-ai" hidden></section>
				<!-- The article's files: drawn by React (files/panel/), here as the server draws it. -->
				<section id="side-files" class="side-pane" role="tabpanel" aria-labelledby="side-tab-files">${html(<FilePanel store={files.store} actions={files.actions} />)}</section>
				<section id="side-drive" class="side-pane" role="tabpanel" aria-labelledby="side-tab-drive" hidden></section>
				<section id="side-terminal" class="side-pane" role="tabpanel" aria-labelledby="side-tab-terminal" hidden>
					<header class="pane-toolbar">
						<div class="cwd-switch" role="radiogroup" aria-label="${say.terminalFolder}">
							<button type="button" role="radio" data-cwd="root" aria-checked="true">${say.repoRoot}</button>
							<button type="button" role="radio" data-cwd="article" aria-checked="false">${say.thisArticle}</button>
							<button type="button" role="radio" data-cwd="drive" aria-checked="false" title="${say.driveFirst}">${say.drive}</button>
						</div>
						<span id="terminal-cwd" class="pane-path"></span>
						<div class="pane-actions">
							<span id="terminal-commands" hidden>
								<button type="button" data-command="prev" title="${say.prevCommand}" aria-label="${say.prevCommand}">${html(<ChevronUp aria-hidden="true" />)}</button>
								<button type="button" data-command="next" title="${say.nextCommand}" aria-label="${say.nextCommand}">${html(<ChevronDown aria-hidden="true" />)}</button>
							</span>
							<button id="find-terminal" type="button" title="${say.findTerminal}" aria-label="${say.findTerminal}" aria-expanded="false" aria-controls="terminal-find">${html(<Search aria-hidden="true" />)}</button>
							<button id="restart-terminal" type="button" title="${say.restartTerminal}" aria-label="${say.restartTerminal}">${html(<RotateCw aria-hidden="true" />)}</button>
						</div>
					</header>
					<div id="terminal-find" class="terminal-find" role="search" aria-label="${say.findTerminal}" hidden>
						<input type="text" spellcheck="false" autocomplete="off" aria-label="${say.findTerminal}" placeholder="${say.findTerminal}">
						<output aria-live="polite"></output>
						<div class="pane-actions">
							<button type="button" data-find="prev" aria-label="${say.prevMatch}" title="${say.prevMatch}">${html(<ChevronUp aria-hidden="true" />)}</button>
							<button type="button" data-find="next" aria-label="${say.nextMatch}" title="${say.nextMatch}">${html(<ChevronDown aria-hidden="true" />)}</button>
							<button type="button" data-find="close" aria-label="${say.closeFind}" title="${say.closeFind}">${html(<X aria-hidden="true" />)}</button>
						</div>
					</div>
					<div id="terminal-screen" class="terminal-screen" aria-label="${say.terminal}"></div>
				</section>
			</aside>
			<!-- The background tasks: an AI doing what a line asks, a PDF being read (task-tray.ts). -->
			<div id="task-tray" class="task-tray" aria-live="polite" hidden></div>
			<!-- The AI panel floating (显示方式 › 悬浮): moved in here by ai-chat.ts, moved and sized by ai-float.ts. -->
			<section id="ai-float" class="ai-float" aria-label="AI" hidden></section>
			<!-- The 小程序's floating windows (mini-apps.ts). -->
			<div id="mini-app-layer" class="mini-app-layer"></div>
		</main>
		<script>
			// Before the editor loads: the right column as it was left, and the page as
			// it was left (page-snapshot.ts) over it while nothing it shows has changed.
			(() => {
				const pages = ${JSON.stringify(pages).replace(/</gu, '\\u003c')};
				try {
					const shell = document.querySelector('.retainnote-shell');
					const layout = JSON.parse(localStorage.getItem(${stored('sidePanel')}) ?? 'null');
					if (layout?.open === false) shell.classList.add('panel-collapsed');
					if (typeof layout?.width === 'number') shell.style.setProperty('--panel-width', \`\${Math.min(720, Math.max(260, Math.round(layout.width)))}px\`);
					// The left column as wide as it was dragged (shell/sidebar-edge.ts).
					const sidebarWidth = JSON.parse(localStorage.getItem(${stored('sidebarWidth')}) ?? 'null');
					if (typeof sidebarWidth === 'number' && Number.isFinite(sidebarWidth)) {
						shell.style.setProperty('--retainnote-sidebar-width', \`\${Math.min(${SIDEBAR_WIDTH.max}, Math.max(${SIDEBAR_WIDTH.min}, Math.round(sidebarWidth)))}px\`);
						shell.classList.add('sidebar-sized');
					}
					// The article main.ts opens (wiring/pages.ts): the address's, the one open last, or the first.
					const address = new URLSearchParams(window.location.search);
					const last = localStorage.getItem(${stored('lastArticle')});
					const article = address.get('article');
					const slug = pages.slugs.includes(article) ? article : pages.slugs.includes(last) ? last : pages.first;
					const selectedSlug = () => {
						const currentAddress = new URLSearchParams(window.location.search);
						if (currentAddress.has('drive') || currentAddress.has('pages')) return null;
						const currentArticle = currentAddress.get('article');
						const currentLast = localStorage.getItem(${stored('lastArticle')});
						return pages.slugs.includes(currentArticle) ? currentArticle : pages.slugs.includes(currentLast) ? currentLast : pages.first;
					};
					const showSnapshot = (currentSlug, version) => {
						if (!currentSlug || selectedSlug() !== currentSlug || !version || navigator.webdriver) return;
						const kept = JSON.parse(localStorage.getItem(${stored('snapshot')}) ?? 'null');
						if (kept?.slug !== currentSlug || kept.version !== version || kept.locale !== document.documentElement.lang) return;
						// setHTMLUnsafe: its widgets drawn in the page keep their shadow roots (<template shadowrootmode>).
						const box = document.createElement('div');
						if (box.setHTMLUnsafe) box.setHTMLUnsafe(kept.html);
						else box.innerHTML = kept.html;
						const picture = box.firstElementChild;
						if (!picture) return;
						picture.classList.add('retainnote-snapshot');
						picture.inert = true;
						picture.setAttribute('aria-hidden', 'true');
						shell.after(picture);
						// Should the editor never come, the page as it is.
						setTimeout(() => picture.remove(), 10000);
					};
					if (slug && pages.versions[slug]) showSnapshot(slug, pages.versions[slug]);
					else if (slug) {
						fetch('/api/retainnote/articles/' + encodeURIComponent(slug) + '/page-version')
							.then((response) => response.ok ? response.json() : null)
							.then((result) => result && showSnapshot(slug, result.version))
							.catch(() => {});
					}
				} catch {
					// Storage refused, or a picture from another version of the page (or in another language): it loads as it is.
				}
			})();
		</script>

		<!-- What the shell opens over the page: dialogs, menus, the message at the bottom (mount.tsx). -->
		<div id="ui-layer" data-ui></div>

		<script type="module" src="${PAGES.retainnote.entry}"></script>
	</body>
</html>
`;
	return { html: page, styles };
}

export async function renderRetainNoteWindow({ root, acceptLanguage }: { root: string; acceptLanguage: string | null }): Promise<DrawnPage> {
	const spoken = await speak(root, acceptLanguage);
	const title = t('RetainNote 的窗口');
	const { styles } = PAGES.window;
	const page = `<!doctype html>
<html lang="${escape(spoken)}" data-retainnote-locale="${escape(spoken)}">
	<head>
		${LEAVE_GUARD}
		${head(`RetainNote · ${SITE_TITLE}`, title, 'window')}
		${STYLES}
	</head>
	<body class="retainnote-body retainnote-window">
		<main id="window-body" class="window-body"></main>
		<div id="ui-layer" data-ui></div>
		<script type="module" src="${PAGES.window.entry}"></script>
	</body>
</html>
`;
	return { html: page, styles };
}
